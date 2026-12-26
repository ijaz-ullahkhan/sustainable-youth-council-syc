// npm run setup-files: writes the three files that are pasted into the Supabase website, into setup/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const at = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const read = (p: string) => readFileSync(at(p), 'utf8').replace(/\r\n/g, '\n').trim();

export async function setupFiles(): Promise<Record<string, string>> {
  const bundle = await rolldown({ input: at('supabase/functions/api/index.ts'), external: ['postgres'], logLevel: 'silent' });
  const { output } = await bundle.generate({ format: 'esm', comments: false });
  await bundle.close();
  const code = output[0].code.replace(/\r\n/g, '\n').replace(/from ["']postgres["']/, 'from "npm:postgres@3.4.7"').trim();
  return {
    '1-database.sql': `-- STEP 1. Paste all of this into Supabase > SQL Editor and press Run. Do it once.\nbegin;\n${read('supabase/migrations/0001_init.sql')}\n\n${read('supabase/migrations/0002_photos.sql')}\ncommit;\n`,
    '2-server.ts': `// STEP 2. Paste all of this into Supabase > Edge Functions, in a function named: api\n// Made from supabase/functions. Do not edit it here.\n${code}\n`,
    '3-organiser.sql': `-- STEP 3. Put the organiser's email between the quotes, then paste into SQL Editor and press Run.\n-- One row in the result means it worked. No rows means the email does not match a user.\ninsert into admins (user_id, name)\nselect id, 'Organiser' from auth.users where lower(email) = lower(trim('PUT-EMAIL-HERE'))\non conflict (user_id) do update set name = excluded.name\nreturning name;\n`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(at('setup'), { recursive: true });
  for (const [name, text] of Object.entries(await setupFiles())) writeFileSync(at(`setup/${name}`), text);
}
