# Sustainable Youth Council website

Bilingual (Urdu and English) website. Pages are plain HTML made by Astro. Forms, profiles and the organiser page use one small API.

| Command | What it does |
|---|---|
| `npm install` | Gets the tools (needs Node 22.23 or newer) |
| `npm run local` | Builds and opens the whole site on this computer with sample people |
| `npm test` | Tests the rules, API, database driver and text |
| `npm run build && npm run test:built` | Builds the site and checks every page |
| `npm run setup-files` | Makes the files in `setup/` that are pasted into Supabase |
| `npm run build:live` | Builds the site for the internet into `dist-live` |
| `npm run test:browser` | Tests real use in Chrome (build first) |
| `node server/measure.ts` | Measures page size and speed on a slow phone |

- Text: `src/i18n/en.ts` and `src/i18n/ur.ts`. Contact details and donations: `src/config/site.ts`.
- API: `supabase/functions/_shared/api.ts`. Database: `supabase/migrations`.
- Going online and everyday use: [OWNER-GUIDE.md](OWNER-GUIDE.md).
