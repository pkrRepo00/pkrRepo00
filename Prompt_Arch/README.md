# Prompt Arch

Prompt Arch pairs a private, account-based prompt library with a public, moderated Community. You can also use the app as a guest in one browser.

## Your private and public spaces

- Sign in with **Google** or email. **My library** starts empty for each new account. Prompts, favorites, collections and uploaded previews are private to that account. Saving requires a connection. Open the app with the same account on another device to see your work. Use **Refresh library** if the app is already open. A conflicting save asks you to copy your edits and reload.
- **Community → Curated** includes 19 bundled prompts plus published entries from the archive. **Community uploads** shows approved member submissions. Open one and choose **Save to library** to keep an editable copy. Public uploads stay with the public entry. Built-in covers travel with the copy.
- Open a published prompt and choose **Copy public link**. The canonical /p/ URL carries a source and ID only. In Vercel, the server returns public-only link-preview metadata and a readable excerpt; older query-string links still open. The recipient can fill variables, copy the prompt or save an independent copy. A removed or hidden item is unavailable via its old link. Private prompts and pending submissions have no share link.
- On Community, **New prompt** offers **Private prompt** or **Share publicly**. A private prompt opens the personal or guest editor, never the archive form. Choose **Share publicly…** on a saved private prompt to review a separate submission. You must select any public preview again. Members submit for moderation. Administrators can publish immediately. Changes to a private copy never update a public entry. Members can submit 10 Community prompts and upload 20 public previews per UTC day; administrators can upload 100 public previews. Each signed-in account can upload 100 private previews per UTC day. Deleting items does not reset the allowance.
- Published database prompts have a **Report prompt** action in their details and shared page. Sign-in is required; choose a reason and optional details. One report per account per prompt, up to 10 reports per UTC day. Only administrators can open the **Report queue** in Community and dismiss a report or unpublish its target. Reporter email and identity are not returned to the queue. Private prompts and bundled examples cannot be reported through this archive flow.
- Administrators can choose **Unpublish** from the three-dot menu of a published database entry in Curated or Community uploads. Confirm to hide it from public browsing, search and shared prompt links. The original record, preview and independently saved private copies are retained. Bundled examples are not database publications. Previously issued signed preview URLs can remain valid until expiry.
- Find your review requests in **Community → My submissions**. **In review** means moderators can review the submission. **Published** means it appears in Community uploads. **Not published** means it is hidden from public browsing. Refresh to check for a decision. Direct administrator publications go to Curated. You can withdraw your own submission from its three-dot menu after confirmation, at any stage. This deletes the separate submission, not your private prompt. Preview removal is attempted only after the row is confirmed deleted and no remaining archive entry references it. A cleanup warning means the file was retained or removal was unconfirmed.
- As a guest, the library is stored in your current browser. To copy existing work into your account, sign in on the same browser and site, then choose **My library → Import prompts → Review browser prompts**. Review the titles and counts, then select **Import**. Untouched starter examples are skipped. The guest originals remain accessible to anyone using that browser profile, even after sign-out.

## Reset an email password

Choose **Sign in → Forgot password?**, enter the account email and select **Send reset link**. Open the newest email link in the same browser profile on the device where you requested it. Enter the new password twice, with at least 15 characters, then choose **Update password**. If the link expires, request another one. For Google sign-in, use **Continue with Google** and manage your password with Google.

## Run locally

Use Node.js 24 LTS and npm. Run commands from this directory, `Prompt_Arch` in the parent repository.

```sh
npm ci
npm run dev
```

Use the URL printed by Vite. Use localhost or HTTPS so that clipboard access and browser-generated IDs are available. For the optimized application, run `npm run build` and then `npm run preview`.

## Using the library

- Save a prompt with **New prompt**, paste a body or start from a template, then choose a collection. Model settings and the preview are optional. A fresh guest library gets 12 editable examples. **Settings → Remove starter prompts** removes untouched examples, including starred ones. Editing an example makes it your own.
- Write reusable fields like `{{audience}}`. Open the prompt, fill in any fields, and copy the result. Missing values remain as placeholders. Values stay in the dialog. The card’s **Copy** action copies the original prompt and its generation settings. In the dialog you can exclude settings.
- Search matches all words across titles, content, tags, collections, types and settings. Select a tag to search for it. **Recent** shows the ten newest additions. **More** includes the less common prompt types and an untagged filter.
- The star adds a favorite. The three-dot menu lets you edit, duplicate or delete. Select a collection to rename it or delete it. Deleting a collection moves its prompts to Uncategorized.
- The Curated tab keeps the built-in prompts available if the archive is offline. While viewing either public feed, type in Search to match all published pages and bundled examples. Choose **All public**, **Curated** or **Community uploads** to set the scope. Terms match across title, text, tags and settings. Public queries are sent to Supabase after a short pause. Public type filters and sorting apply before pagination even without a keyword. Search in personal libraries stays local. Review queues and submission history filter loaded pages only. The app checks one additional row to decide whether to offer another page. Private preview downloads start near the viewport or when you open a prompt.
- Use **Settings** or the sun or moon button to change theme. Keyboard shortcuts include `Ctrl/⌘ K` for search, `N` for a new prompt, `Ctrl/⌘ Enter` to save and `Esc` to close. Only **Discard** clears a changed draft without saving. The app asks the browser to warn before leaving during edits or a save. Mobile browsers may skip this warning. Drafts are kept in memory.

## Performance preferences

