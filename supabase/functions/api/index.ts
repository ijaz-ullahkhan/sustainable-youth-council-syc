// The live API. Everything it does is in ../_shared, where it is tested.
import postgres from 'postgres';
import { createApi } from '../_shared/api.ts';
import { postgresSql, startOrExplain, supabaseDeps } from '../_shared/supabase.ts';

const env = (k: string) => Deno.env.get(k);
Deno.serve(startOrExplain(() => {
  const client = postgres(env('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 });
  return createApi(supabaseDeps({ env, sql: postgresSql(client) }));
}));
