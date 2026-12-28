-- GMI portal, step 1: logins, student invites and parent permission.
--
-- Rules this file enforces inside the database, whatever a web page does:
--   * Nobody can read or change anything without logging in.
--   * An admin must have used their authenticator app in this login (aal2).
--   * A student can only learn about their own account, through my_account().
--   * A student aged 13 to 17 cannot be active without a parent's permission.
--   * Nobody under 13 can be added.

create table public.staff (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  role         text not null default 'admin' check (role in ('admin')),
  created_at   timestamptz not null default now()
);

create table public.students (
  id            uuid primary key references auth.users (id) on delete cascade,
  first_name    text not null check (char_length(first_name) between 1 and 60),
  email         text not null,
  age_group     text not null check (age_group in ('13-17', '18+')),
  instrument    text not null default '' check (char_length(instrument) <= 60),
  -- waiting: needs a parent's permission. active: can use the portal.
  -- paused: an admin turned the account off.
  status        text not null default 'waiting' check (status in ('waiting', 'active', 'paused')),
  created_at    timestamptz not null default now()
);

-- The parent's current answer. Only for students aged 13 to 17.
create table public.permissions (
  student_id     uuid primary key references public.students (id) on delete cascade,
  guardian_name  text not null check (char_length(guardian_name) between 1 and 120),
  guardian_email text not null,
  portal_ok      boolean,           -- null until the parent answers
  recordings_ok  boolean not null default false,
  signed_name    text check (char_length(signed_name) <= 120),
  notice_version text,              -- which wording the parent agreed to
  decided_at     timestamptz,
  sent_at        timestamptz
);

-- Fingerprints (SHA-256) of the private links sent to parents. The links
-- themselves are never stored. No browser can read this table, admins included.
create table public.permission_links (
  student_id uuid primary key references public.permissions (student_id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

-- A running record of who did what. It has no foreign keys, so it survives
-- deletions, and it holds ids only: no names, emails or messages.
create table public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text not null,         -- a staff user id, 'parent' or 'system'
  action     text not null,
  student_id uuid
);

---------------------------------------------------------------- who is asking

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
     and exists (select 1 from public.staff s where s.user_id = (select auth.uid()));
$$;

-- For later steps: chats, practice logs and recordings check this first.
create function public.is_active_student() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s
                 where s.id = (select auth.uid()) and s.status = 'active');
$$;

-- Everything a signed-in person's own browser needs to know about them.
create function public.my_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.staff where user_id = (select auth.uid())) then
      (select jsonb_build_object('kind', 'staff', 'name', display_name, 'verified', public.is_admin())
         from public.staff where user_id = (select auth.uid()))
    when exists (select 1 from public.students where id = (select auth.uid())) then
      (select jsonb_build_object('kind', 'student', 'name', s.first_name, 'status', s.status,
                                 'instrument', s.instrument,
                                 'recordings_ok', s.age_group = '18+' or coalesce(p.recordings_ok, false))
         from public.students s left join public.permissions p on p.student_id = s.id
        where s.id = (select auth.uid()))
    else jsonb_build_object('kind', 'none')
  end;
$$;

--------------------------------------------------------- rules that can't be skipped

create function public.guard_student() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'active' and new.age_group = '13-17' and not exists (
       select 1 from public.permissions p where p.student_id = new.id and p.portal_ok is true) then
    raise exception 'permission_needed' using hint = 'A parent or guardian must say yes first.';
  end if;
  return new;
end $$;
create trigger guard_student before insert or update on public.students
  for each row execute function public.guard_student();

-- A yes opens a waiting account. Anything else closes an active one at once.
create function public.apply_permission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.students set status = 'waiting' where id = old.student_id and status = 'active';
    return old;
  end if;
  if new.portal_ok is true then
    update public.students set status = 'active' where id = new.student_id and status = 'waiting';
  else
    update public.students set status = 'waiting' where id = new.student_id and status = 'active';
  end if;
  return new;
end $$;
create trigger apply_permission after insert or update or delete on public.permissions
  for each row execute function public.apply_permission();

create function public.log_student_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  insert into public.audit_log (actor, action, student_id)
  values (coalesce((select auth.uid())::text, 'system'),
          case tg_op when 'INSERT' then 'student_added' when 'DELETE' then 'student_deleted'
                     else 'status_' || new.status end,
          case tg_op when 'DELETE' then old.id else new.id end);
  return coalesce(new, old);
end $$;
create trigger log_student_change after insert or update or delete on public.students
  for each row execute function public.log_student_change();

------------------------------------------------ used only by the server functions

create function public.server_add_student(
  p_actor uuid, p_id uuid, p_first_name text, p_email text, p_age_group text, p_instrument text,
  p_guardian_name text, p_guardian_email text, p_token_hash text) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.students (id, first_name, email, age_group, instrument, status)
  values (p_id, p_first_name, p_email, p_age_group, p_instrument,
          case p_age_group when '18+' then 'active' else 'waiting' end);
  if p_age_group = '13-17' then
    insert into public.permissions (student_id, guardian_name, guardian_email)
    values (p_id, p_guardian_name, p_guardian_email);
    insert into public.permission_links (student_id, token_hash) values (p_id, p_token_hash);
  end if;
  insert into public.audit_log (actor, action, student_id) values (p_actor::text, 'invited', p_id);
end $$;

-- Records a parent's answer. Returns the student's row so they can be emailed.
create function public.server_decide_permission(
  p_token_hash text, p_portal_ok boolean, p_recordings_ok boolean,
  p_signed_name text, p_notice_version text) returns jsonb
language plpgsql set search_path = '' as $$
declare v_id uuid; v_was text; v_out jsonb;
begin
  select student_id into v_id from public.permission_links where token_hash = p_token_hash;
  if v_id is null then return null; end if;
  select status into v_was from public.students where id = v_id for update;
  update public.permissions
     set portal_ok = p_portal_ok, recordings_ok = p_portal_ok and p_recordings_ok,
         signed_name = p_signed_name, notice_version = p_notice_version, decided_at = now()
   where student_id = v_id;
  insert into public.audit_log (actor, action, student_id)
  values ('parent', case when not p_portal_ok then 'permission_no'
                         when p_recordings_ok then 'permission_yes_with_recordings'
                         else 'permission_yes_no_recordings' end, v_id);
  select jsonb_build_object('first_name', first_name, 'email', email,
                            'opened', v_was <> 'active' and status = 'active')
    into v_out from public.students where id = v_id;
  return v_out;
end $$;

----------------------------------------------------------------- who can see what

alter table public.staff            enable row level security;
alter table public.students         enable row level security;
alter table public.permissions      enable row level security;
alter table public.permission_links enable row level security;
alter table public.audit_log        enable row level security;

revoke all on public.staff, public.students, public.permissions,
              public.permission_links, public.audit_log from public, anon, authenticated;
grant select on public.students, public.permissions, public.audit_log to authenticated;
grant update (first_name, instrument, status) on public.students to authenticated;
grant all on public.staff, public.students, public.permissions,
             public.permission_links, public.audit_log to service_role;

create policy "admins read students"    on public.students    for select to authenticated using ((select public.is_admin()));
create policy "admins update students"  on public.students    for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins read permissions" on public.permissions for select to authenticated using ((select public.is_admin()));
create policy "admins read the record"  on public.audit_log   for select to authenticated using ((select public.is_admin()));

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_admin(), public.is_active_student(), public.my_account() to authenticated, service_role;
grant execute on function
  public.server_add_student(uuid, uuid, text, text, text, text, text, text, text),
  public.server_decide_permission(text, boolean, boolean, text, text) to service_role;
