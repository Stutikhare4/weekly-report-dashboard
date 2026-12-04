-- Weekly Report Dashboard — Supabase schema (shared projects, three roles)
-- Run in Supabase: SQL Editor → New query → paste all of this → Run. Safe to re-run.
--
-- Model
--   profiles           one row per person who has signed in (Google), with their role
--   wr_projects        one row per project: its details and all its weekly reports, as JSONB
--   wr_project_shares  who else may see / edit a project, by email (works before they sign in)
--   wr_activity_log    sign-ins and project changes, for the admin's usage view
--
-- The wr_ prefix is deliberate: this Supabase project already had an unrelated `projects`
-- table (uuid ids), and these names keep the two apart. Older tables are left untouched.
--
-- Roles
--   user     (default) creates, edits and deletes own projects; plus projects shared with them
--   manager  everything a Team member can, plus FULL access (see, edit, delete, share) to the
--            projects of the Team members in their team (wr_team_members). No default access to
--            anyone else's projects.
--   admin    full access to everything, changes roles and teams, sees usage
--
-- Every rule below is enforced by the database (row-level security). The app hides what a
-- person cannot do, but that is convenience; this file is the control.

-- ============================================================ profiles
create table if not exists public.profiles (
  id            uuid primary key references auth.users on delete cascade,
  email         text not null,
  display_name  text,
  role          text not null default 'user',
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

-- The project may already hold a `profiles` table from an earlier setup (this one had
-- id/email/role/full_name). Bring it to this shape without dropping rows or columns.
alter table public.profiles add column if not exists email        text;
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists role         text;
alter table public.profiles add column if not exists created_at   timestamptz not null default now();
alter table public.profiles add column if not exists last_seen_at timestamptz not null default now();

do $$
declare rec record;
begin
  -- Any other NOT NULL column without a default (full_name, say) would fail every sign-up.
  for rec in
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and is_nullable = 'NO' and column_default is null
      and column_name not in ('id', 'email', 'role')
  loop
    execute format('alter table public.profiles alter column %I drop not null', rec.column_name);
  end loop;

  -- Any older check on role (other names, other values) is replaced by ours.
  for rec in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', rec.conname);
  end loop;
end $$;

update public.profiles set role = 'user' where role is null or role not in ('admin', 'manager', 'user');
alter table public.profiles alter column role set default 'user';
alter table public.profiles alter column role set not null;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'manager', 'user'));

alter table public.profiles enable row level security;

-- ============================================================ access settings
create table if not exists public.access_rules (
  id             int primary key default 1,
  allowed_domain text not null default 'webengage.com',
  constraint one_row check (id = 1)
);
-- An older access_rules may lack the column; add it rather than fail.
alter table public.access_rules add column if not exists allowed_domain text not null default 'webengage.com';
insert into public.access_rules (id, allowed_domain) values (1, 'webengage.com')
on conflict (id) do nothing;
alter table public.access_rules enable row level security;

-- Whoever is listed here becomes admin on first sign-in.
create table if not exists public.bootstrap_admins (email text primary key);
insert into public.bootstrap_admins (email) values ('stuti.khare@webengage.com')
on conflict (email) do nothing;
alter table public.bootstrap_admins enable row level security;

-- Roles assigned by email, by the admin (Settings → People & roles). Works before the person has
-- ever signed in: handle_new_user reads it at sign-up, and assign_role() applies changes to
-- anyone already signed in. People with no row are Team members too; listing them is optional.
create table if not exists public.wr_role_assignments (
  email       text primary key,
  role        text not null check (role in ('admin', 'manager', 'user')),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
alter table public.wr_role_assignments enable row level security;

-- The first managers. `do nothing`: re-running this file never undoes a later change made in
-- the app.
insert into public.wr_role_assignments (email, role, updated_by) values
  ('shaharyar.zaidi@webengage.com',   'manager', 'schema.sql'),
  ('pritesh.burngule@webengage.com',  'manager', 'schema.sql'),
  ('sachin.padikkala@webengage.com',  'manager', 'schema.sql')
on conflict (email) do nothing;

-- Which Team members belong to which manager, by email (set by the admin in Settings → Teams;
-- works before either person has signed in). A person may be in more than one manager's team.
create table if not exists public.wr_team_members (
  manager_email  text not null,
  member_email   text not null,
  created_at     timestamptz not null default now(),
  created_by     text,
  primary key (manager_email, member_email)
);
alter table public.wr_team_members enable row level security;

-- ============================================================ projects
create table if not exists public.wr_projects (
  id           text primary key,                       -- the app's own project id
  owner_id     uuid not null references auth.users on delete restrict,
  owner_email  text not null,
  project      jsonb not null default '{}'::jsonb,     -- name, dates, team, scope, status ...
  updates      jsonb not null default '[]'::jsonb,     -- the project's weekly reports
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);
alter table public.wr_projects enable row level security;

create table if not exists public.wr_project_shares (
  project_id  text not null references public.wr_projects on delete cascade,
  email       text not null,
  access      text not null default 'read' check (access in ('read', 'edit')),
  created_at  timestamptz not null default now(),
  created_by  text,
  primary key (project_id, email)
);
alter table public.wr_project_shares enable row level security;

create table if not exists public.wr_activity_log (
  id          bigint generated always as identity primary key,
  user_id     uuid,
  email       text,
  action      text not null,                            -- signin | create | edit | delete | share
  project_id  text,
  at          timestamptz not null default now()
);
create index if not exists wr_activity_log_at on public.wr_activity_log (at desc);
alter table public.wr_activity_log enable row level security;

-- ============================================================ helpers
-- SECURITY DEFINER so policies can ask these questions without recursing into each other.
create or replace function public.my_email()
returns text language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'user');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_role() = 'admin';
$$;

