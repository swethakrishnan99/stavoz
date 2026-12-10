-- Stavoz cloud database (named StockNest, then Stakko, before the renames). Run once in Supabase → SQL Editor (safe to run again).
--
-- Every row belongs to a business. Row-level security lets people read and write only the
-- businesses they are members of. People who have turned on two-step login must have used it
-- in this session (assurance level aal2) before they can touch any data.

-- ── Tables ─────────────────────────────────────────────────────────────────────────────────

do $$ begin
  create type public.member_role as enum ('Owner', 'Manager', 'Staff');
exception when duplicate_object then null;
end $$;

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  name text not null default '' check (char_length(name) <= 120),
  email text not null default '' check (char_length(email) <= 320),
  joined_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index if not exists members_user on public.members (user_id);

-- A business opened from the Shopify admin is made by the server for the store, without a Stavoz
-- account, so it has no creator; it remembers its store so installing again finds it
alter table public.businesses alter column created_by drop not null;
alter table public.businesses add column if not exists shopify_shop text unique;

-- People the owner has added by email. They join when they sign in with that email.
create table if not exists public.invites (
  business_id uuid not null references public.businesses (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 320),
  role public.member_role not null check (role <> 'Owner'),
  name text not null default '' check (char_length(name) <= 120),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (business_id, email)
);

-- Everything else the app keeps (products, movements, orders, …) as one row per item.
-- Deleting sets `deleted`, so other devices learn about it when they sync.
create table if not exists public.records (
  business_id uuid not null references public.businesses (id) on delete cascade,
  collection text not null,
  id text not null check (char_length(id) between 1 and 200),
  data jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid references auth.users (id) on delete set null,
  primary key (business_id, collection, id),
  check (data is null or pg_column_size(data) <= 200000)
);
create index if not exists records_changes on public.records (business_id, updated_at);

-- Which kinds of record there are. Dropped and added again so running this file again
-- on an existing database picks up new kinds (customer orders are "sales").
alter table public.records drop constraint if exists records_collection_check;
alter table public.records add constraint records_collection_check
  check (collection in ('products', 'movements', 'orders', 'locations', 'suppliers', 'batches', 'sales', 'settings'));

-- The server decides when a record changed and who changed it, never the device
create or replace function public.stamp_record() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists stamp_record on public.records;
create trigger stamp_record before insert or update on public.records
  for each row execute function public.stamp_record();

-- Quantities on hand are kept by the server: each stock movement is applied to its product when it
-- arrives, so two devices recording stock offline both count. Devices can't overwrite a quantity
-- directly; a product's qty only changes through movements (or when the product is first added).
create or replace function public.apply_movement() returns trigger
language plpgsql set search_path = '' as $$
declare
  pid text := new.data ->> 'productId';
  kind text := new.data ->> 'kind';
  q numeric := coalesce((new.data ->> 'qty')::numeric, 0);
  cur numeric;
  nxt numeric;
begin
  if new.collection <> 'movements' or pid is null then return new; end if;
  select coalesce((data ->> 'qty')::numeric, 0) into cur from public.records
    where business_id = new.business_id and collection = 'products' and id = pid and not deleted;
  if not found then return new; end if;

  if tg_op = 'INSERT' and not new.deleted then
    nxt := case kind when 'in' then cur + q when 'out' then greatest(0, cur - q) when 'count' then q else cur end;
    -- remember what this movement actually did, so undoing it is exact
    new.data := new.data || jsonb_build_object('applied', nxt - cur, 'serverBefore', cur);
  elsif tg_op = 'UPDATE' and new.deleted and not old.deleted then
    nxt := case
      when kind = 'count' then coalesce((old.data ->> 'serverBefore')::numeric, cur)
      else greatest(0, cur - coalesce((old.data ->> 'applied')::numeric, 0))
    end;
  else
    return new;
  end if;

  perform set_config('stocknest.applying_movement', 'on', true);
  update public.records set data = jsonb_set(data, '{qty}', to_jsonb(nxt))
    where business_id = new.business_id and collection = 'products' and id = pid;
  perform set_config('stocknest.applying_movement', 'off', true);
  return new;
end $$;

drop trigger if exists apply_movement on public.records;
create trigger apply_movement before insert or update on public.records
  for each row execute function public.apply_movement();

-- A device updating a product (renaming it, changing its reorder point…) keeps the server's quantity
create or replace function public.keep_server_qty() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.collection = 'products' and old.data ? 'qty' and new.data is not null
     and coalesce(current_setting('stocknest.applying_movement', true), 'off') <> 'on' then
    new.data := jsonb_set(new.data, '{qty}', old.data -> 'qty');
  end if;
  return new;
end $$;

