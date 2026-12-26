-- STEP 1. Paste all of this into Supabase > SQL Editor and press Run. Do it once.
begin;
-- Sustainable Youth Council. Only the server function reaches these tables.
create table volunteers (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  name text not null check (char_length(name) between 1 and 80),
  phone text not null,
  area text not null,
  occupation text not null default '',
  school text not null default '',
  class_name text not null default '',
  skills text not null default '',
  adult boolean not null,
  guardian_name text not null default '',
  guardian_phone text not null default '',
  guardian_ok boolean not null default false,
  guardian_photo_ok boolean not null default false,
  guardian_checked boolean not null default false,
  -- Set when someone registered as under 18 says they are an adult. An organiser must confirm it.
  was_minor boolean not null default false,
  former_guardian text not null default '',
  show_public boolean not null default false,
  photo_path text,
  role text not null default '',
  task text not null default '',
  team boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'inactive')),
  token_hash text not null unique,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (adult or (guardian_ok and guardian_name <> '' and guardian_phone <> '')),
  check (status <> 'approved' or adult or guardian_checked),
  check (status <> 'approved' or not (adult and was_minor)),
  check (status <> 'approved' or code is not null)
);
create index volunteers_status on volunteers (status, created_at desc);
create sequence volunteer_number;

-- Photos nobody uses any more. A trigger fills this together with the change itself, so none is forgotten.
create table photo_trash (path text primary key, added_at timestamptz not null default now());
create function trash_old_photo() returns trigger language plpgsql set search_path = public as $$
begin
  if old.photo_path is not null and (tg_op = 'DELETE' or new.photo_path is distinct from old.photo_path) then
    insert into photo_trash (path) values (old.photo_path) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger volunteers_old_photo after delete or update of photo_path on volunteers
  for each row execute function trash_old_photo();

create table suggestions (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 1000),
  topic text not null default '',
  name text not null default '',
  phone text not null default '',
  status text not null default 'new' check (status in ('new', 'read', 'done', 'spam')),
  created_at timestamptz not null default now()
);
create index suggestions_status on suggestions (status, created_at desc);

-- People allowed into the admin page. The id comes from Supabase Auth.
create table admins (user_id uuid primary key, name text not null default '');

create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);

-- No policies are added on purpose: the public roles can read and write nothing.
alter table volunteers enable row level security;
alter table suggestions enable row level security;
alter table admins enable row level security;
alter table rate_limits enable row level security;
alter table photo_trash enable row level security;
revoke all on volunteers, suggestions, admins, rate_limits, photo_trash from anon, authenticated;
revoke all on function trash_old_photo() from public, anon, authenticated;
revoke all on sequence volunteer_number from anon, authenticated;

-- Private storage for volunteer photos. No policies: only the API's secret key can read or write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 409600, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 409600, allowed_mime_types = array['image/jpeg'];

-- Forget the scrambled internet addresses within about a day, even when nobody visits.
create extension if not exists pg_cron;
select cron.schedule('forget-addresses', '17 * * * *', $$delete from public.rate_limits where window_start < now() - interval '1 day'$$);
commit;
