# Prompt Arch release guide

The web app builds to static assets for Vercel. Supabase hosts authentication, database policies and media. A Vercel Node function serves public prompt metadata, preview images, robots.txt and a sitemap. It uses the same browser publishable key, never a privileged secret. Preview deployments must supply an isolated project configuration; discovery fails closed without one. Guest libraries and bundled prompts work without Supabase. Account libraries and the live archive require an active, configured Supabase project.

## 1. Choose the backend

The original project URL is in `src/origin.ts` and the browser publishable key is in `src/config.ts`. Check that the project is active and that the account and archive migrations are installed before releasing.

For another project, set both values in Vercel's environment settings and redeploy. Set them in `.env.local` for local testing. Use separate, non-production Supabase projects for development and previews if you want to isolate writes. Without overrides, any connected build uses the original project.

| Environment variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | The HTTPS project origin in the form `https://PROJECT_REF.supabase.co`, without a trailing slash |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The project's `sb_publishable_` browser key |

Every `VITE_` value is public. Never add a database password, secret key, service-role token or Google client secret. The build rejects incomplete or incorrectly shaped overrides. The standard hosted Supabase domain is required by the client and content security policy.

## 2. Initialize or upgrade Supabase

Check your project reference and database backups before applying SQL. Test first on a staging copy with representative data. Use a privileged Supabase SQL Editor session.

**New project** — run [supabase/schema.sql](supabase/schema.sql) once. It includes the current changes, the Auth profile trigger, Storage buckets and row-level security.

**Existing Prompt Arch project** — confirm that `profiles`, `prompts` and `prompt_suggestions` exist. Check which of these updates have already been applied. Run missing scripts in order.

1. [Visual metadata](supabase/migrations/20261020_visual_prompt_metadata.sql)
2. [Community tables and policies](supabase/migrations/20261020_prompt_arch_community_security.sql)
3. [Archive access, moderation and private previews](supabase/migrations/20261226162528_archive_access_and_review.sql)
4. [Account libraries and private media](supabase/migrations/20261227054223_personal_prompt_libraries.sql)
5. [Client permissions for accounts and moderation](supabase/migrations/20261227060318_restrict_prompt_arch_client_permissions.sql)
6. [Author submission history](supabase/migrations/20261227062104_own_community_submissions.sql)
7. [Published archive search](supabase/migrations/20261227064029_published_archive_search.sql)
8. [Performance counts and admin report](supabase/migrations/20261228050639_aggregate_prompt_arch_vitals.sql)
9. [Reference-safe author withdrawal](supabase/migrations/20261231034729_prompt_arch_author_withdrawal.sql)
10. [Daily submission and preview quotas](supabase/migrations/20261231035005_prompt_arch_daily_quotas.sql)
11. [Public reports and admin review](supabase/migrations/20261231040107_prompt_arch_reports.sql)
12. [Fail-closed publication defaults](supabase/migrations/20261231040739_prompt_arch_publication_defaults.sql). Future curated entries default to draft and member entries to pending. Explicit publishing remains unchanged; this does not update existing rows.

The author history migration is additive and applies once. The policy grants authors read access to their own Community submissions. It changes no statuses, moderation grants or private library permissions.

The first two historical files share a date prefix. Use their individual SQL files in the order above if the project lacks a Supabase CLI migration baseline. Do not rerun the older community policies over the latest update.

The archive upgrade disables new writes to the legacy suggestions table and old public upload bucket. It keeps existing public media URLs. Coordinate it with the client rollout since older clients cannot upload to the new bucket. The PostgreSQL tests run the fresh schema, the historical updates, then the remaining upgrades in sequence.

### Public discovery

