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
      create table storage.objects(bucket_id text,name text);
      create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to anon,authenticated;
      grant select on storage.objects to anon,authenticated;
      grant insert,delete on storage.objects to authenticated;
    `)
    const sql = await readFile('supabase/schema.sql', 'utf8')
    const update = await readFile('supabase/migrations/20261226162528_archive_access_and_review.sql', 'utf8')
    assert.ok(sql.endsWith(update.split('begin;\n')[1]))
    await db.exec(sql)
    await db.exec(await readFile('supabase/migrations/20261020_prompt_arch_community_security.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261020_visual_prompt_metadata.sql', 'utf8'))
    await db.exec(update)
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
    await login(owner)
    await assert.rejects(
      rows(`insert into public.community_prompts(title,content,created_by,media_url,media_type)
      values ('Wrong folder','body','${owner}','private:${other}/one.webp','image/webp')`),
      /row-level security/,
    )
    assert.equal((await rows('select * from public.profiles')).length, 1)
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
    await login(other)
    assert.deepEqual(await rows('select * from storage.objects'), [])
    await login()
    assert.deepEqual(await rows('select * from storage.objects'), [])
    assert.deepEqual(await rows('select title from public.community_prompts'), [])
    await login(admin)
    assert.equal((await rows('select * from storage.objects')).length, 1)
    assert.deepEqual(await rows('select status,created_by from public.community_prompts'), [
      { status: 'pending', created_by: owner },
    ])
    await rows("update public.community_prompts set status='published' where status='pending'")
    await rows(review)
    await assert.rejects(rows(review), /already reviewed/)
    await login()
    assert.equal((await rows('select * from storage.objects')).length, 1)
    assert.deepEqual(await rows('select title from public.community_prompts order by title'), [
      { title: 'Legacy' },
      { title: 'New' },
    ])
  } finally {
    await db.close()
  }
})