drop trigger if exists keep_server_qty on public.records;
create trigger keep_server_qty before update on public.records
  for each row execute function public.keep_server_qty();

-- ── Helpers ────────────────────────────────────────────────────────────────────────────────

-- The signed-in person's role in a business, or null if they aren't a member
create or replace function public.my_role(b uuid) returns public.member_role
language sql stable security definer set search_path = '' as $$
  select role from public.members where business_id = b and user_id = (select auth.uid())
$$;

-- True when the session has passed two-step login, or the person hasn't turned it on
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = (select auth.uid()) and status = 'verified')
$$;

-- ── Actions the app calls ──────────────────────────────────────────────────────────────────

-- Creates a business with the caller as its owner
create or replace function public.create_business(p_name text, p_member_name text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not public.mfa_ok() then raise exception 'Enter your two-step code first'; end if;
  insert into public.businesses (name, created_by) values (left(trim(p_name), 120), auth.uid()) returning id into b;
  insert into public.members (business_id, user_id, role, name, email)
  values (b, auth.uid(), 'Owner', left(trim(p_member_name), 120), coalesce(auth.jwt() ->> 'email', ''));
  return b;
end $$;

-- Joins every business that has invited the caller's (confirmed) email
create or replace function public.accept_invites() returns setof uuid
language plpgsql security definer set search_path = '' as $$
declare
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or my_email = '' then return; end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then return; end if;
  return query
    with joined as (
      insert into public.members (business_id, user_id, role, name, email)
      select i.business_id, auth.uid(), i.role, i.name, my_email from public.invites i where i.email = my_email
      on conflict (business_id, user_id) do nothing
      returning business_id
    ), cleared as (
      delete from public.invites i where i.email = my_email returning i.business_id
    )
    select business_id from joined;
end $$;

revoke all on function public.create_business(text, text) from public, anon;
revoke all on function public.accept_invites() from public, anon;
grant execute on function public.create_business(text, text) to authenticated;
grant execute on function public.accept_invites() to authenticated;
revoke all on function public.my_role(uuid) from public, anon;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.my_role(uuid) to authenticated;
grant execute on function public.mfa_ok() to authenticated;

-- ── Row-level security ─────────────────────────────────────────────────────────────────────

alter table public.businesses enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.records enable row level security;

revoke all on public.businesses, public.members, public.invites, public.records from anon, public;
grant select on public.businesses to authenticated;
-- Only the name: which Shopify store a business belongs to is the server's to set
revoke update on public.businesses from authenticated;
grant update (name) on public.businesses to authenticated;
grant select, update, delete on public.members to authenticated;
grant select, insert, update, delete on public.invites to authenticated;
grant select, insert, update on public.records to authenticated;

-- Businesses: members see them, owners and managers rename them
drop policy if exists "members see their business" on public.businesses;
create policy "members see their business" on public.businesses for select to authenticated
  using (public.my_role(id) is not null);
drop policy if exists "owners and managers rename" on public.businesses;
create policy "owners and managers rename" on public.businesses for update to authenticated
  using (public.my_role(id) in ('Owner', 'Manager')) with check (public.my_role(id) in ('Owner', 'Manager'));

-- Members: everyone in a business sees the team; only the owner changes roles or removes people;
-- anyone but the owner can leave
drop policy if exists "team is visible to the team" on public.members;
create policy "team is visible to the team" on public.members for select to authenticated
  using (public.my_role(business_id) is not null);
drop policy if exists "owner changes roles" on public.members;
create policy "owner changes roles" on public.members for update to authenticated
  using (public.my_role(business_id) = 'Owner' and role <> 'Owner')
  with check (public.my_role(business_id) = 'Owner' and role <> 'Owner');
drop policy if exists "owner removes people, people leave" on public.members;
create policy "owner removes people, people leave" on public.members for delete to authenticated
  using (role <> 'Owner' and (public.my_role(business_id) = 'Owner' or user_id = (select auth.uid())));

-- Invites: the owner manages them
drop policy if exists "owner manages invites" on public.invites;
create policy "owner manages invites" on public.invites for all to authenticated
  using (public.my_role(business_id) = 'Owner')
  with check (public.my_role(business_id) = 'Owner');

-- Records: every member reads and writes their business's data (the app limits what each role
-- can change on screen); nobody can move a record to another business
drop policy if exists "members read records" on public.records;
create policy "members read records" on public.records for select to authenticated
  using (public.my_role(business_id) is not null);
drop policy if exists "members add records" on public.records;
create policy "members add records" on public.records for insert to authenticated
  with check (public.my_role(business_id) is not null);
drop policy if exists "members change records" on public.records;
create policy "members change records" on public.records for update to authenticated
  using (public.my_role(business_id) is not null)
  with check (public.my_role(business_id) is not null);