**Settings → Performance** is off by default. Opting in on this browser loads the locally bundled Web Vitals library starting on the next page load. Turn it off at any time. Global Privacy Control or Do Not Track disables reporting. The preference applies to this browser profile on this site, including when signed out.

Reports contain only a metric code and a rating. They exclude exact timings, prompt content, page URLs, account IDs, cookies and sign-in tokens. The Supabase API receives ordinary network metadata such as IP addresses. This app stores aggregate counts only. A measurement can be skipped when the browser does not support a metric or a request cannot be delivered.

Administrators can open **Settings → Site performance** without opting in. It shows the share of good measurements and counts for the last 28 UTC calendar days, including today. LCP measures loading speed, INP measures responsiveness and CLS measures visual stability. Counts can differ because some pages have no interaction. The dashboard is a sample of measurements from participating browsers.

## Data and portability

Account libraries use one versioned Supabase record per user, with an 8 MiB limit on the stored JSON. Preview files are stored separately in the private `personal-previews` bucket. Signing out closes the account workspace. A failed cloud request offers a retry and keeps guest data separate.

Guest records stay in `localStorage` under `prompt-arch-library-v1`. Preview files stay in the `media` store of the existing IndexedDB database `prompt-arch-media-v1`. The app accepts legacy arrays and objects with a prompts array. It writes version 3 on the next successful change. An unreadable library is preserved for recovery. A stale tab will ask you to reload before saving.

**Export guest data before changing domains, clearing site data or switching devices.** Guest storage belongs to one browser profile and origin. Anyone with access to that browser profile can read it. Keep secrets out of prompts and backups.

Use **Import & export** for a JSON backup. Select **Include uploaded previews** to embed files as data URLs. Otherwise only text, metadata, built-in cover names, favorites and collections travel. The total backup limit is 48 MB including base64 encoding. Keep separate copies of large originals. Private and guest images can be up to 5 MB and videos up to 20 MB. Browsers enforce their own storage quotas.

Import JSON, plain text, Markdown, `.prompt` or `.prompts`. Import accepts up to 48 MB per selection and 12 MB per non-JSON file. Review the totals before merging. Matching title and content pairs are skipped. Invalid previews are counted as skipped while usable text is retained. Imported records and attachments get fresh IDs. Existing records are never overwritten. To restore a guest backup on a fresh device, remove the starter prompts first if you want only your own library.

Example JSON input

```json
{
  "categories": ["Writing"],
  "prompts": [
    {
      "title": "Shorten a draft",
      "content": "Condense {{draft}} to 150 words for {{audience}}.",
      "promptType": "Text",
      "category": "Writing",
      "tags": ["editing"]
    }
  ]
}
```

## Verify changes

```sh
# If there is no system Chromium and no Playwright browser yet
npx playwright install chromium
npm run check
```

`npm run check` runs the checks below. Set `CHROMIUM_PATH` for a custom Chromium executable. The test server listens only on 127.0.0.1 port 4191.

| Command | Coverage |
| --- | --- |
| `npm run lint` | Oxlint correctness checks and Prettier formatting |
| `npm run typecheck` | Strict TypeScript validation, also included in the build |
| `npm test` | Import, compatibility, copy formatting, search, failed writes and database policies using an in-memory PostgreSQL instance |
| `npm run build` | TypeScript checking for the app, configuration and tests, then a Vite production build in `dist/` |
| `npm run test:e2e` | Playwright tests against the current build, including mobile layouts, keyboard actions, browser storage, clipboard, accessibility, headers and simulated Supabase HTTP responses |

Text and background colors switch together when changing themes to preserve contrast during the change. Axe checks selected account, library, editor, mobile moderation and submission views against WCAG A and AA tags through 2.2. A passing run still requires manual keyboard, zoom and screen reader review.

The PostgreSQL suite uses PGlite with stand-ins for Supabase's Auth and Storage schemas. Browser tests intercept cloud calls. They do not send email, upload to the production bucket or modify the hosted database. Complete the live checks in [DEPLOYMENT.md](DEPLOYMENT.md) for a release with community features.

## Project map

| Location | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/Library.tsx` | Workspace, navigation, search, grid, list and main actions |
| `src/Editor.tsx`, `src/ui.tsx`, `src/dialogs.tsx` | Editing, variable filling, copy controls, backups and accounts |
| `src/useLibrary.ts`, `src/model.ts`, `src/media.ts` | Account and guest storage, conflict handling, validation, search, backups and previews |
| `src/starters.ts`, `src/templates.ts`, `public/covers/` | Original example prompts, templates and WebP covers |
| `src/Community.tsx`, `src/cloud.ts`, `src/config.ts`, `src/origin.ts` | On-demand community UI, Supabase client, auth, uploads and moderation |
| `src/links.ts`, `src/SharedPrompt.tsx` | Public URLs, publication checks and retry UI |
| `src/vitals.ts`, `src/Performance.tsx` | Opt-in measurement and administrator reporting |
| `src/styles.css` | Theme tokens, responsive layouts, reduced-motion and focus styles |
| `supabase/` | Fresh schema and incremental SQL upgrades |
| `vite.config.ts`, `vercel.json` | Build validation, production headers and asset caching |
| `tests/` | Unit, database and browser tests |

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for Vercel settings, Supabase upgrades, provider callbacks, operations and rollback. Build from the app directory. Only `dist/` is public. Runtime fonts, cover art, icons and scripts are self-hosted. The editor and community code load on demand.
