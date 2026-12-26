# Prompt Arch

Prompt Arch is a personal prompt library with an optional, moderated Supabase community. The private library opens first and works without a network connection to Supabase. Your account is for sharing. It does not sync the library between browsers.

## Run locally

Use Node.js 24 LTS and npm. Run commands from this directory, `Prompt_Arch` in the parent repository.

```sh
npm ci
npm run dev
```

Use the URL printed by Vite. Use localhost or HTTPS so that clipboard access and browser-generated IDs are available. For the optimized application, run `npm run build` and then `npm run preview`.

## Using the library

- Save a prompt with **New prompt**, paste a body or start from a template, then choose a collection. Model settings and the preview are optional. A fresh browser gets 12 editable examples. **Settings → Remove starter prompts** removes untouched examples, including starred ones. Editing an example makes it your own.
- Write reusable fields like `{{audience}}`. Open the prompt, fill in any fields, and copy the result. Missing values remain as placeholders. Values stay in the dialog. The card’s **Copy** action copies the original prompt and its generation settings. In the dialog you can exclude settings.
- Search matches all words across titles, content, tags, collections, types and settings. Select a tag to search for it. **Recent** shows the ten newest additions. **More** includes the less common prompt types and an untagged filter.
- The star adds a favorite. The three-dot menu lets you edit, duplicate or delete. Select a collection to rename it or delete it. Deleting a collection moves its prompts to Uncategorized.
- **Community** separates curated entries from member uploads. **Save to library** copies the text, tags and settings. Remote files stay remote. Sign in to submit for review. Sharing from a local prompt opens a separate public form with its text and settings. You must choose any media again to share it.
- If the archive cannot load, the Curated tab offers seven built-in templates and a retry action. The community search and sort apply to loaded pages of 50 entries.
- Use **Settings** or the sun or moon button to change theme. Keyboard shortcuts include `Ctrl/⌘ K` for search, `N` for a new prompt, `Ctrl/⌘ Enter` to save and `Esc` to close. Edited drafts ask before being discarded.

## Data and portability

Local records stay in `localStorage` under `prompt-arch-library-v1`. Preview files stay in the `media` store of the existing IndexedDB database `prompt-arch-media-v1`. The app accepts legacy arrays and objects with a prompts array. It writes version 3 on the next successful change. An unreadable library is preserved for recovery. A stale tab will ask you to reload before saving.

**Export before changing domains, clearing site data or switching devices.** Storage belongs to one browser profile and origin. Anyone with access to that browser profile can read it. Keep secrets out of prompts and backups.

Use **Import & export** for a JSON backup. Select **Include uploaded previews** to embed files as data URLs. Otherwise only text, metadata, built-in cover names, favorites and collections travel. The total backup limit is 48 MB including base64 encoding. Keep separate copies of large originals. Local images can be up to 5 MB and videos up to 20 MB. Browsers enforce their own storage quotas.

Import JSON, plain text, Markdown, `.prompt` or `.prompts`. Import accepts up to 48 MB per selection and 12 MB per non-JSON file. Review the totals before merging. Matching title and content pairs are skipped. Invalid previews are counted as skipped while usable text is retained. Imported records and attachments get fresh IDs. Existing records are never overwritten. To restore from a backup to a fresh device, remove the starter prompts first if you want only your own library.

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

`npm run check` runs all three steps below. Set `CHROMIUM_PATH` for a custom Chromium executable. The test server listens only on 127.0.0.1 port 4191.

| Command | Coverage |
| --- | --- |
| `npm test` | Import, compatibility, copy formatting, search, failed writes and database policies using an in-memory PostgreSQL instance |
| `npm run build` | TypeScript checking for the app, configuration and tests, then a Vite production build in `dist/` |
| `npm run test:e2e` | Playwright tests against the current build, including mobile layouts, keyboard actions, browser storage, clipboard, accessibility, headers and simulated Supabase HTTP responses |

The PostgreSQL suite uses PGlite with stand-ins for Supabase's Auth and Storage schemas. Browser tests intercept cloud calls. They do not send email, upload to the production bucket or modify the hosted database. Complete the live checks in [DEPLOYMENT.md](DEPLOYMENT.md) for a release with community features.

## Project map

| Location | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/Library.tsx` | Workspace, navigation, search, grid, list and main actions |
| `src/Editor.tsx`, `src/ui.tsx`, `src/dialogs.tsx` | Editing, variable filling, copy controls, backups and accounts |
| `src/model.ts`, `src/media.ts` | Validation, compatibility, serialization, search and IndexedDB |
| `src/starters.ts`, `src/templates.ts`, `public/covers/` | Original example prompts, templates and WebP covers |
| `src/Community.tsx`, `src/cloud.ts`, `src/config.ts` | On-demand community UI, Supabase client, auth, uploads and moderation |
| `src/styles.css` | Theme tokens, responsive layouts, reduced-motion and focus styles |
| `supabase/` | Fresh schema and incremental SQL upgrades |
| `vite.config.ts`, `vercel.json` | Build validation, production headers and asset caching |
| `tests/` | Unit, database and browser tests |

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for Vercel settings, Supabase upgrades, provider callbacks, operations and rollback. Build from the app directory. Only `dist/` is public. Runtime fonts, cover art, icons and scripts are self-hosted. The editor and community code load on demand.