-- Two-step login: once someone has turned it on, every table needs a session that used it
drop policy if exists "two-step login when turned on" on public.businesses;
create policy "two-step login when turned on" on public.businesses as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
drop policy if exists "two-step login when turned on" on public.members;
create policy "two-step login when turned on" on public.members as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
drop policy if exists "two-step login when turned on" on public.invites;
create policy "two-step login when turned on" on public.invites as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
drop policy if exists "two-step login when turned on" on public.records;
create policy "two-step login when turned on" on public.records as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- ── Pro waiting list ───────────────────────────────────────────────────────────────────────
-- Visitors leave an email on the pricing page to hear when Pro is ready. Anyone can add an
-- email; nobody can read the list through the app. Read it in Supabase → Table Editor.

create table if not exists public.pro_waitlist (
  email text primary key check (email = lower(email) and char_length(email) between 6 and 320 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now()
);
alter table public.pro_waitlist enable row level security;
revoke all on public.pro_waitlist from anon, authenticated, public;
grant insert (email) on public.pro_waitlist to anon, authenticated;
drop policy if exists "anyone joins the Pro list" on public.pro_waitlist;
create policy "anyone joins the Pro list" on public.pro_waitlist for insert to anon, authenticated with check (true);

-- ── Square ─────────────────────────────────────────────────────────────────────────────────
-- A business's link to its Square account. Holds Square tokens, so only the server (the Cloudflare
-- Worker, with the secret key) can read or change it; the app asks the server instead.

create table if not exists public.square_connections (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  merchant_id text not null unique,
  merchant_name text not null default '',
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  locations jsonb not null default '{}'::jsonb,  -- Square location id → time zone
  unmatched jsonb not null default '[]'::jsonb,  -- recent items sold in Square that matched no product
  last_sale_at timestamptz,
  connected_at timestamptz not null default now()
);
alter table public.square_connections enable row level security;
revoke all on public.square_connections from anon, authenticated, public;

-- A Shopify store linked to a business. Like Square, only the server (worker/shopify.ts) reads it.
create table if not exists public.shopify_connections (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  shop text not null unique,                     -- maple-bakery.myshopify.com
  shop_name text not null default '',
  time_zone text not null default 'America/Toronto',
  access_token text not null,                    -- lasts an hour, refreshed by the server
  refresh_token text not null,
  expires_at timestamptz not null,
  location_id text not null,                     -- the Shopify location whose stock Stavoz sets
  unmatched jsonb not null default '[]'::jsonb,  -- recent items ordered in Shopify that matched no product
  pushed jsonb not null default '{}'::jsonb,     -- Shopify inventory item → available last sent
  matched int not null default 0,                -- Shopify items matched to a product, at the last send
  last_order_at timestamptz,
  last_push_at timestamptz,
  connected_at timestamptz not null default now()
);
-- A code shown inside Shopify, to move a store installed from the App Store to an existing business
alter table public.shopify_connections add column if not exists link_code text;
alter table public.shopify_connections add column if not exists link_code_expires timestamptz;
alter table public.shopify_connections enable row level security;
revoke all on public.shopify_connections from anon, authenticated, public;

-- ── QuickBooks ─────────────────────────────────────────────────────────────────────────────

-- A QuickBooks Online company linked to a business. Only the server (worker/quickbooks.ts) reads it.
create table if not exists public.quickbooks_connections (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  realm_id text not null unique,                 -- QuickBooks's company id
  company_name text not null default '',
  country text not null default '',
  access_token text not null,                    -- lasts an hour, refreshed by the server
  refresh_token text not null,                   -- QuickBooks hands out a new one now and then: kept
  expires_at timestamptz not null,
  settings jsonb not null default '{}'::jsonb,   -- what to send, from when, and to which accounts
  ids jsonb not null default '{}'::jsonb,        -- Stavoz products → QuickBooks items, suppliers → vendors
  sent jsonb not null default '{}'::jsonb,       -- "bill:1046" / "sale:<id>" → QuickBooks id, so nothing goes twice
  sold jsonb not null default '{}'::jsonb,       -- sale → product → quantity QuickBooks has, so returns get refunded
  failed jsonb not null default '{}'::jsonb,     -- what QuickBooks turned down, and why
  last_sync_at timestamptz,
  last_error text,
  connected_at timestamptz not null default now()
);
alter table public.quickbooks_connections add column if not exists sold jsonb not null default '{}'::jsonb;  -- added after the first version
alter table public.quickbooks_connections enable row level security;
revoke all on public.quickbooks_connections from anon, authenticated, public;

-- ── Shipping labels (EasyPost) ──────────────────────────────────────────────────────────────

