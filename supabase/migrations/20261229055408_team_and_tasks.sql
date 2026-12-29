-- GMI portal, step 3: chapter accounts, roles and tasks.
--
-- There are three kinds of account, and nobody can make the first two for themselves:
--   Admin:   Big GMI. A row in staff.
--   Chapter: a local chapter's team. A row in team, added by an admin.
--   Student: someone who isn't part of a chapter. A row in students.
-- Nobody can be both a student and on a chapter's team. An admin can also hold a chapter role.
--
-- Rules this file enforces inside the database, whatever a web page does:
--   * A place on the team gives no access to students, parents or the staff table.
--   * Only a chapter's President can give tasks to its executive board (President and chairs).
--   * A chair can give tasks to their own committee, and to active members of the chapter.
--   * An active member can't see a chair's task until the President approves it.
--   * Committee members and active members see only their own tasks.
--   * Nobody sees another chapter's tasks here, and only admins can change the team.

create table public.chapters (
  id   uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80)
);

create table public.committees (
  id         uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters (id),
  name       text not null check (char_length(name) between 1 and 60),
  unique (chapter_id, name),
  unique (id, chapter_id)
);

create table public.team (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null unique references auth.users (id) on delete cascade,
  first_name   text not null check (char_length(first_name) between 1 and 60),
  email        text not null,
  chapter_id   uuid not null references public.chapters (id),
  role         text not null check (role in ('president', 'chair', 'committee', 'active')),
  committee_id uuid,
  -- Kept for a later step: only cleared people can become a student's contact.
  background   text not null default 'not_started' check (background in ('not_started', 'waiting', 'cleared')),
  created_at   timestamptz not null default now(),
  foreign key (committee_id, chapter_id) references public.committees (id, chapter_id),
  constraint committee_fits_role check ((role in ('chair', 'committee')) = (committee_id is not null))
);
create unique index one_president on public.team (chapter_id) where role = 'president';

create table public.tasks (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 100),
  notes      text not null default '' check (char_length(notes) <= 500),
  assignee   uuid not null references public.team (id) on delete cascade,
  created_by uuid references public.team (id) on delete set null,
  due        date not null,
  status     text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  approval   text not null default 'ok' check (approval in ('ok', 'waiting', 'no')),
  created_at timestamptz not null default now()
);
create index tasks_assignee on public.tasks (assignee);
create index tasks_created_by on public.tasks (created_by);

alter table public.audit_log add column person_id uuid;

---------------------------------------------------------------- who is asking

-- The caller's place on a chapter's team, or null. An admin must have used their authenticator app.
create function public.my_seat() returns uuid
language sql stable security definer set search_path = '' as $$
  select t.id from public.team t
   where t.user_id = (select auth.uid())
     and (public.is_admin() or not exists (select 1 from public.staff s where s.user_id = t.user_id));
$$;

-- The one place that says who can give a task to whom.
create function public.can_give(p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team f join public.team t on t.chapter_id = f.chapter_id
     where f.id = p_from and t.id = p_to
       and ((f.role = 'president' and t.role in ('president', 'chair'))
         or (f.role = 'chair' and t.role = 'committee' and t.committee_id = f.committee_id)
         or (f.role = 'chair' and t.role = 'active')));
$$;

-- True if the first person is President of the second person's chapter.
create function public.presides(p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team f join public.team t on t.chapter_id = f.chapter_id
                  where f.id = p_from and t.id = p_to and f.role = 'president');
$$;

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
    when public.my_seat() is not null then
      (select jsonb_build_object('kind', 'chapter', 'name', first_name) from public.team where id = public.my_seat())
    else jsonb_build_object('kind', 'none')
  end;
$$;

------------------------------------------------------------------- the task board

-- Everything the caller may see. It never includes an email address.
create function public.my_board() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me public.team; v_board boolean;
begin
  select * into v_me from public.team where id = public.my_seat();
  if v_me.id is null then return null; end if;
  v_board := v_me.role in ('president', 'chair');
  return jsonb_build_object(
    'me', v_me.id, 'role', v_me.role,
    'chapter', (select name from public.chapters where id = v_me.chapter_id),
    'people', (select jsonb_agg(jsonb_build_object(
          'id', t.id, 'name', t.first_name, 'role', t.role, 'committee', c.name,
          'can_give', public.can_give(v_me.id, t.id))
          order by array_position(array['president', 'chair', 'committee', 'active'], t.role), c.name, t.first_name, t.id)
        from public.team t left join public.committees c on c.id = t.committee_id
       where t.chapter_id = v_me.chapter_id and (v_board or t.id = v_me.id)),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
          'id', k.id, 'title', k.title, 'notes', k.notes, 'assignee', k.assignee,
          'from', k.created_by, 'from_name', b.first_name, 'due', k.due, 'status', k.status, 'approval', k.approval,
          'can_edit', v_me.role = 'president' or coalesce(k.created_by = v_me.id, false),
          'can_move', k.approval = 'ok' and (v_me.role = 'president' or k.assignee = v_me.id or coalesce(k.created_by = v_me.id, false)))
          order by k.due, k.created_at, k.id)
        from public.tasks k join public.team a on a.id = k.assignee left join public.team b on b.id = k.created_by
       where a.chapter_id = v_me.chapter_id
         and (v_board or k.assignee = v_me.id)
         and (k.approval = 'ok' or v_me.role = 'president' or k.created_by = v_me.id)), '[]'::jsonb));
end $$;