The Vite frontend is unchanged in hosting architecture. [Vercel Functions](https://vercel.com/docs/functions/quickstart) route public /p/ and /p-image/ URLs plus sitemap.xml and robots.txt to a single Node handler. The built dist/index.html is included with the function. Only explicitly published curated/community rows and bundled examples are eligible; there are no authenticated lookups or account identifiers in the metadata. Public responses use no-store and unpublished URLs return 404, while provider failures return 503. Preview deployments emit noindex and no sitemap. Configure PROMPT_ARCH_PUBLIC_ORIGIN to an exact HTTPS origin if the production hostname changes (default: https://prompt-arch-orpin.vercel.app). Configure both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in preview to a separate staging project.

Before deploying, verify actual function bundling and rewrites in a staging deployment: GET and HEAD a public page, inspect its title/description/OG URL and image, then unpublish a disposable fixture and confirm the page and image endpoint return 404 and sitemap no longer lists it. Test old query-string links too. The function doesn't change the security headers.

### Authentication and roles

1. Enable email authentication and Google in Supabase Auth. Configure sender delivery, confirmation requirements, rate limits and abuse controls in the provider dashboard. Keep the Google OAuth secret in Supabase.
2. Register the callback shown by Supabase in Google's OAuth client, normally `https://PROJECT_REF.supabase.co/auth/v1/callback`.
3. Set Supabase Site URL to the production HTTPS origin. Add the exact app return URLs, including the trailing slash, to the Auth redirect allowlist. Include only trusted origins. The existing Vercel origin was `https://prompt-arch-orpin.vercel.app/`. The client returns to the origin that started the PKCE flow. Complete email confirmation in the same browser. Legacy `prompt-arch.pages.dev` requests are redirected to that original Vercel domain. Review that hostname in `src/main.tsx` before changing the production domain.
4. Sign in once with the intended administrator account. Verify its user UUID in Auth, then grant the role in SQL using the verified UUID. Existing accounts created before the trigger may need a profile row.

```sql
insert into public.profiles (id, role)
select id, 'admin' from auth.users where id = '<verified-user-uuid>'::uuid
on conflict (id) do update set role = excluded.role;
```

Refresh the page or sign out and back in to reload the role. The account dialog shows **Administrator**. To review earlier submissions, open **Community → Review queue**. Assigning a role leaves pending submissions unchanged. Only the owner ID and role of the signed-in account are readable through the profile API. Moderation updates are limited to status, timestamps and legacy reviewer fields. Direct curated submissions use the signed-in administrator's ID.

Use two-step verification on the administrator's Google account and the deployment provider accounts. The email registration form requires 15 characters. Match the minimum in Supabase Auth to enforce it for every client. Configure [leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) where supported by your plan. Existing password sign-ins are unaffected by the form minimum.

Revoke the role by setting it back to `user` in a privileged session. Access is checked in PostgreSQL, independent of what controls appear in the client. Leave the `private` schema outside the exposed API schemas.

### Password recovery

Supabase sends the recovery email. Keep the confirmation link in the Reset Password email template and use a permitted return origin (including its trailing slash). The app relies on the Supabase PKCE exchange and the PASSWORD_RECOVERY event. It never sends email from the browser directly. Use a staging inbox to check delivery, link expiry and cancellation. Configure SMTP and rate limits in Supabase before sending production volumes.

### Public search

The search_prompt_archive SQL function runs as its caller. It limits both feeds to published entries, including for administrators, and matches literal search terms across content and metadata before paginating. The client sends up to 256 characters in a POST body and requests 50 results plus one lookahead row. Avoid logging request bodies. Substring search currently scans eligible records. Monitor query time as the archive grows before adding a search index.

### Performance monitoring

Keep the prompt_metrics schema outside the exposed API schemas. The public record_prompt_vital function is an anonymous write-only entry point to an internal counter. It accepts only the three Core Web Vitals and three standard ratings. The app uses the browser publishable key without a session, cookies or a referrer. The prompt_vital_report function runs as its caller. Row-level security limits results to administrators. No extra environment variables or third-party analytics accounts are required.

The database retains up to nine aggregate rows per UTC day. The dashboard reads the latest 28 days. Provider logs and retention settings are managed separately. Explain this optional feature in the site's privacy notice. Treat measurements as indicative because participating browsers are self-selected and clients can submit repeated ratings. Monitor request volume and configure provider limits where necessary. To pause ingestion, revoke execute on the public reporting endpoint and the internal increment function for anon. The app ignores measurement delivery failures.

### Personal libraries

Each account owns one row in `public.personal_libraries`, tied to the Auth user ID. PostgreSQL enforces owner-only access for authenticated users, including moderators. The app loads the entire JSON record on sign-in and refresh, and checks the revision UUID on each save. A second device must refresh after a conflicting change. Budget for the 8 MiB stored JSON limit and monitor transfer volume as libraries grow.

Private attachments use the `personal-previews` bucket under the account's UUID. The app downloads them with the user's session. Sharing creates a separate record and requires a new file selection. Interrupted writes may leave unused files. Check references before cleanup. When deleting an account, handle its Storage objects first. The account row cascades on deletion of the Auth user.

### Reports

Published database archive entries can be reported by signed-in members. RLS permits insertion only for an explicitly published target and binds reporter identity at the database. No report content is public; the admin queue can select only review fields without reporter identity. Reports are unique per account and target, with an atomic daily quota of 10 per UTC day. The invoker-privilege review RPC either dismisses a report or hides the target and resolves all open reports for it; private copies and preview files are retained. In staging, submit a report as a normal account, verify that normal accounts cannot read or review reports, then review with an administrator. Verify duplicate/pending/private targets fail, the old public link stops resolving after unpublish, and the sitemap no longer lists it.

### Daily quotas

The private usage counter increments successful member submissions and preview metadata writes atomically, separate from row deletion. The UTC-day limits are 10 member submissions, 20 public previews (100 for administrators), and 100 private previews per account. Administrator moderation/curated imports do not count as member submissions. Storage authorization probes roll back, so the Storage trigger also enforces the actual metadata write; replacement or moves that write a new object version/path count as uploads. Do not edit Storage metadata directly. Before release, verify the boundary with real Storage API uploads in a staging project, including parallel uploads, signed uploads, a deletion followed by retry, and failed or interrupted uploads. Retain recent quota counters when doing database cleanup; old days can be purged separately.

### Moderation and media

- Anonymous users can read published entries. The database binds member submissions to the authenticated author, sets status to pending and restricts preview references to that user's folder. A moderator can publish or hide them. The legacy review function runs with caller privileges and resolves an item in one transaction.
- Administrators can publish curated entries directly. **Import public JSON** confirms before publication, skips exact duplicates within that file, and excludes media. It sends one insert request. Split large imports into smaller files if the provider rejects the payload. Check the archive before retrying an interrupted request.
- The private `prompt-previews` bucket accepts JPEG, PNG, WebP, GIF, MP4, WebM and QuickTime up to 25 MB. Owners and moderators have access during review. Published entries permit signed read URLs for one hour. Refresh the feed to obtain fresh URLs. Previously issued URLs can remain usable until expiry. Previously public files in `prompt-media` are still public by URL.
- The withdrawal flow removes a confirmed author-owned row, then attempts exact-path cleanup. The Storage delete policies prevent deleting any file still referenced by an archive or legacy intake record. Hidden submissions and failed upload cleanups can leave stored media. Monitor Storage usage, review unreferenced objects and remove them through Supabase Storage after verifying ownership and references. Back up Storage separately from the database.

## 3. Build and deploy on Vercel

| Project setting | Value |
| --- | --- |
| Root Directory | `Prompt_Arch` in the original repository, or the directory containing this guide for the standalone source |
| Framework Preset | Vite |
| Node.js | 24.x |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |

Run `npm run check` before releasing. Import the repository with these settings, or use an authorized Vercel CLI session from the app directory. Verify the project and team before creating a preview. The checked-in `vercel.json` sets the build options and security headers. Production builds add a document policy that limits external API requests to the configured Supabase project and media to its Storage endpoint. It applies alongside the Vercel response policy. Keep both when changing hosting providers. Supabase client requests use the browser's no-store cache mode. Hashed assets are immutable for a year. Cover files have a one-day cache lifetime.

The application runs at the origin root. Keep the same production origin to retain access to existing browser storage. Moving between hosts requires transferring guest data. Account data follows the Supabase project and user ID, including across deployments that share that project.

### Release automation

The repository workflow `.github/workflows/prompt-arch.yml` runs the same `npm run check` for changes to the app or the workflow. It uses Node 24, installs Chromium and requires read-only repository access. Run the checks once per workspace because Playwright uses a fixed port. Vercel builds independently. Use the workflow result as a required check before merging if your repository has branch protection.

Use a separate Supabase project for Vercel Preview deployments. Configure both public settings together. Without staging settings, a preview runs in local-library-only mode and blocks backend requests; an explicitly configured production URL is also blocked in preview. The branch-only VITE_PROMPT_ARCH_OFFLINE=true setting forces this mode. Preview pages are noindex. Check Vercel and Supabase logs for failed releases, provider errors and transfer volume. Keep emails, prompt text, signed preview URLs and authentication values out of diagnostic reports. Review the optional performance reporting policy and keep reporting off unless a visitor opts in.

## 4. Live release checks

1. In a fresh browser, load the production candidate, check response headers, create a prompt and reload. Confirm that the guest library still opens when the backend is unavailable. Download and reimport a backup containing a preview.
2. As a guest, verify both feeds and save one approved prompt to the local library. Verify that pending records are absent.
3. Test email and Google in staging. Verify the callback returns to the expected origin, then sign out. With a normal account, submit a harmless prompt and image. Verify that a separate guest browser cannot view the submission.
4. With a moderator account, review the full text and preview. Approve the test entry and confirm guest visibility. Reject another test entry and verify that it stays hidden. Check provider logs for failed sign-ins, blocked reads and failed uploads.
   In staging, also publish a disposable curated and community entry. As an administrator, use each entry’s **Unpublish** action and confirm that both disappear from public lists, search and their old prompt links. Verify the records remain archived/hidden and a normal account cannot unpublish them. Do not delete their files.
5. Sign in, save a public prompt privately and add an image to the copy. Confirm the copy appears on a second device using the same account. Check that signing out hides it. Verify that a different account sees only its own library and the public feed. Confirm that guest imports require review.
6. In staging, check **My submissions** with the author's account. Verify that approved records offer a public link, that a clean browser can open it, and that the private copy has no link. Open `/?prompt=curated.photo` to check the bundled example without publishing anything. For a frontend rollback, leave the additive policy in place. Earlier releases will ignore the link parameter.
7. On a staging deployment, search for an older published item and check both feed filters. Opt in, reload and interact with the page. Verify aggregate reporting as an administrator, then opt out again. Do not generate synthetic measurements in production.
8. Promote only after the checks pass. Monitor Vercel build status, Auth errors, database request volume and Storage usage. Run Supabase's database advisors on the actual hosted project.

## Rollback

Retain the previous Vercel deployment and a verified database and Storage backup. Roll back the frontend through Vercel if required. Keep the new access policies active and pause community uploads during an incompatible client rollback. Review any database rollback separately to avoid losing post-release submissions or reopening public upload access. Export private libraries with previews before downgrading. Older clients can discard new cover and starter fields on write.
