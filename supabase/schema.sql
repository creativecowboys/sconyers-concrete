-- ============================================================================
-- SCONYERS CONCRETE — ADMIN / FIELD APP SCHEMA
-- ----------------------------------------------------------------------------
-- Paste this whole file into the Supabase SQL editor and run it once.
-- It is idempotent: re-running it is safe.
--
-- What it creates
--   * admin_invites  — the allowlist. Nobody can sign in unless their email is here.
--   * profiles       — one row per signed-in user, carrying their role.
--   * jobs           — the thing everything else hangs off.
--   * media_items    — photo/video uploads from the field. Live on upload; the
--                    uploader is the approver. (Dave, Sep 9 2026.)
--   * change_orders  — INTERNAL field-to-office notes. Not a contract document.
--   * crews / crew_events — crew schedule, published as a signed .ics feed.
--   * sov_lines      — Schedule of Values lines for 80/20 jobs (section 3d).
--   * documents      — the shared "Docs" folder (QR codes, forms). Anyone signed
--                    in reads and uploads; the office deletes. (Dave, Sep 9 2026.)
--   * storage buckets "job-media" and "docs" (both private) + their policies.
--
-- Roles
--   office : Chip, Heather, Brice. Full access, and the only role that deletes.
--   field  : crews. Read jobs, read and upload media, fix the labels on any
--            photo (job, date, caption, destination), raise change orders.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Extensions
-- ---------------------------------------------------------------------------
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Allowlist + profiles
-- ---------------------------------------------------------------------------

-- The allowlist. There is NO public signup: a magic link is only ever sent to
-- an email that appears here, and the signup trigger below refuses anyone else.
create table if not exists public.admin_invites (
  email       text primary key,
  role        text not null default 'field' check (role in ('office', 'field')),
  full_name   text,
  -- Text-message sign-in (Dec 17): digits with country code, no "+", the way
  -- Supabase Auth keeps phones, e.g. 17705551234.
  phone       text,
  created_at  timestamptz not null default now()
);
alter table public.admin_invites add column if not exists phone text;
create unique index if not exists admin_invites_phone_idx on public.admin_invites (phone) where phone is not null;

comment on table public.admin_invites is
  'Allowlist of emails permitted to sign in. Add a row before inviting someone.';

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  full_name   text,
  role        text not null default 'field' check (role in ('office', 'field')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Emails are matched case-insensitively everywhere.
create or replace function public.normalize_email(p_email text)
returns text
language sql
immutable
as $$ select lower(trim(p_email)) $$;

-- Phones as digits with the country code; a plain 10-digit number is US.
create or replace function public.normalize_phone(p_phone text)
returns text
language sql
immutable
as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) = 10
      then '1' || regexp_replace(p_phone, '\D', '', 'g')
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) = 0 then null
    else regexp_replace(p_phone, '\D', '', 'g')
  end
$$;

-- Keep admin_invites.email and .phone normalised so the lookups below always hit.
create or replace function public.admin_invites_normalize()
returns trigger
language plpgsql
as $$
begin
  new.email := public.normalize_email(new.email);
  new.phone := public.normalize_phone(new.phone);
  return new;
end;
$$;

drop trigger if exists admin_invites_normalize on public.admin_invites;
create trigger admin_invites_normalize
  before insert or update on public.admin_invites
  for each row execute function public.admin_invites_normalize();