-- A business's own EasyPost account, for buying shipping labels. Only the server (worker/shipping.ts)
-- reads it: the API key never reaches the app. Labels are paid by that EasyPost account.
create table if not exists public.easypost_connections (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  api_key text not null,
  mode text not null default 'live' check (mode in ('test', 'live')),  -- test keys make free sample labels
  connected_at timestamptz not null default now()
);
alter table public.easypost_connections enable row level security;
revoke all on public.easypost_connections from anon, authenticated, public;

-- ── Error reports ──────────────────────────────────────────────────────────────────────────

-- Problems the app or server ran into, scrubbed of personal data by the server (worker/errors.ts).
-- Only the server writes and reads them; reports older than 30 days are deleted every hour.
create table if not exists public.app_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('app', 'server')),
  message text not null,
  stack text,
  path text,
  release text,
  agent text
);
create index if not exists app_errors_at on public.app_errors (at desc);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated, public;

-- ── Blog questions ─────────────────────────────────────────────────────────────────────────

-- "Have a question about this?" at the end of each blog post. Only the server writes it
-- (worker/questions.ts); read them here, answer by email. Deleted after a year.
create table if not exists public.blog_questions (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  post text not null,
  question text not null,
  name text,
  email text,
  answered boolean not null default false
);
create index if not exists blog_questions_at on public.blog_questions (at desc);
alter table public.blog_questions enable row level security;
revoke all on public.blog_questions from anon, authenticated, public;

-- ── Plans ──────────────────────────────────────────────────────────────────────────────────

-- Pro, for a business: paid through Shopify (inside the Shopify admin) or Stripe, or set by hand.
-- Only the server reads and writes it (worker/billing.ts); the app asks the server.
-- To give a business Pro by hand (for testing, or a friend):
--   insert into public.subscriptions (business_id, source, status) values ('<business id>', 'manual', 'active')
--   on conflict (business_id) do update set source = 'manual', status = 'active';
create table if not exists public.subscriptions (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  source text not null check (source in ('shopify', 'stripe', 'manual')),
  status text not null check (status in ('trialing', 'active', 'past_due', 'cancelled')),
  interval text check (interval in ('month', 'year')),
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  external_id text,                              -- Shopify's or Stripe's id for the subscription
  stripe_customer text,
  trial_used boolean not null default false,     -- one free trial per business
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated, public;

-- ── Ask Stavoz ──────────────────────────────────────────────────────────────────────────────

-- Questions asked each day (UTC), per business, per visitor (a scrambled IP address, never the address
-- itself) and for all of Stavoz ('all'). Only the server uses it (worker/assistant.ts); rows older than
-- a week are deleted as new ones come in.
create table if not exists public.assistant_usage (
  key text not null,
  day date not null default current_date,
  count int not null default 0,
  primary key (key, day)
);
alter table public.assistant_usage enable row level security;
revoke all on public.assistant_usage from anon, authenticated, public;

-- Takes one question from today's allowance: the new count, or null when the limit is reached
create or replace function public.assistant_take(p_key text, p_limit int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_limit < 1 then return null; end if;
  insert into public.assistant_usage (key, day, count) values (p_key, current_date, 1)
  on conflict (key, day) do update set count = assistant_usage.count + 1 where assistant_usage.count < p_limit
  returning count into n;
  if n = 1 and p_key = 'all' then delete from public.assistant_usage where day < current_date - 7; end if;
  return n;
end $$;
revoke all on function public.assistant_take(text, int) from public, anon, authenticated;
grant execute on function public.assistant_take(text, int) to service_role;

-- ── Shopify activity ───────────────────────────────────────────────────────────────────────

-- What Stavoz told Shopify about orders and stock, and what Shopify sent in (worker/shopify.ts), shown in
-- Settings → Connected apps → Shopify → Activity. Order numbers, steps, tracking and Shopify's answer only:
-- no customer names, addresses, emails or phone numbers. Kept 30 days; only the server reads and writes it.
create table if not exists public.shopify_log (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  at timestamptz not null default now(),
  direction text not null check (direction in ('out', 'in')),
  kind text not null,
  order_name text,
  what text not null,
  ok boolean not null,
  answer text
);
create index if not exists shopify_log_business_at on public.shopify_log (business_id, at desc);
alter table public.shopify_log enable row level security;
revoke all on public.shopify_log from anon, authenticated, public;

-- ── Emails sent for a business ─────────────────────────────────────────────────────────────

-- Purchase orders Stavoz emailed to suppliers (worker/email.ts): for the daily limit, and to answer
-- "did it go?". Only the server reads and writes it; kept 90 days.
create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null,            -- po
  ref text,                      -- the PO number
  to_address text not null
);
create index if not exists email_log_business_at on public.email_log (business_id, at desc);
alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated, public;
