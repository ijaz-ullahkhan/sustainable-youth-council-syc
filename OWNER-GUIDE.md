# Owner guide

## See the site on your computer
1. Open a terminal in this folder and run `npm run local`.
2. Open http://localhost:4321.
3. The organiser page is at http://localhost:4321/en/admin/. The email, password and code are in `.local/sign-in.json`.

Everything there is made up and stays on your computer. To start again with fresh sample people, stop the site and delete the `.local` folder.

## Everyday work (organiser page)
- **Waiting:** new volunteers. Check the photo and details, call them, then tap Approve. They get an ID such as SYC-26-0001.
- **Under 18:** call the parent or guardian first, then tick the box. The site does not let you approve without it.
- **Was under 18, now says adult:** the page shows a warning and the old guardian's number. Check the age with them before approving.
- **When a volunteer changes something,** they return to Waiting and disappear from the public page until you approve again. Their ID stays the same.
- **Lost link:** open Details, tap "Make a new private link" and send it to that person only.
- **Download list** gives a file for Excel. It has phone numbers, so do not share it in groups.

## Team members
Team members register like everyone else. After you approve them, open Details, type their role, tick "Team member" and save. They then appear under "Our team" on the volunteers page.

## Change text or contact details
- Upcoming events: the `events` part of `src/i18n/ur.ts` and `src/i18n/en.ts`. Remove an event when it is over.
- Photos: put them in `src/assets/memories` (a large `name.webp` and a small `name-s.webp`), then add the name and a description under `memories` in both text files.
- Words: `src/i18n/ur.ts` and `src/i18n/en.ts`. Change both.
- Phone, WhatsApp, email, TikTok, Facebook: `src/config/site.ts`.
- Then upload the changed files to GitHub. Vercel builds the site again by itself.

## Donations
The Easypaisa and JazzCash accounts are in `src/config/site.ts`, under `donations`. Set `enabled` to `false` to hide them.

When you have the registration office and number, fill in `registration` in the same file. The donation page then shows them by itself. Also change the line on the About page (`about`, `open` in both files in `src/i18n/`) that says the details are not on the website yet.

## Put the site online (first time)
Follow SETUP-GUIDE.pdf, which comes in the same zip. In short:
1. GitHub: upload the `src` folder, then everything else (GitHub takes at most 100 files at a time).
2. Vercel: import the repository. The Root Directory is the folder that contains `package.json`.
3. Supabase: run `setup/1-database.sql`, make a function named `api` from `setup/2-server.ts` with "Verify JWT" off, add the secret `SITE_ORIGINS` (the website address), turn off new sign-ups, add the organiser as a user, then run `setup/3-organiser.sql` with their email.
4. Vercel: add the environment variable `PUBLIC_API_URL` (the Supabase project address), then redeploy.

Never send a password or a secret key to anyone. If the code in `supabase/` changes, run `npm run setup-files` and paste `2-server.ts` again.

**Another host, such as Cloudflare Pages:** fill in `live` in `src/config/site.ts`, run `npm run build:live` and upload `dist-live`.

**Check before telling people**
1. Open `/en/admin/`, sign in and add the key to an authenticator app. Do this at once: until it is done, the password alone is enough to set it up.
2. Register yourself from a phone, approve it, open your card and save it, then delete it.
3. Send a suggestion and read it.
4. Open the site on a cheap Android phone in both languages.

The whole live setup has been rehearsed on one computer with stand-ins for Supabase and Vercel, never on the real services, so do not skip these checks.

## Look after it
- Supabase's free plan pauses a project that nobody uses for about a week, and it has no automatic backups. Tap "Download list" once a week and keep the file somewhere private.
- Remove volunteers who have left. Do not keep details you no longer need.
- If an organiser leaves, delete their user in Supabase and their row in `admins`.