-- On signup: refuse anyone not on the allowlist, and copy their role across.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.admin_invites%rowtype;
begin
  -- Email sign-in matches the allowlist by email; text-message sign-in by phone.
  if coalesce(new.email, '') <> '' then
    select * into v_invite
    from public.admin_invites
    where email = public.normalize_email(new.email);
  end if;
  if v_invite.email is null and coalesce(new.phone, '') <> '' then
    select * into v_invite
    from public.admin_invites
    where phone = public.normalize_phone(new.phone);
  end if;

  if v_invite.email is null then
    raise exception 'not_allowed: % is not on the Sconyers admin allowlist', coalesce(new.email, new.phone)
      using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    v_invite.email,
    coalesce(v_invite.full_name, new.raw_user_meta_data ->> 'full_name'),
    v_invite.role
  )
  on conflict (id) do nothing;

  -- The crew a crew login belongs to (Dec 17). Read through jsonb so this still
  -- runs on a database where admin_invites has no crew_id column yet.
  if (to_jsonb(v_invite) ->> 'crew_id') is not null then
    update public.profiles set crew_id = (to_jsonb(v_invite) ->> 'crew_id')::uuid where id = new.id;
  end if;

  -- Someone who signs in by email first: put their phone on the account too,
  -- so a text-message sign-in later lands in the same account.
  if coalesce(new.phone, '') = '' and v_invite.phone is not null
     and not exists (select 1 from auth.users where phone = v_invite.phone) then
    update auth.users set phone = v_invite.phone, phone_confirmed_at = now() where id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Called by the login page BEFORE asking Supabase for a magic link, so we never
-- email a link to someone who is not on the list. The UI shows the same
-- "check your email" screen either way, so this does not leak membership.
create or replace function public.is_allowed_email(p_email text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_invites
    where email = public.normalize_email(p_email)
  );
$$;

revoke all on function public.is_allowed_email(text) from public;
grant execute on function public.is_allowed_email(text) to anon, authenticated;

-- Same check for text-message sign-in (Dec 17), before a code is sent.
create or replace function public.is_allowed_phone(p_phone text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_invites
    where phone is not null and phone = public.normalize_phone(p_phone)
  );
$$;

revoke all on function public.is_allowed_phone(text) from public;
grant execute on function public.is_allowed_phone(text) to anon, authenticated;

-- When the office puts a phone on someone's login, put it on their existing
-- account too, so signing in by text opens the same account (same role, same
-- history) instead of starting a new one.
create or replace function public.admin_invites_sync_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.phone is not null
     and not exists (select 1 from auth.users where phone = new.phone and lower(email) is distinct from new.email) then
    update auth.users
    set phone = new.phone, phone_confirmed_at = coalesce(phone_confirmed_at, now())
    where lower(email) = new.email and phone is distinct from new.phone;
  end if;
  return new;
end;
$$;

drop trigger if exists admin_invites_sync_phone on public.admin_invites;
create trigger admin_invites_sync_phone
  after insert or update of phone on public.admin_invites
  for each row execute function public.admin_invites_sync_phone();

-- Role helpers. SECURITY DEFINER so RLS policies can call them without
-- recursing into the profiles policies.
create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_office()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_profile_role() = 'office', false)
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_profile_role() is not null
$$;

grant execute on function public.current_profile_role() to authenticated;
grant execute on function public.is_office() to authenticated;
grant execute on function public.is_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Jobs
-- ---------------------------------------------------------------------------
create table if not exists public.jobs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  client_name text,                       -- the GC or owner Sconyers is pouring for
  address     text,
  city        text,
  county      text,
  status      text not null default 'active'
                check (status in ('bidding', 'upcoming', 'active', 'complete', 'on_hold')),
  start_date  date,
  end_date    date,
  notes       text,
  -- How the job is billed (Chip, Sep 15 2026). See section 3d for the two models.
  job_type        text not null default 'day_rate'
                    check (job_type in ('day_rate', 'eighty_twenty')),
  day_rate_cents  integer,            -- day rate: labor-only rate per crew-day
  days_bid        integer,            -- day rate: crew-days the job was bid at
  contract_cents  bigint,             -- 80/20: the contract Sconyers won
  crew_share_pct  numeric not null default 80,  -- 80/20: the crew's share
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists jobs_status_idx on public.jobs (status);

