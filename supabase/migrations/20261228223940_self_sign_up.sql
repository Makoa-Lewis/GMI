-- GMI portal, step 2: students create their own accounts.
--
-- Signing up only proves that someone owns an email address. It gives them no access:
-- a login with no students row can see nothing. The student-signup function adds that row,
-- and every rule from step 1 still applies. Nothing here can ever add to the staff table.

alter table public.students
  add column made_by text not null default 'admin' check (made_by in ('admin', 'self'));

-- A student who signs up is their own actor.
create or replace function public.server_add_student(
  p_actor uuid, p_id uuid, p_first_name text, p_email text, p_age_group text, p_instrument text,
  p_guardian_name text, p_guardian_email text, p_token_hash text) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.staff where user_id = p_id) then
    raise exception 'staff_account';
  end if;
  insert into public.students (id, first_name, email, age_group, instrument, status, made_by)
  values (p_id, p_first_name, p_email, p_age_group, p_instrument,
          case p_age_group when '18+' then 'active' else 'waiting' end,
          case when p_actor = p_id then 'self' else 'admin' end);
  if p_age_group = '13-17' then
    insert into public.permissions (student_id, guardian_name, guardian_email)
    values (p_id, p_guardian_name, p_guardian_email);
    insert into public.permission_links (student_id, token_hash) values (p_id, p_token_hash);
  end if;
  insert into public.audit_log (actor, action, student_id)
  values (p_actor::text, case when p_actor = p_id then 'signed_up' else 'invited' end, p_id);
end $$;

-- Adds parent_emailed, so a waiting student is told the truth about the parent's email.
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.staff where user_id = (select auth.uid())) then
      (select jsonb_build_object('kind', 'staff', 'name', display_name, 'verified', public.is_admin())
         from public.staff where user_id = (select auth.uid()))
    when exists (select 1 from public.students where id = (select auth.uid())) then
      (select jsonb_build_object('kind', 'student', 'name', s.first_name, 'status', s.status,
                                 'instrument', s.instrument, 'parent_emailed', p.sent_at is not null,
                                 'recordings_ok', s.age_group = '18+' or coalesce(p.recordings_ok, false))
         from public.students s left join public.permissions p on p.student_id = s.id
        where s.id = (select auth.uid()))
    else jsonb_build_object('kind', 'none')
  end;
$$;