create or replace function public.share_access(pid text)
returns text language sql stable security definer set search_path = public as $$
  select access from public.wr_project_shares where project_id = pid and email = public.my_email();
$$;

-- True when the signed-in person is a manager and `member` is in their team.
create or replace function public.manages(member text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_role() = 'manager'
     and exists (select 1 from public.wr_team_members
                 where manager_email = public.my_email() and member_email = lower(member));
$$;

create or replace function public.can_read_project(pid text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.wr_projects
                 where id = pid and (owner_id = auth.uid() or public.manages(owner_email)))
      or public.share_access(pid) is not null;
$$;

create or replace function public.can_edit_project(pid text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.wr_projects where id = pid and owner_id = auth.uid())
      or public.share_access(pid) = 'edit';
$$;

-- Full control of a project (used for its shares): owner, admin, or the owner's manager.
create or replace function public.owns_project(pid text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.wr_projects
                 where id = pid and (owner_id = auth.uid() or public.manages(owner_email)));
$$;

-- ============================================================ policies
-- profiles: everyone signed in may read names/emails/roles (needed to show owners and to
-- share by email); nobody writes a profile directly — roles change via set_user_role().
drop policy if exists "read own profile"   on public.profiles;
drop policy if exists "update own profile" on public.profiles;
drop policy if exists "profiles readable"  on public.profiles;
create policy "profiles readable" on public.profiles for select to authenticated using (true);

drop policy if exists "read access rules" on public.access_rules;
create policy "read access rules" on public.access_rules for select to authenticated using (true);

drop policy if exists "projects select" on public.wr_projects;
drop policy if exists "projects insert" on public.wr_projects;
drop policy if exists "projects update" on public.wr_projects;
drop policy if exists "projects delete" on public.wr_projects;
-- The policies read the row's own owner_id rather than calling can_read_project(id) etc.,
-- which look the row up in this same table. That lookup cannot see a row the current statement
-- is inserting, so "insert … returning" (what the app does) failed for every non-admin with
-- "new row violates row-level security policy" (found Dec 2026: a Team member's new project
-- never saved). Admins were unaffected because is_admin() needs no lookup.
create policy "projects select" on public.wr_projects for select to authenticated
  using (owner_id = auth.uid() or public.is_admin() or public.manages(owner_email)
         or public.share_access(id) is not null);
create policy "projects insert" on public.wr_projects for insert to authenticated
  with check (owner_id = auth.uid());
-- One rule for every role: owner, admin, the owner's manager, or shared "can edit".
create policy "projects update" on public.wr_projects for update to authenticated
  using (owner_id = auth.uid() or public.is_admin() or public.manages(owner_email)
         or public.share_access(id) = 'edit')
  with check (owner_id = auth.uid() or public.is_admin() or public.manages(owner_email)
              or public.share_access(id) = 'edit');
create policy "projects delete" on public.wr_projects for delete to authenticated
  using (owner_id = auth.uid() or public.is_admin() or public.manages(owner_email));

-- Shares: the owner (or admin) manages them; a person can see the shares naming them.
drop policy if exists "shares select" on public.wr_project_shares;
drop policy if exists "shares write"  on public.wr_project_shares;
create policy "shares select" on public.wr_project_shares for select to authenticated
  using (public.owns_project(project_id) or email = public.my_email());
create policy "shares write" on public.wr_project_shares for all to authenticated
  using (public.owns_project(project_id)) with check (public.owns_project(project_id));

-- Activity is written only by triggers / functions below and read only by admin.
drop policy if exists "activity admin" on public.wr_activity_log;
create policy "activity admin" on public.wr_activity_log for select to authenticated
  using (public.is_admin());

-- ============================================================ table privileges
revoke all on public.profiles, public.wr_projects, public.wr_project_shares, public.wr_activity_log,
              public.access_rules, public.bootstrap_admins from anon;
-- Read and written only through assign_role() / list_role_assignments().
revoke all on public.wr_role_assignments from anon, authenticated;
-- Read and written only through add_team_member() / remove_team_member() / list_team_members().
revoke all on public.wr_team_members from anon, authenticated;
revoke insert, update, delete on public.profiles from authenticated;
grant select on public.profiles, public.access_rules to authenticated;
grant select, insert, update, delete on public.wr_projects, public.wr_project_shares to authenticated;
grant select on public.wr_activity_log to authenticated;

-- ============================================================ triggers
-- New sign-up: enforce the company domain, create the profile, grant bootstrap admins.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  domain  text;
  granted text := 'user';
begin
  select allowed_domain into domain from public.access_rules where id = 1;
  if coalesce(domain, '') <> '' and lower(new.email) not like '%@' || lower(domain) then
    raise exception 'Access is restricted to @% accounts', domain;
  end if;

  if exists (select 1 from public.bootstrap_admins where lower(email) = lower(new.email)) then
    granted := 'admin';
  else
    -- A role the admin assigned by email before this person ever signed in.
    select role into granted from public.wr_role_assignments where email = lower(new.email);
    granted := coalesce(granted, 'user');
  end if;

  insert into public.profiles (id, email, display_name, role)
  values (new.id, lower(new.email),
          coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
          granted)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Projects: stamp who/when, keep the owner fixed (only admin may reassign), and log.
create or replace function public.wr_projects_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := public.my_email();
  if tg_op = 'INSERT' then
    new.owner_email := public.my_email();
    new.created_at  := now();
  elsif (new.owner_id is distinct from old.owner_id or new.owner_email is distinct from old.owner_email)
        and not public.is_admin() then
    new.owner_id    := old.owner_id;
    new.owner_email := old.owner_email;
  end if;
  return new;
end;
$$;

drop trigger if exists wr_projects_stamp on public.wr_projects;
create trigger wr_projects_stamp before insert or update on public.wr_projects
  for each row execute function public.wr_projects_stamp();

create or replace function public.wr_projects_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.wr_activity_log (user_id, email, action, project_id)
  values (auth.uid(), public.my_email(),
          case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'edit' else 'delete' end,
          coalesce(new.id, old.id));
  return null;
end;
$$;

drop trigger if exists wr_projects_log on public.wr_projects;
create trigger wr_projects_log after insert or update or delete on public.wr_projects
  for each row execute function public.wr_projects_log();

create or replace function public.wr_shares_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.email := lower(trim(new.email));
  new.created_by := public.my_email();
  insert into public.wr_activity_log (user_id, email, action, project_id)
  values (auth.uid(), public.my_email(), 'share', new.project_id);
  return new;
end;
$$;

drop trigger if exists wr_shares_stamp on public.wr_project_shares;
create trigger wr_shares_stamp before insert or update on public.wr_project_shares
  for each row execute function public.wr_shares_stamp();

-- ============================================================ functions the app calls
-- On each sign-in: stamp last_seen and log it.
create or replace function public.touch_last_seen()
returns void language sql security definer set search_path = public as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
  insert into public.wr_activity_log (user_id, email, action) values (auth.uid(), public.my_email(), 'signin');
$$;
grant execute on function public.touch_last_seen() to authenticated;

-- Changing a signed-in person's role goes through the assignments table too, so there is one
-- record of who was given what.
create or replace function public.set_user_role(target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare target_email text;
begin
  if not public.is_admin() then raise exception 'only an admin may change roles'; end if;
  select email into target_email from public.profiles where id = target;
  if target_email is null then raise exception 'no such user'; end if;
  perform public.assign_role(target_email, new_role);
end;
$$;
grant execute on function public.set_user_role(uuid, text) to authenticated;

-- Assign a role by email (signed in or not). 'user' removes the assignment.
create or replace function public.assign_role(target_email text, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare addr text := lower(trim(target_email));
begin
  if not public.is_admin() then raise exception 'only an admin may change roles'; end if;
  if new_role not in ('admin', 'manager', 'user') then raise exception 'unknown role: %', new_role; end if;
  if addr = public.my_email() and new_role <> 'admin' then
    raise exception 'you cannot remove your own admin role';
  end if;
  if addr not like '%@' || (select lower(allowed_domain) from public.access_rules where id = 1) then
    raise exception 'only company addresses can be given a role';
  end if;

  -- Team members are listed too (added ahead of their first sign-in); remove_role() unlists.
  insert into public.wr_role_assignments (email, role, updated_at, updated_by)
  values (addr, new_role, now(), public.my_email())
  on conflict (email) do update set role = excluded.role, updated_at = now(), updated_by = excluded.updated_by;

  update public.profiles set role = new_role where email = addr;
end;
$$;
grant execute on function public.assign_role(text, text) to authenticated;

-- Take someone off the list: they become (or stay) a Team member.
create or replace function public.remove_role(target_email text)
returns void language plpgsql security definer set search_path = public as $$
declare addr text := lower(trim(target_email));
begin
  if not public.is_admin() then raise exception 'only an admin may change roles'; end if;
  if addr = public.my_email() then raise exception 'you cannot remove your own admin role'; end if;
  delete from public.wr_role_assignments where email = addr;
  update public.profiles set role = 'user'
  where email = addr and email not in (select lower(email) from public.bootstrap_admins);
end;
$$;
grant execute on function public.remove_role(text) to authenticated;

-- Everyone with a role other than Team member, signed in yet or not (admin only).
create or replace function public.list_role_assignments()
returns table (email text, role text, signed_in boolean, updated_at timestamptz, updated_by text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'only an admin may view roles'; end if;
  return query
    select a.email, a.role, exists (select 1 from public.profiles p where p.email = a.email),
           a.updated_at, a.updated_by
    from public.wr_role_assignments a
    order by a.role, a.email;
end;
$$;
grant execute on function public.list_role_assignments() to authenticated;

-- Teams (admin only): put a Team member in a manager's team, or take them out.
create or replace function public.add_team_member(manager text, member text)
returns void language plpgsql security definer set search_path = public as $$
declare
  m   text := lower(trim(manager));
  t   text := lower(trim(member));
  dom text := (select lower(allowed_domain) from public.access_rules where id = 1);
begin
  if not public.is_admin() then raise exception 'only an admin may change teams'; end if;
  if m = t then raise exception 'a manager cannot be in their own team'; end if;
  if m not like '%@' || dom or t not like '%@' || dom then
    raise exception 'only company addresses can be in a team';
  end if;
  if coalesce((select role from public.wr_role_assignments where email = m),
              (select role from public.profiles where email = m)) is distinct from 'manager' then
    raise exception '% is not a manager', m;
  end if;
  insert into public.wr_team_members (manager_email, member_email, created_by)
  values (m, t, public.my_email())
  on conflict do nothing;
end;
$$;
grant execute on function public.add_team_member(text, text) to authenticated;

create or replace function public.remove_team_member(manager text, member text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'only an admin may change teams'; end if;
  delete from public.wr_team_members
  where manager_email = lower(trim(manager)) and member_email = lower(trim(member));
end;
$$;
grant execute on function public.remove_team_member(text, text) to authenticated;

-- The admin sees every team; a manager sees their own (the app uses it to know whose projects
-- they have full access to). Team members get nothing.
create or replace function public.list_team_members()
returns table (manager_email text, member_email text, member_signed_in boolean)
language sql stable security definer set search_path = public as $$
  select t.manager_email, t.member_email,
         exists (select 1 from public.profiles p where p.email = t.member_email)
  from public.wr_team_members t
  where public.is_admin() or (public.my_role() = 'manager' and t.manager_email = public.my_email())
  order by t.manager_email, t.member_email;
$$;
grant execute on function public.list_team_members() to authenticated;

-- Apply the assignments to anyone who signed in before they were made (e.g. the three seeded
-- managers, if they had already signed in as Team members).
update public.profiles p set role = a.role
from public.wr_role_assignments a
where p.email = a.email and p.role <> a.role and p.role <> 'admin';

-- The admin's usage view: one row per person.
drop function if exists public.admin_usage();
create or replace function public.admin_usage()
returns table (id uuid, email text, display_name text, role text, created_at timestamptz,
               last_seen_at timestamptz, projects_owned bigint, signins_30d bigint, edits_30d bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'only an admin may view usage'; end if;
  return query
    select p.id, p.email, p.display_name, p.role, p.created_at, p.last_seen_at,
           (select count(*) from public.wr_projects pr where pr.owner_id = p.id),
           (select count(*) from public.wr_activity_log a where a.user_id = p.id and a.action = 'signin'
              and a.at > now() - interval '30 days'),
           (select count(*) from public.wr_activity_log a where a.user_id = p.id
              and a.action in ('create', 'edit', 'delete', 'share') and a.at > now() - interval '30 days')
    from public.profiles p
    order by p.last_seen_at desc;
end;
$$;
grant execute on function public.admin_usage() to authenticated;

-- Make PostgREST pick up the new tables immediately.
notify pgrst, 'reload schema';
