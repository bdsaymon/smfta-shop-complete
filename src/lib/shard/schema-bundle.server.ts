// Concatenates every migration file in supabase/migrations at build time
// so admins can bootstrap a fresh Supabase shard with one click.
// Vite reads the raw .sql files during bundling — no runtime FS needed.
const files = import.meta.glob("/supabase/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function orderedFileNames(): string[] {
  return Object.keys(files).sort();
}

export function getSchemaBundle(): string {
  const parts: string[] = [];
  for (const name of orderedFileNames()) {
    const sql = files[name];
    parts.push(`-- >>> ${name}`);
    parts.push(sql);
    parts.push("-- <<<");
  }
  return parts.join("\n\n");
}

export function getBundleMeta() {
  const names = orderedFileNames();
  const bytes = names.reduce((n, k) => n + (files[k]?.length ?? 0), 0);
  return { count: names.length, bytes, first: names[0], last: names[names.length - 1] };
}

// Bootstrap SQL the operator must run ONCE in the target Supabase project's
// SQL editor. It creates a security-definer function that PostgREST exposes
// as an RPC, letting the admin panel push the full schema bundle remotely.
export const BOOTSTRAP_SQL = `-- Run this ONCE in the new Supabase project's SQL editor.
create or replace function public.exec_migration_sql(sql text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_catalog
as $$
declare
  result jsonb;
begin
  execute sql;
  return jsonb_build_object('ok', true);
exception when others then
  return jsonb_build_object('ok', false, 'error', SQLERRM, 'sqlstate', SQLSTATE);
end
$$;
revoke all on function public.exec_migration_sql(text) from public, anon, authenticated;
grant execute on function public.exec_migration_sql(text) to service_role;
`;