-- Scope of work, one scope per line (Dave, Dec 17: "on the job creation page,
-- we need to add in a scope field. Something chip can add scopes").
alter table public.jobs add column if not exists scope text;
create index if not exists jobs_name_idx on public.jobs (lower(name));

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists jobs_touch_updated_at on public.jobs;
create trigger jobs_touch_updated_at
  before update on public.jobs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Media (photos + video from the field)
-- ---------------------------------------------------------------------------
-- There is NO review queue. Anyone who can sign in can upload, and the upload
-- is the approval — the one person adding photos is the same person who would
-- have been approving them. (Dave, Sep 9 2026.) The `status` column below is
-- kept only so old rows still validate; nothing reads it any more.
create table if not exists public.media_items (
  id              uuid primary key default gen_random_uuid(),
  -- Job is required, but it is captured as free text with suggestions, so a
  -- brand-new job name is allowed and job_id stays null until the office links it.
  job_id          uuid references public.jobs (id) on delete set null,
  job_label       text not null,
  captured_on     date not null default current_date,
  media_type      text not null check (media_type in ('photo', 'video')),
  storage_path    text not null unique,
  mime_type       text,
  size_bytes      bigint,
  original_name   text,
  -- Optional, sticky-from-last-upload fields.
  city            text,
  county          text,
  scope           text,
  gc_name         text,
  gc_name_public  boolean not null default false,
  destination     text not null default 'internal'
                    check (destination in ('gallery', 'google', 'both', 'internal')),
  caption         text,
  -- Google Business Profile hand-off. Picking 'google' or 'both' above puts the
  -- row in the queue (see the trigger below). Nothing here writes to Google —
  -- the listing is unverified until the video is recorded at 2290 Strawn Rd, so
  -- the office marks a row posted by hand once it has actually been pushed.
  google_status   text not null default 'not_queued'
                    check (google_status in ('not_queued', 'queued', 'posted', 'skipped')),
  google_posted_at timestamptz,
  google_error    text,
  -- LEGACY. Was the review queue; kept so pre-Sep-9 rows still validate.
  status          text not null default 'approved'
                    check (status in ('pending', 'approved', 'rejected')),
  review_note     text,
  reviewed_by     uuid references public.profiles (id) on delete set null,
  reviewed_at     timestamptz,
  uploaded_by     uuid not null references public.profiles (id) on delete cascade,
  created_at      timestamptz not null default now()
);

create index if not exists media_items_created_idx on public.media_items (created_at desc);
create index if not exists media_items_job_idx on public.media_items (job_id);
create index if not exists media_items_uploader_idx on public.media_items (uploaded_by);

-- ---------------------------------------------------------------------------
-- 3a. MIGRATION — for the live database, which already has the old shape.
-- ---------------------------------------------------------------------------
-- `create table if not exists` above does nothing on a database that already
-- has this table, so the change from "review queue" to "live on upload" has to
-- be spelled out. All of this is safe to run repeatedly.
alter table public.media_items
  add column if not exists google_status text not null default 'not_queued';
alter table public.media_items
  add column if not exists google_posted_at timestamptz;
alter table public.media_items
  add column if not exists google_error text;

-- The check constraint only when it is genuinely missing — `add constraint`
-- has no IF NOT EXISTS, so guard it.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.media_items'::regclass
      and conname = 'media_items_google_status_check'
  ) then
    alter table public.media_items
      add constraint media_items_google_status_check
      check (google_status in ('not_queued', 'queued', 'posted', 'skipped'));
  end if;
end
$$;

-- The status index went with the queue.
drop index if exists public.media_items_status_idx;

-- Uploads land live from here on.
alter table public.media_items alter column status set default 'approved';

-- One-time catch-up: everything that was sitting in the dead review queue is
-- cleared. Anything an office user actually rejected stays rejected.
update public.media_items set status = 'approved' where status = 'pending';

-- Backfill the Google queue from what the field already asked for.
update public.media_items
   set google_status = 'queued'
 where google_status = 'not_queued'
   and destination in ('google', 'both');

