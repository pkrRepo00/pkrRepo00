import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const owner = '00000000-0000-4000-abcd-000000000001'
const admin = '00000000-0000-4000-abcd-000000000002'
const other = '00000000-0000-4000-abcd-000000000003'
const sid = '00000000-0000-4000-abcd-000000000004'

test('Postgres enforces anonymous reads, submission ownership, preview isolation, and admin reviews', async () => {
  const db = new PGlite()
  try {
    // Local stand-ins for the schemas, roles and helpers provided by hosted Supabase.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      create table auth.users (id uuid primary key, raw_user_meta_data jsonb, email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text,version text);
      create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to anon,authenticated;
      grant select on storage.objects to anon,authenticated;
      grant insert,update,delete on storage.objects to authenticated;
    `)
    const sql = await readFile('supabase/schema.sql', 'utf8')
    const update = await readFile('supabase/migrations/20261226162528_archive_access_and_review.sql', 'utf8')
    const personal = await readFile(
      'supabase/migrations/20261227054223_personal_prompt_libraries.sql',
      'utf8',
    )
    const permissions = await readFile(
      'supabase/migrations/20261227060318_restrict_prompt_arch_client_permissions.sql',
      'utf8',
    )
    const own = await readFile('supabase/migrations/20261227062104_own_community_submissions.sql', 'utf8')
    const search = await readFile('supabase/migrations/20261227064029_published_archive_search.sql', 'utf8')
    const metrics = await readFile(
      'supabase/migrations/20261228050639_aggregate_prompt_arch_vitals.sql',
      'utf8',
    )
    const withdrawal = await readFile(
      'supabase/migrations/20261231034729_prompt_arch_author_withdrawal.sql',
      'utf8',
    )
    const quotas = await readFile('supabase/migrations/20261231035005_prompt_arch_daily_quotas.sql', 'utf8')
    const reportsMigration = await readFile(
      'supabase/migrations/20261231040107_prompt_arch_reports.sql',
      'utf8',
    )
    const defaults = await readFile(
      'supabase/migrations/20261231040739_prompt_arch_publication_defaults.sql',
      'utf8',
    )
    assert.ok(
      sql.endsWith(
        update.split('begin;\n')[1] +
          personal +
          permissions +
          own +
          search +
          metrics +
          withdrawal +
          quotas +
          reportsMigration +
          defaults,
      ),
    )
    await db.exec(sql)
    await db.exec('drop policy prompt_metrics_admin on prompt_metrics.daily')
    await db.exec('drop policy community_read_own_submissions on public.community_prompts')
    await db.exec(await readFile('supabase/migrations/20261020_visual_prompt_metadata.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261020_prompt_arch_community_security.sql', 'utf8'))
    await db.exec(update)
    await db.exec(personal)
    await db.exec(permissions)
    await db.exec(own)
    await db.exec(search)
    await db.exec(metrics)
    await db.exec(withdrawal)
    await db.exec(quotas)
    await db.exec(reportsMigration)
    await db.exec(defaults)
    await db.exec(`
      insert into auth.users (id,email) values ('${owner}','user@example.org'),('${admin}','admin@example.org'),('${other}','other@example.org');
      update public.profiles set role='admin' where id='${admin}';
      insert into public.prompts(title,content,status) values ('Private','a','draft'),('Curated','b','published');
      insert into public.prompt_suggestions(id,title,content,created_by) values ('${sid}','Legacy','body','${owner}');
    `)
    const login = (id = '') =>
      db.exec(`reset role;set request.jwt.claim.sub='${id}';set role ${id ? 'authenticated' : 'anon'};`)
    const rows = async (sql: string) => (await db.query(sql)).rows
    const review = `select public.review_prompt_suggestion('${sid}',true)`
    await login()
    assert.deepEqual(await rows('select title from public.prompts'), [{ title: 'Curated' }])
    assert.deepEqual(await rows('select title from public.community_prompts'), [])
    await assert.rejects(rows('select * from public.profiles'), /permission denied/)
    await assert.rejects(rows('select * from personal_libraries'), /permission denied/)
    await login(owner)
    const payload = JSON.stringify({ prompts: [{ title: 'Private notes' }], categories: [] })
    await rows(`insert into personal_libraries (user_id,library) values ('${owner}','${payload}')`)
    await rows(`insert into storage.objects values ('personal-previews','${owner}/private.jpg')`)
    await assert.rejects(
      rows(`insert into personal_libraries (user_id,library) values ('${other}','${payload}')`),
      /row-level security/,
    )
    assert.equal(
      (await rows(`update personal_libraries set revision=gen_random_uuid() returning user_id`)).length,
      1,
    )
    assert.deepEqual(
      await rows(
        `update personal_libraries set revision=gen_random_uuid() where revision='${sid}' returning user_id`,
      ),
      [],
    )
    for (const account of [other, admin]) {
      await login(account)
      assert.deepEqual(await rows('select * from personal_libraries'), [])
      assert.deepEqual(
        await rows('update personal_libraries set revision=gen_random_uuid() returning user_id'),
        [],
      )
      assert.deepEqual(await rows(`select * from storage.objects where bucket_id='personal-previews'`), [])
      assert.deepEqual(
        await rows(`delete from storage.objects where bucket_id='personal-previews' returning name`),
        [],
      )
    }
    await login(owner)
    assert.equal((await rows('select * from storage.objects')).length, 1)
    await assert.rejects(
      rows(`insert into public.community_prompts(title,content,created_by,media_url,media_type)
      values ('Wrong folder','body','${owner}','private:${other}/one.webp','image/webp')`),
      /row-level security/,
    )
    assert.deepEqual(await rows('select id, role from public.profiles'), [{ id: owner, role: 'user' }])
    await assert.rejects(rows("update public.profiles set role='admin'"), /permission denied/)
    await assert.rejects(
      rows("insert into public.prompts(title,content) values ('A','B')"),
      /row-level security/,
    )
    await assert.rejects(rows(review), /Admin review required/)
    await rows(`insert into storage.objects values ('prompt-previews','${owner}/one.webp')`)
    await rows(
      `insert into public.community_prompts(title,content,status,created_by,media_url,media_type) values ('New','post','published','${other}','private:${owner}/one.webp','image/webp')`,
    )
    assert.deepEqual(await rows("update public.community_prompts set status='published' returning title"), [])
    assert.deepEqual(await rows('select title, status from public.community_prompts'), [
      { title: 'New', status: 'pending' },
    ])
    await login(other)
    assert.deepEqual(await rows('select title from public.community_prompts'), [])
    assert.deepEqual(await rows('select * from storage.objects'), [])
    await login()
    assert.deepEqual(await rows('select * from storage.objects'), [])
    assert.deepEqual(await rows('select title from public.community_prompts'), [])
    await login(admin)
    assert.deepEqual(await rows("select title from search_prompt_archive('post','','all')"), [])
    assert.deepEqual(await rows("select title from search_prompt_archive('Private','','all')"), [])
    assert.deepEqual(await rows('select id, role from public.profiles'), [{ id: admin, role: 'admin' }])
    assert.deepEqual(
      await rows(`select
      has_column_privilege('public.profiles','role','UPDATE') as assign_role,
      has_column_privilege('public.profiles','display_name','SELECT') as read_names,
      has_column_privilege('public.community_prompts','content','UPDATE') as edit_body,
      has_column_privilege('public.community_prompts','created_by','UPDATE') as edit_author,
      has_column_privilege('public.prompts','created_by','UPDATE') as edit_publisher,
      has_column_privilege('public.prompt_suggestions','media_url','UPDATE') as edit_preview`),
      [
        {
          assign_role: false,
          read_names: false,
          edit_body: false,
          edit_author: false,
          edit_publisher: false,
          edit_preview: false,
        },
      ],
    )
    await rows(
      `insert into public.prompts(title,content,status,created_by) values ('Direct','post','published','${admin}')`,
    )
    await rows("update public.prompts set status='archived', updated_at=now() where title='Direct'")
    assert.equal((await rows('select * from storage.objects')).length, 1)
    assert.deepEqual(await rows('select status,created_by from public.community_prompts'), [
      { status: 'pending', created_by: owner },
    ])
    await rows("update public.community_prompts set status='published' where status='pending'")
    await login(owner)
    await rows(
      `insert into public.community_prompts(title,content,status,created_by) values ('Second','draft','pending','${owner}')`,
    )
    await login(admin)
    await rows("update public.community_prompts set status='hidden' where title='Second'")
    await login(owner)
    assert.deepEqual(await rows("select status from public.community_prompts where title='Second'"), [
      { status: 'hidden' },
    ])
    await login(other)
    assert.deepEqual(await rows("select status from public.community_prompts where title='Second'"), [])
    await login(admin)
    await rows(review)
    await assert.rejects(rows(review), /already reviewed/)
    await login()
    assert.equal((await rows('select * from storage.objects')).length, 1)
    assert.deepEqual(await rows('select title from public.community_prompts order by title'), [
      { title: 'Legacy' },
      { title: 'New' },
    ])
    await db.exec(`reset role;
      insert into prompts(title,content,prompt_type,tags,model_name,created_at,status) values
        ('Archive original','A 50% crop','Image',array['forest'],'Acorn','2020-01-01','published');
      insert into prompts(title,content,status) select 'Sample '||n, 'unrelated', 'published' from generate_series(1,55) n;`)
    await login()
    assert.deepEqual(
      await rows("select title from search_prompt_archive('Acorn FOREST 50%','Image','all') limit 50"),
      [{ title: 'Archive original' }],
    )
    assert.deepEqual(await rows("select title from search_prompt_archive('50%','Text','all')"), [])
    assert.deepEqual(await rows("select title from search_prompt_archive('50%','','community_prompts')"), [])
    assert.deepEqual(await rows("select title from search_prompt_archive('post','Untagged','all')"), [
      { title: 'New' },
    ])
    assert.deepEqual(await rows("select title from search_prompt_archive('Second','','all')"), [])
    await db.exec(`reset role;
      insert into prompt_metrics.daily(day,metric,rating,samples)
      values ((now() at time zone 'UTC')::date - 28, 'LCP','good', 100);`)
    await login()
    const report =
      'select metric,good::int,needs_improvement::int,poor::int from public.prompt_vital_report()'
    await rows("select public.record_prompt_vital('LCP','good')")
    await rows("select public.record_prompt_vital('LCP','good')")
    await rows("select public.record_prompt_vital('LCP','needs-improvement')")
    await assert.rejects(rows("select public.record_prompt_vital('Other','poor')"), /check constraint/)
    await assert.rejects(rows("select public.record_prompt_vital('INP','other')"), /check constraint/)
    await assert.rejects(rows(report), /permission denied/)
    await assert.rejects(rows('select * from prompt_metrics.daily'), /permission denied/)
    await login(owner)
    assert.deepEqual(await rows(report), [])
    await assert.rejects(rows("select public.record_prompt_vital('LCP','good')"), /permission denied/)
    await login(admin)
    assert.deepEqual(await rows(report), [{ metric: 'LCP', good: 2, needs_improvement: 1, poor: 0 }])
    await assert.rejects(rows('update prompt_metrics.daily set samples=999'), /permission denied/)

    // Takedown uses the existing status-only permissions; owners cannot moderate even their own published row.
    const archiveCurated =
      "update public.prompts set status='archived', updated_at=now() where title='Curated' and status='published' returning title"
    const hideCommunity =
      "update public.community_prompts set status='hidden', updated_at=now() where title='New' and status='published' returning title"
    for (const account of [owner, other]) {
      await login(account)
      assert.deepEqual(await rows(archiveCurated), [])
      assert.deepEqual(await rows(hideCommunity), [])
    }
    await login(admin)
    assert.deepEqual(await rows(archiveCurated), [{ title: 'Curated' }])
    assert.deepEqual(await rows(hideCommunity), [{ title: 'New' }])
    // Stale or repeated actions must not touch an already unpublished record.
    assert.deepEqual(await rows(archiveCurated), [])
    assert.deepEqual(await rows(hideCommunity), [])
    assert.deepEqual(await rows("select status, content from public.prompts where title='Curated'"), [
      { status: 'archived', content: 'b' },
    ])
    assert.deepEqual(await rows("select status, content from public.community_prompts where title='New'"), [
      { status: 'hidden', content: 'post' },
    ])
    assert.equal((await rows("select * from storage.objects where bucket_id='prompt-previews'")).length, 1)
    for (const account of ['', other]) {
      await login(account)
      assert.deepEqual(await rows("select title from public.prompts where title='Curated'"), [])
      assert.deepEqual(await rows("select title from public.community_prompts where title='New'"), [])
      assert.deepEqual(await rows("select title from public.search_prompt_archive('Curated','','all')"), [])
      assert.deepEqual(await rows("select title from public.search_prompt_archive('New','','all')"), [])
      assert.deepEqual(await rows("select * from storage.objects where bucket_id='prompt-previews'"), [])
    }
    await login(owner)
    assert.deepEqual(await rows("select status from public.community_prompts where title='New'"), [
      { status: 'hidden' },
    ])
    assert.equal((await rows('select * from personal_libraries')).length, 1)

    // Withdrawal may delete only the author's row. A shared or hidden reference keeps the file.
    await login(other)
    assert.deepEqual(
      await rows("delete from public.community_prompts where title='Legacy' returning title"),
      [],
    )
    await login(admin)
    await rows(
      `insert into public.prompts(title,content,status,created_by,media_url) values ('Retained reference','saved','archived','${admin}','private:${owner}/one.webp')`,
    )
    await login(owner)
    const cleanup = "delete from storage.objects where bucket_id='prompt-previews' returning name"
    assert.deepEqual(await rows(cleanup), [])
    assert.deepEqual(await rows("delete from public.community_prompts where title='New' returning title"), [
      { title: 'New' },
    ])
    assert.deepEqual(await rows(cleanup), [])
    await login(admin)
    await rows("delete from public.prompts where title='Retained reference'")
    await login(owner)
    assert.deepEqual(await rows(cleanup), [{ name: owner + '/one.webp' }])
    assert.equal((await rows("select * from storage.objects where bucket_id='personal-previews'")).length, 1)
    assert.equal((await rows('select * from personal_libraries')).length, 1)
    await login()
    assert.deepEqual(await rows("select title from public.community_prompts where title='New'"), [])

    // Usage persists after withdrawal/deletion. Counters are private and cannot be reset by clients.
    await login(owner)
    await assert.rejects(rows('select * from private.prompt_arch_daily_usage'), /permission denied/)
    await assert.rejects(
      rows("select private.charge_prompt_arch_quota(auth.uid(),'community_submission')"),
      /permission denied/,
    )
    await rows(
      `insert into public.community_prompts(title,content,created_by) select 'Quota '||n,'body','${owner}' from generate_series(1,8) n`,
    )
    const extra = `insert into public.community_prompts(title,content,created_by) values ('Extra','body','${owner}')`
    await assert.rejects(rows(extra), /Daily community submission limit reached/)
    await rows("delete from public.community_prompts where title='Quota 1'")
    await assert.rejects(rows(extra), /Daily community submission limit reached/)
    await rows(
      `insert into storage.objects(bucket_id,name) select 'prompt-previews','${owner}/quota-'||n||'.webp' from generate_series(1,19) n`,
    )
    const morePublic = `insert into storage.objects(bucket_id,name) values ('prompt-previews','${owner}/extra.webp')`
    await assert.rejects(rows(morePublic), /Daily public preview upload limit reached/)
    await rows(`delete from storage.objects where name='${owner}/quota-1.webp'`)
    await assert.rejects(rows(morePublic), /Daily public preview upload limit reached/)
    await rows(
      `insert into storage.objects(bucket_id,name) select 'personal-previews','${owner}/private-'||n from generate_series(1,99) n`,
    )
    await assert.rejects(
      rows(`update storage.objects set version='new' where name='${owner}/private-1'`),
      /Daily private preview upload limit reached/,
    )
    await assert.rejects(
      rows(`insert into storage.objects(bucket_id,name) values ('personal-previews','${owner}/extra')`),
      /Daily private preview upload limit reached/,
    )

    // The real Storage commit can use an elevated role; enforcement is not dependent on its JWT.
    await db.exec("reset role;set request.jwt.claim.sub=''")
    await assert.rejects(rows(morePublic), /Daily public preview upload limit reached/)
    await login(other)
    await rows(
      `insert into public.community_prompts(title,content,created_by) values ('Another user','body','${other}')`,
    )
    await rows(`insert into storage.objects(bucket_id,name) values ('prompt-previews','${other}/one.webp')`)
    await login(admin)
    await rows(
      `insert into storage.objects(bucket_id,name) select 'prompt-previews','${admin}/quota-'||n from generate_series(1,100) n`,
    )
    await assert.rejects(
      rows(`insert into storage.objects(bucket_id,name) values ('prompt-previews','${admin}/extra')`),
      /Daily public preview upload limit reached/,
    )
    await db.exec("reset role;set request.jwt.claim.sub=''")
    // Simulate UTC rollover without changing clocks or user data outside the isolated fixture.
    await rows(`update private.prompt_arch_daily_usage set day=day-1 where user_id='${owner}'`)
    await login(owner)
    await rows(extra)
    await rows(morePublic)

    // Reporting only targets published rows, with identity assigned server-side.
    const curatedReport = '00000000-0000-4000-abcd-000000000010'
    const communityReport = '00000000-0000-4000-abcd-000000000011'
    await db.exec(`reset role;set request.jwt.claim.sub='${admin}';
      insert into public.prompts(id,title,content,status,created_by) values ('${curatedReport}','Report curated','body','published','${admin}');
      insert into public.community_prompts(id,title,content,status,created_by) values ('${communityReport}','Report member','body','published','${owner}');
      insert into public.prompts(title,content,status,created_by) select 'Quota report '||n,'body','published','${admin}' from generate_series(1,9) n;`)
    const reportCurated = `insert into public.prompt_reports(source,prompt_id,reason,details) values ('prompts','${curatedReport}','spam','Fixture')`
    const reportCommunity = `insert into public.prompt_reports(source,prompt_id,reason) values ('community_prompts','${communityReport}','privacy')`
    await login()
    await assert.rejects(rows(reportCurated), /permission denied/)
    await login(owner)
    await rows(reportCurated)
    await rows(reportCommunity)
    await assert.rejects(rows(reportCurated), /duplicate key/)
    await assert.rejects(
      rows(
        `insert into public.prompt_reports(source,prompt_id,reason,reporter_id) values ('prompts','${curatedReport}','other','${other}')`,
      ),
      /permission denied/,
    )
    await assert.rejects(
      rows(`insert into public.prompt_reports(source,prompt_id,reason) values ('prompts','${sid}','other')`),
      /row-level security/,
    )
    await assert.rejects(
      rows(
        "insert into public.prompt_reports(source,prompt_id,reason) select 'community_prompts',id,'spam' from public.community_prompts where title='Extra'",
      ),
      /row-level security/,
    )
    assert.deepEqual(await rows('select id from public.prompt_reports'), [])
    await assert.rejects(
      rows(`select public.review_prompt_report('${sid}','unpublish')`),
      /Admin report review required/,
    )
    assert.deepEqual(await rows("update public.prompt_reports set status='resolved' returning id"), [])
    await rows(
      "insert into public.prompt_reports(source,prompt_id,reason) select 'prompts',id,'other' from public.prompts where title like 'Quota report %' order by title limit 8",
    )
    await assert.rejects(
      rows(
        "insert into public.prompt_reports(source,prompt_id,reason) select 'prompts',id,'other' from public.prompts where title='Quota report 9'",
      ),
      /Daily report limit reached/,
    )
    await login(other)
    await rows(reportCurated)
    await rows(reportCommunity)
    await login(admin)
    await assert.rejects(rows('select reporter_id from public.prompt_reports'), /permission denied/)
    const curatedRows = (await rows(
      `select id from public.prompt_reports where prompt_id='${curatedReport}' and status='open'`,
    )) as { id: string }[]
    assert.equal(curatedRows.length, 2)
    await rows(`select public.review_prompt_report('${curatedRows[0].id}','unpublish')`)
    assert.deepEqual(await rows(`select status from public.prompts where id='${curatedReport}'`), [
      { status: 'archived' },
    ])
    assert.equal(
      (
        await rows(
          `select id from public.prompt_reports where prompt_id='${curatedReport}' and status='resolved'`,
        )
      ).length,
      2,
    )
    await assert.rejects(
      rows(`select public.review_prompt_report('${curatedRows[0].id}','unpublish')`),
      /already reviewed/,
    )
    const communityRows = (await rows(
      `select id from public.prompt_reports where prompt_id='${communityReport}' and status='open'`,
    )) as { id: string }[]
    await rows(`select public.review_prompt_report('${communityRows[0].id}','dismiss')`)
    assert.deepEqual(
      await rows(`select status from public.community_prompts where id='${communityReport}'`),
      [{ status: 'published' }],
    )
    await rows(`select public.review_prompt_report('${communityRows[1].id}','unpublish')`)
    assert.deepEqual(
      await rows(`select status from public.community_prompts where id='${communityReport}'`),
      [{ status: 'hidden' }],
    )
    await login()
    assert.deepEqual(
      await rows(`select title from public.community_prompts where id='${communityReport}'`),
      [],
    )
    await assert.rejects(rows('select id from public.prompt_reports'), /permission denied/)

    // An omitted publication status must never become public, even for administrators.
    await login(admin)
    await rows(
      `insert into public.prompts(title,content,created_by) values ('Implicit curated','body','${admin}')`,
    )
    await rows(
      `insert into public.community_prompts(title,content,created_by) values ('Implicit community','body','${admin}')`,
    )
    assert.deepEqual(await rows("select status from public.prompts where title='Implicit curated'"), [
      { status: 'draft' },
    ])
    assert.deepEqual(
      await rows("select status from public.community_prompts where title='Implicit community'"),
      [{ status: 'pending' }],
    )
    await login()
    assert.deepEqual(await rows("select title from public.prompts where title='Implicit curated'"), [])
    assert.deepEqual(
      await rows("select title from public.community_prompts where title='Implicit community'"),
      [],
    )
    assert.deepEqual(await rows("select title from public.search_prompt_archive('Implicit','','all')"), [])
  } finally {
    await db.close()
  }
})