create function public.save_task(p_id uuid, p_title text, p_notes text, p_assignee uuid, p_due date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public.my_seat(); v_old public.tasks; v_president boolean; v_approval text;
begin
  if v_me is null then raise exception 'not_allowed'; end if;
  v_president := coalesce(public.presides(v_me, p_assignee), false);
  if p_id is null then
    if not public.can_give(v_me, p_assignee) then raise exception 'not_allowed'; end if;
  else
    select * into v_old from public.tasks where id = p_id for update;
    -- The President can change any task in the chapter, but can only move it to someone they can give tasks to.
    if v_old.id is null
       or not (public.presides(v_me, v_old.assignee) or (coalesce(v_old.created_by = v_me, false) and public.can_give(v_me, p_assignee)))
       or not (public.can_give(v_me, p_assignee) or (v_president and p_assignee = v_old.assignee)) then
      raise exception 'not_allowed';
    end if;
  end if;
  v_approval := case
    when v_president then coalesce(v_old.approval, 'ok')
    when (select role from public.team where id = p_assignee) = 'active' then 'waiting'
    else 'ok' end;
  if v_president and v_old.id is not null and p_assignee <> v_old.assignee then v_approval := 'ok'; end if;
  if p_id is null then
    insert into public.tasks (title, notes, assignee, created_by, due, approval)
    values (btrim(p_title), btrim(coalesce(p_notes, '')), p_assignee, v_me, p_due, v_approval);
  else
    update public.tasks
       set title = btrim(p_title), notes = btrim(coalesce(p_notes, '')), assignee = p_assignee, due = p_due, approval = v_approval,
           status = case when p_assignee <> v_old.assignee then 'todo' else status end
     where id = p_id;
  end if;
end $$;

create function public.move_task(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public.my_seat();
begin
  update public.tasks set status = p_status
   where id = p_id and approval = 'ok'
     and (assignee = v_me or created_by = v_me or public.presides(v_me, assignee));
  if not found then raise exception 'not_allowed'; end if;
end $$;

create function public.decide_task(p_id uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tasks set approval = case when p_yes then 'ok' else 'no' end
   where id = p_id and approval = 'waiting' and public.presides(public.my_seat(), assignee);
  if not found then raise exception 'not_allowed'; end if;
end $$;

create function public.delete_task(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public.my_seat();
begin
  delete from public.tasks where id = p_id and (created_by = v_me or public.presides(v_me, assignee));
  if not found then raise exception 'not_allowed'; end if;
end $$;

create function public.one_kind_of_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'team' then
    if exists (select 1 from public.students where id = new.user_id) then raise exception 'student_account'; end if;
  elsif exists (select 1 from public.team where user_id = new.id) then
    raise exception 'chapter_account';
  end if;
  return new;
end $$;
create trigger one_kind_of_account before insert on public.team
  for each row execute function public.one_kind_of_account();
create trigger one_kind_of_account before insert on public.students
  for each row execute function public.one_kind_of_account();

---------------------------------------------------------- the team, for admins only

create function public.log_team_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.role = old.role and new.background = old.background then return new; end if;
  insert into public.audit_log (actor, action, person_id)
  values (coalesce((select auth.uid())::text, 'system'),
          case tg_op when 'INSERT' then 'team_added' when 'DELETE' then 'team_removed'
                     else 'team_' || new.role || '_check_' || new.background end,
          case tg_op when 'DELETE' then old.id else new.id end);
  return coalesce(new, old);
end $$;
create trigger log_team_change after insert or update or delete on public.team
  for each row execute function public.log_team_change();

-- Used only by the admin-team server function. Finds a login by its email address.
create function public.server_find_login(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where lower(email) = lower(p_email) and deleted_at is null and not is_sso_user;
$$;

alter table public.chapters   enable row level security;
alter table public.committees enable row level security;
alter table public.team       enable row level security;
alter table public.tasks      enable row level security;

revoke all on public.chapters, public.committees, public.team, public.tasks from public, anon, authenticated;
grant select on public.chapters, public.committees, public.team to authenticated;
grant insert (name) on public.chapters to authenticated;
grant insert (name, chapter_id), delete on public.committees to authenticated;
grant update (first_name, role, committee_id, background) on public.team to authenticated;
grant all on public.chapters, public.committees, public.team, public.tasks to service_role;

create policy "admins read chapters"     on public.chapters   for select to authenticated using ((select public.is_admin()));
create policy "admins add chapters"      on public.chapters   for insert to authenticated with check ((select public.is_admin()));
create policy "admins read committees"   on public.committees for select to authenticated using ((select public.is_admin()));
create policy "admins add committees"    on public.committees for insert to authenticated with check ((select public.is_admin()));
create policy "admins delete committees" on public.committees for delete to authenticated using ((select public.is_admin()));
create policy "admins read team"         on public.team       for select to authenticated using ((select public.is_admin()));
create policy "admins update team"       on public.team       for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

revoke execute on function
  public.my_seat(), public.can_give(uuid, uuid), public.presides(uuid, uuid), public.my_board(),
  public.save_task(uuid, text, text, uuid, date), public.move_task(uuid, text), public.decide_task(uuid, boolean),
  public.delete_task(uuid), public.log_team_change(), public.one_kind_of_account(), public.server_find_login(text) from public, anon, authenticated;
grant execute on function
  public.my_board(), public.save_task(uuid, text, text, uuid, date), public.move_task(uuid, text),
  public.decide_task(uuid, boolean), public.delete_task(uuid) to authenticated;
grant execute on function public.server_find_login(text) to service_role;

------------------------------------------------------------------ the first chapter

insert into public.chapters (name) values ('Vanderbilt Chapter');
