-- GMI portal, step 4: new members.
--
-- A chapter keeps a list of people who might join, and moves them through steps.
--   * Only a chapter's President sees and changes that chapter's list. Admins see every chapter's.
--   * Being on the list gives nobody an account. The President reports someone, and then an
--     admin approves them. Only the admin-team server function can make the account.
--   * Someone can't be reported without an email address and being 18 or older.
--   * Approved people are deleted from the list, because they are on the team by then.

create table public.prospects (
  id         uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters (id),
  first_name text not null check (char_length(first_name) between 1 and 60),
  last_name  text not null default '' check (char_length(last_name) <= 60),
  email      text check (char_length(email) <= 254 and email = lower(email) and email ~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$'),
  adult      boolean not null default false,
  step       text not null default 'new' check (step in ('new', 'interested', 'offered', 'reported', 'not_now')),
  created_at timestamptz not null default now(),
  unique (chapter_id, email),
  constraint ready_to_report check (step <> 'reported' or (adult and email is not null))
);

-- An admin, or the President of that chapter.
create function public.can_recruit(p_chapter uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (
    select 1 from public.team t where t.id = public.my_seat() and t.chapter_id = p_chapter and t.role = 'president');
$$;

-- One chapter's list. An admin can name the chapter; a President always gets their own.
create function public.my_prospects(p_chapter uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_admin boolean := public.is_admin(); v_chapter uuid;
begin
  if v_admin then
    v_chapter := coalesce(p_chapter,
      (select c.id from public.chapters c
        order by exists (select 1 from public.prospects p where p.chapter_id = c.id and p.step = 'reported') desc, c.name limit 1));
  else
    select chapter_id into v_chapter from public.team where id = public.my_seat() and role = 'president';
  end if;
  if v_chapter is null then return null; end if;
  return jsonb_build_object(
    'admin', v_admin, 'chapter', v_chapter,
    'chapters', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
          'waiting', (select count(*) from public.prospects p where p.chapter_id = c.id and p.step = 'reported')) order by c.name)
        from public.chapters c where v_admin or c.id = v_chapter),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
          'email', p.email, 'adult', p.adult, 'step', p.step) order by p.first_name, p.last_name, p.id)
        from public.prospects p where p.chapter_id = v_chapter), '[]'::jsonb));
end $$;

-- Adds up to 100 people at once. Returns how many were added; anyone whose email is already listed is skipped.
create function public.add_prospects(p_chapter uuid, p_people jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not public.can_recruit(p_chapter) then raise exception 'not_allowed'; end if;
  if jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) > 100 then raise exception 'too_many'; end if;
  if (select count(*) from public.prospects where chapter_id = p_chapter) + jsonb_array_length(p_people) > 1000 then raise exception 'too_many'; end if;
  insert into public.prospects (chapter_id, first_name, last_name, email, adult)
  select p_chapter, btrim(x ->> 'first_name'), btrim(coalesce(x ->> 'last_name', '')),
         nullif(lower(btrim(x ->> 'email')), ''), coalesce((x ->> 'adult')::boolean, false)
    from jsonb_array_elements(p_people) x
  on conflict (chapter_id, email) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create function public.save_prospect(p_id uuid, p_first_name text, p_last_name text, p_email text, p_adult boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Someone who is waiting for approval can't be swapped for someone else.
  update public.prospects
     set first_name = btrim(p_first_name), last_name = btrim(coalesce(p_last_name, '')),
         email = nullif(lower(btrim(p_email)), ''), adult = coalesce(p_adult, false)
   where id = p_id and step <> 'reported' and public.can_recruit(chapter_id);
  if not found then raise exception 'not_allowed'; end if;
end $$;

create function public.move_prospect(p_id uuid, p_step text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.prospects set step = p_step
   where id = p_id and public.can_recruit(chapter_id) and (p_step <> 'reported' or step in ('offered', 'reported'));
  if not found then raise exception 'not_allowed'; end if;
end $$;

create function public.delete_prospect(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.prospects where id = p_id and public.can_recruit(chapter_id);
  if not found then raise exception 'not_allowed'; end if;
end $$;

-- Adds the person's chapter role, so their pages can show the right menu.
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
      (select jsonb_build_object('kind', 'chapter', 'name', first_name, 'role', role) from public.team where id = public.my_seat())
    else jsonb_build_object('kind', 'none')
  end;
$$;

alter table public.prospects enable row level security;
revoke all on public.prospects from public, anon, authenticated;
grant all on public.prospects to service_role;

revoke execute on function
  public.can_recruit(uuid), public.my_prospects(uuid), public.add_prospects(uuid, jsonb),
  public.save_prospect(uuid, text, text, text, boolean), public.move_prospect(uuid, text), public.delete_prospect(uuid)
  from public, anon, authenticated;
grant execute on function
  public.my_prospects(uuid), public.add_prospects(uuid, jsonb), public.save_prospect(uuid, text, text, text, boolean),
  public.move_prospect(uuid, text), public.delete_prospect(uuid) to authenticated;
