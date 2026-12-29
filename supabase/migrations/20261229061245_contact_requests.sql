-- GMI portal, step 5: contact requests.
--
-- Everyone who writes to GMI, through a website form or by email, so an admin can sort them into the right place.
--   * Only admins can see or change these. The contact-form server function adds the ones from the website,
--     and contact-email adds the ones GMI's own Gmail inbox passes on.
--   * This is a short copy. Full applications, with things like financial need, stay in GMI's email.
--   * Being here gives nobody an account.

create table public.contact_requests (
  id         uuid primary key default gen_random_uuid(),
  source     text not null default 'added' check (source in ('contact', 'student', 'cohort', 'member', 'partner', 'email', 'added')),
  name       text not null check (char_length(name) between 1 and 120),
  email      text not null check (char_length(email) <= 254 and email = lower(email) and email ~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$'),
  message    text not null default '' check (char_length(message) <= 6000),
  details    jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and char_length(details::text) <= 1500),
  place      text not null default 'new' check (place in ('new', 'student', 'chapter', 'cohort', 'partner', 'other', 'done')),
  mail_id    text unique check (char_length(mail_id) <= 60), -- stops the same email being added twice
  created_at timestamptz not null default now()
);
create index contact_requests_recent on public.contact_requests (created_at desc);

alter table public.contact_requests enable row level security;
revoke all on public.contact_requests from public, anon, authenticated;
grant select, delete on public.contact_requests to authenticated;
grant insert (name, email, message) on public.contact_requests to authenticated;
grant update (place) on public.contact_requests to authenticated;
grant all on public.contact_requests to service_role;
create policy "admins only" on public.contact_requests for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- The one Gmail inbox that may pass emails on. Only a fingerprint of its key is kept.
create table public.inbox_link (
  only_one  boolean primary key default true check (only_one),
  key_hash  text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  last_seen timestamptz
);
alter table public.inbox_link enable row level security;
revoke all on public.inbox_link from public, anon, authenticated;
grant all on public.inbox_link to service_role;

-- Connecting again replaces the old key, which stops working.
create function public.connect_inbox(p_key_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  insert into public.inbox_link (key_hash) values (p_key_hash)
    on conflict (only_one) do update set key_hash = excluded.key_hash, last_seen = null;
  insert into public.audit_log (actor, action) values (auth.uid(), 'inbox_connected');
end $$;

create function public.inbox_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_admin() then
    (select jsonb_build_object('last_seen', last_seen) from public.inbox_link) end;
$$;

revoke execute on function public.connect_inbox(text), public.inbox_status() from public, anon, authenticated;
grant execute on function public.connect_inbox(text), public.inbox_status() to authenticated;