-- Destination decides the queue, in the database — so it is right however the
-- row got there, and however it gets edited afterwards.
--   insert : google/both queues the row.
--   update : destination moving INTO google/both re-queues a row that was
--            not_queued or skipped; moving OUT of google/both takes a row that
--            is still queued back to not_queued. A posted row is never touched —
--            it is on the listing, and the destination change is just a label.
create or replace function public.media_items_queue_for_google()
returns trigger
language plpgsql
as $$
declare
  was_google boolean := tg_op = 'UPDATE' and old.destination in ('google', 'both');
  now_google boolean := new.destination in ('google', 'both');
begin
  if tg_op = 'INSERT' then
    if now_google and new.google_status = 'not_queued' then
      new.google_status := 'queued';
    end if;
    return new;
  end if;

  if new.google_status = 'posted' then
    return new;
  end if;

  if now_google and not was_google and new.google_status in ('not_queued', 'skipped') then
    new.google_status := 'queued';
  elsif was_google and not now_google and new.google_status = 'queued' then
    new.google_status := 'not_queued';
  end if;
  return new;
end;
$$;

-- `drop` + `create` rather than `create or replace`: the trigger's event list
-- changed (insert-only → insert or update of destination), and CREATE OR
-- REPLACE TRIGGER cannot change events on an existing trigger.
drop trigger if exists media_items_queue_for_google on public.media_items;
create trigger media_items_queue_for_google
  before insert or update of destination on public.media_items
  for each row execute function public.media_items_queue_for_google();

-- Indexed here, not up with the other media indexes: on a database that already
-- exists, google_status does not exist until the alter above runs, so creating
-- this index any earlier fails with 42703 and takes the whole script with it.
create index if not exists media_items_google_idx
  on public.media_items (google_status, created_at desc);

-- ---------------------------------------------------------------------------
-- 3b. Documents — the shared "Docs" folder (added Sep 9 2026)
-- ---------------------------------------------------------------------------
-- A shared folder for the office and the crews: the Google-review QR codes,
-- forms, anything worth having on a phone. Everyone signed in reads and
-- uploads; only the office deletes. Files live in the private `docs` bucket —
-- the browser uploads straight to it with the user's own session and a server
-- action then records the row.
--
-- Deliberately self-contained: table, index, RLS, bucket and storage policies
-- are all here, in dependency order, so the block runs cleanly on the live
-- database on its own. Nothing below references the table before it exists.
create table if not exists public.documents (
  id                uuid primary key default gen_random_uuid(),
  title             text not null,
  storage_path      text not null unique,
  mime_type         text,
  size_bytes        bigint,
  original_name     text,
  uploaded_by       uuid references public.profiles (id) on delete cascade,
  -- Denormalised on purpose. Field users can only read their own profile row
  -- (profiles_read_self), so a join to profiles would blank everyone else's
  -- name for them. Same trick change_orders.raised_by_name uses.
  uploaded_by_name  text,
  created_at        timestamptz not null default now()
);

create index if not exists documents_created_idx
  on public.documents (created_at desc);

alter table public.documents enable row level security;

drop policy if exists documents_staff_read on public.documents;
create policy documents_staff_read on public.documents
  for select to authenticated using (public.is_staff());

drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents
  for insert to authenticated
  with check (public.is_staff() and uploaded_by = auth.uid());

drop policy if exists documents_office_delete on public.documents;
create policy documents_office_delete on public.documents
  for delete to authenticated using (public.is_office());

-- Private bucket. 1 GB per file — the same cap the upload form states, held
-- here too so the browser check is not the only thing enforcing it. The update
-- carries existing databases from the original 25 MB (Sep 2026: Chip's drawing
-- sets were too big). Needs the project Global file size limit >= 1 GB, which
-- in turn needs the org spend cap off.
insert into storage.buckets (id, name, public, file_size_limit)
values ('docs', 'docs', false, 1073741824)
on conflict (id) do nothing;
update storage.buckets set file_size_limit = 1073741824 where id = 'docs';

-- Mirrors the job-media policies: staff upload their own, staff read all,
-- office deletes.
drop policy if exists docs_insert on storage.objects;
create policy docs_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'docs' and public.is_staff() and owner = auth.uid());

drop policy if exists docs_read on storage.objects;
create policy docs_read on storage.objects
  for select to authenticated
  using (bucket_id = 'docs' and public.is_staff());

drop policy if exists docs_office_delete on storage.objects;
create policy docs_office_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'docs' and public.is_office());

-- ---------------------------------------------------------------------------
-- 4. Change orders — INTERNAL ONLY
-- ---------------------------------------------------------------------------
-- This is a field-to-office capture and notification tool. It is NOT the
-- official change order issued to the general contractor, and it carries no
-- signature, approval or audit-trail semantics. The office still issues the
-- real document. (Dave, Sep 9 2026.)
create table if not exists public.change_orders (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid references public.jobs (id) on delete set null,
  job_label     text not null,
  description   text not null,
  status        text not null default 'new'
                  check (status in ('new', 'acknowledged', 'handled')),
  office_note   text,
  raised_by     uuid not null references public.profiles (id) on delete cascade,
  raised_by_name text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists change_orders_status_idx on public.change_orders (status, created_at desc);

drop trigger if exists change_orders_touch_updated_at on public.change_orders;
create trigger change_orders_touch_updated_at
  before update on public.change_orders
  for each row execute function public.touch_updated_at();

create table if not exists public.change_order_media (
  id              uuid primary key default gen_random_uuid(),
  change_order_id uuid not null references public.change_orders (id) on delete cascade,
  storage_path    text not null unique,
  mime_type       text,
  size_bytes      bigint,
  original_name   text,
  created_at      timestamptz not null default now()
);

create index if not exists change_order_media_parent_idx
  on public.change_order_media (change_order_id);

-- ---------------------------------------------------------------------------
-- 5. Crews + schedule (published as a signed .ics feed)
-- ---------------------------------------------------------------------------
create table if not exists public.crews (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  -- The .ics feed URL is /api/crew-calendar/<feed_token>.ics — the token IS the
  -- authentication, so treat it like a password and rotate it by updating this
  -- column if a phone is lost.
  feed_token  uuid not null unique default gen_random_uuid(),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.crew_events (
  id          uuid primary key default gen_random_uuid(),
  crew_id     uuid not null references public.crews (id) on delete cascade,
  job_id      uuid references public.jobs (id) on delete set null,
  title       text not null,
  location    text,
  notes       text,
  starts_on   date not null,
  ends_on     date,
  start_time  time,
  end_time    time,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists crew_events_crew_idx on public.crew_events (crew_id, starts_on);

-- Rain days (Dave, Dec 17: "on a rainy day, they can't work. that rain day can
-- show"). One row per day. job_id null = every job that day; otherwise just
-- that job. The calendar paints the job's slot red on those days.
create table if not exists public.rain_days (
  id          uuid primary key default gen_random_uuid(),
  day         date not null,
  job_id      uuid references public.jobs (id) on delete cascade,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists rain_days_day_job_idx
  on public.rain_days (day, coalesce(job_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- More dates on a job (Dave, Dec 17: "the option to add more days like if they
-- took a break for a couple weeks. Then come back to the job. then the ability
-- to keep adding dates"). The job's own start / finish is its first stretch of
-- work; each row here is one more stretch. ends_on null = one day.
create table if not exists public.job_date_ranges (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.jobs (id) on delete cascade,
  starts_on   date not null,
  ends_on     date,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists job_date_ranges_job_idx on public.job_date_ranges (job_id, starts_on);

drop trigger if exists crew_events_touch_updated_at on public.crew_events;
create trigger crew_events_touch_updated_at
  before update on public.crew_events
  for each row execute function public.touch_updated_at();

-- The .ics endpoint is hit by Google/Apple/Outlook with no session, so it reads
-- through this SECURITY DEFINER function and the token alone. Nothing else is
-- exposed to anon.
create or replace function public.crew_calendar_feed(p_token uuid)
returns table (
  crew_name   text,
  event_id    uuid,
  title       text,
  location    text,
  notes       text,
  starts_on   date,
  ends_on     date,
  start_time  time,
  end_time    time,
  updated_at  timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select c.name, e.id, e.title, e.location, e.notes,
         e.starts_on, e.ends_on, e.start_time, e.end_time, e.updated_at
  from public.crews c
  join public.crew_events e on e.crew_id = c.id
  where c.feed_token = p_token
    and c.active
    and e.starts_on >= (current_date - interval '90 days')
  order by e.starts_on, e.start_time nulls first;
$$;

revoke all on function public.crew_calendar_feed(uuid) from public;
grant execute on function public.crew_calendar_feed(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3c. MIGRATION — jobs.crew_id (added Sep 9 2026)
-- ---------------------------------------------------------------------------
-- Chip assigns the crew on the job screen, not one schedule entry at a time on
-- the Crews page. A job at bid stage has no crew, so this is nullable.
--
-- This lives here, after section 5, and not next to 3a/3b: the column
-- references public.crews, which does not exist until section 5 has run on a
-- fresh install. The index comes after the alter for the same reason it does
-- in 3a — on a live database the column is not there until the alter runs.
alter table public.jobs
  add column if not exists crew_id uuid references public.crews (id) on delete set null;

create index if not exists jobs_crew_idx on public.jobs (crew_id);

-- ---------------------------------------------------------------------------
-- 3d. MIGRATION — job types + Schedule of Values (added Sep 15 2026)
-- ---------------------------------------------------------------------------
-- Chip's two billing models, in his words (Sep 15 2026):
--   day_rate      — a set day rate, labor only; Sconyers buys no materials.
--                   Bid as "how many days I know it'll take a crew".
--   eighty_twenty — Sconyers bids and wins the contract, then offers 80% of
--                   it to one of its crews, who buy the forms and bring the
--                   equipment. Sconyers keeps 20% for oversight and billing.
--                   Progress is tracked and billed by a Schedule of Values.
--
-- `sov_lines` is one row per SOV line, laid out like the standard AIA G703
-- sheet: item, description, scheduled value, work completed previously, this
-- period, materials stored, retainage. "Total completed", "% complete" and
-- "balance to finish" are derived in code, never stored. Chip's own sheet
-- has not reached us yet, so the columns are deliberately plain and easy to
-- add to.
--
-- Same shape as 3a: the columns are in CREATE TABLE above for a fresh
-- install, and added here for the live database. The check constraint is
-- guarded by name — Postgres names an inline column check
-- `jobs_job_type_check`, so a fresh install skips it cleanly.
alter table public.jobs add column if not exists job_type text not null default 'day_rate';
alter table public.jobs add column if not exists day_rate_cents integer;
alter table public.jobs add column if not exists days_bid integer;
alter table public.jobs add column if not exists contract_cents bigint;
alter table public.jobs add column if not exists crew_share_pct numeric not null default 80;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.jobs'::regclass and conname = 'jobs_job_type_check'
  ) then
    alter table public.jobs
      add constraint jobs_job_type_check check (job_type in ('day_rate', 'eighty_twenty'));
  end if;
end $$;

create table if not exists public.sov_lines (
  id                        uuid primary key default gen_random_uuid(),
  job_id                    uuid not null references public.jobs (id) on delete cascade,
  sort                      integer not null default 0,
  item_no                   text,
  description               text not null default '',
  scheduled_value_cents     bigint not null default 0,
  previous_completed_cents  bigint not null default 0,
  this_period_cents         bigint not null default 0,
  stored_cents              bigint not null default 0,
  retainage_pct             numeric not null default 0,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

create index if not exists sov_lines_job_idx on public.sov_lines (job_id, sort);

drop trigger if exists sov_lines_touch_updated_at on public.sov_lines;
create trigger sov_lines_touch_updated_at
  before update on public.sov_lines
  for each row execute function public.touch_updated_at();

alter table public.sov_lines enable row level security;

-- Same rule as jobs: every active staff member reads, only the office writes.
drop policy if exists sov_lines_staff_read on public.sov_lines;
create policy sov_lines_staff_read on public.sov_lines
  for select to authenticated using (public.is_staff());

drop policy if exists sov_lines_office_write on public.sov_lines;
create policy sov_lines_office_write on public.sov_lines
  for all to authenticated using (public.is_office()) with check (public.is_office());

-- ---------------------------------------------------------------------------
-- 6. Row level security
-- ---------------------------------------------------------------------------
alter table public.admin_invites     enable row level security;
alter table public.profiles          enable row level security;
alter table public.jobs              enable row level security;
alter table public.media_items       enable row level security;
alter table public.change_orders     enable row level security;
alter table public.change_order_media enable row level security;
alter table public.crews             enable row level security;
alter table public.crew_events       enable row level security;
alter table public.rain_days         enable row level security;
alter table public.job_date_ranges   enable row level security;

-- admin_invites: office only. (Everyone else goes through is_allowed_email().)
drop policy if exists admin_invites_office_all on public.admin_invites;
create policy admin_invites_office_all on public.admin_invites
  for all to authenticated using (public.is_office()) with check (public.is_office());

-- profiles: read your own; office reads everyone. Nobody self-promotes.
drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_office());

drop policy if exists profiles_office_write on public.profiles;
create policy profiles_office_write on public.profiles
  for update to authenticated using (public.is_office()) with check (public.is_office());

-- jobs: every active staff member reads; only the office writes.
drop policy if exists jobs_staff_read on public.jobs;
create policy jobs_staff_read on public.jobs
  for select to authenticated using (public.is_staff());

drop policy if exists jobs_office_write on public.jobs;
create policy jobs_office_write on public.jobs
  for all to authenticated using (public.is_office()) with check (public.is_office());

-- media: one shared crew of trusted people — everyone signed in sees every
-- photo, and anyone can fix the labels on any photo (job, date, caption,
-- destination): "anyone is fine" (Dave, Sep 9 2026). Deleting is still
-- office-only, here and on storage.objects below. The Google queue actions in
-- the app stay office-only in the UI (app/admin/google/actions.ts) even
-- though this row policy would allow the update.
drop policy if exists media_read on public.media_items;
create policy media_read on public.media_items
  for select to authenticated
  using (public.is_staff());

drop policy if exists media_insert on public.media_items;
create policy media_insert on public.media_items
  for insert to authenticated
  with check (public.is_staff() and uploaded_by = auth.uid());

-- MIGRATION: `media_office_update` was the old office-only policy; the live
-- database has it, so drop it by name before creating its replacement.
drop policy if exists media_office_update on public.media_items;
drop policy if exists media_staff_update on public.media_items;
create policy media_staff_update on public.media_items
  for update to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists media_office_delete on public.media_items;
create policy media_office_delete on public.media_items
  for delete to authenticated using (public.is_office());

-- change orders: anyone raises one, the office works them.
drop policy if exists change_orders_read on public.change_orders;
create policy change_orders_read on public.change_orders
  for select to authenticated
  using (public.is_office() or raised_by = auth.uid());

drop policy if exists change_orders_insert on public.change_orders;
create policy change_orders_insert on public.change_orders
  for insert to authenticated
  with check (public.is_staff() and raised_by = auth.uid());

drop policy if exists change_orders_office_update on public.change_orders;
create policy change_orders_office_update on public.change_orders
  for update to authenticated using (public.is_office()) with check (public.is_office());

drop policy if exists change_order_media_read on public.change_order_media;
create policy change_order_media_read on public.change_order_media
  for select to authenticated
  using (
    exists (
      select 1 from public.change_orders co
      where co.id = change_order_id
        and (public.is_office() or co.raised_by = auth.uid())
    )
  );

drop policy if exists change_order_media_insert on public.change_order_media;
create policy change_order_media_insert on public.change_order_media
  for insert to authenticated
  with check (
    exists (
      select 1 from public.change_orders co
      where co.id = change_order_id and co.raised_by = auth.uid()
    )
  );

-- crews + schedule: staff read, office writes.
drop policy if exists crews_staff_read on public.crews;
create policy crews_staff_read on public.crews
  for select to authenticated using (public.is_staff());

drop policy if exists crews_office_write on public.crews;
create policy crews_office_write on public.crews
  for all to authenticated using (public.is_office()) with check (public.is_office());

drop policy if exists crew_events_staff_read on public.crew_events;
create policy crew_events_staff_read on public.crew_events
  for select to authenticated using (public.is_staff());

drop policy if exists crew_events_office_write on public.crew_events;
create policy crew_events_office_write on public.crew_events
  for all to authenticated using (public.is_office()) with check (public.is_office());

drop policy if exists rain_days_staff_read on public.rain_days;
create policy rain_days_staff_read on public.rain_days
  for select to authenticated using (public.is_staff());

drop policy if exists rain_days_office_write on public.rain_days;
create policy rain_days_office_write on public.rain_days
  for all to authenticated using (public.is_office()) with check (public.is_office());

drop policy if exists job_date_ranges_staff_read on public.job_date_ranges;
create policy job_date_ranges_staff_read on public.job_date_ranges
  for select to authenticated using (public.is_staff());

drop policy if exists job_date_ranges_office_write on public.job_date_ranges;
create policy job_date_ranges_office_write on public.job_date_ranges
  for all to authenticated using (public.is_office()) with check (public.is_office());

-- Crew logins belong to a crew (Dave, Dec 17: "the crews that log in, don't
-- need to see what the other crews are doing. if they sign in as a crew just
-- see their stuff"). The office picks the crew on the Crews page; a crew login
-- with no crew sees no jobs.
alter table public.admin_invites add column if not exists crew_id uuid references public.crews (id) on delete set null;
alter table public.profiles add column if not exists crew_id uuid references public.crews (id) on delete set null;

-- Drawings can belong to a job (Dec 17), so a crew sees its own jobs'
-- drawings and a finished job's drawings can be cleared out. No job = a shared
-- file everyone sees (QR codes, forms).
alter table public.documents add column if not exists job_id uuid references public.jobs (id) on delete set null;
create index if not exists documents_job_idx on public.documents (job_id);

-- ---------------------------------------------------------------------------
-- 7. Storage
-- ---------------------------------------------------------------------------
-- Private bucket. The browser uploads straight to it with the user's own
-- session, which keeps large jobsite video off the Vercel function (4.5 MB body
-- limit) entirely. Viewing goes through short-lived signed URLs.
insert into storage.buckets (id, name, public)
values ('job-media', 'job-media', false)
on conflict (id) do nothing;

drop policy if exists job_media_insert on storage.objects;
create policy job_media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'job-media' and public.is_staff() and owner = auth.uid());

-- Matches media_read: any signed-in staff member can view any jobsite file.
-- Without this the media library would list rows whose previews 403.
drop policy if exists job_media_read on storage.objects;
create policy job_media_read on storage.objects
  for select to authenticated
  using (bucket_id = 'job-media' and public.is_staff());

drop policy if exists job_media_office_delete on storage.objects;
create policy job_media_office_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'job-media' and public.is_office());

-- ---------------------------------------------------------------------------
-- 8. Seed
-- ---------------------------------------------------------------------------
-- Everyone who should be able to sign in needs a row here first. These four
-- are the real addresses, confirmed by Dave on Sep 9 2026 — add anyone else
-- here or from the admin. Re-running is safe.
insert into public.admin_invites (email, role, full_name) values
  ('chip.sconyers@sconyersconcrete.com', 'office', 'Chip Sconyers'),
  ('heather.gray@sconyersconcrete.com',  'office', 'Heather Gray'),
  ('brice.wiley@sconyersconcrete.com',   'office', 'Brice Wiley'),
  ('dave@creativecowboys.co',            'office', 'Dave Collum')
on conflict (email) do update
  set role = excluded.role,
      full_name = coalesce(excluded.full_name, public.admin_invites.full_name);

-- One crew to start. Add the rest from the admin, or here.
insert into public.crews (name)
select 'Crew 1'
where not exists (select 1 from public.crews);
