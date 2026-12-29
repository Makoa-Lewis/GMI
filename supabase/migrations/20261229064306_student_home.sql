-- GMI portal, step 6: what students can do.
--
-- Rules this file enforces inside the database, whatever a web page does:
--   * A student reads and changes only their own practice and goals, and only while their account is open.
--   * Admins can read practice and goals. Chapter accounts can't.
--   * A student's contact is a President or chair whose background check is cleared. If that changes, they stop being the contact.
--   * A student can ask for a contact, but only an admin can say yes.
--   * A student sees a contact's first name, role and chapter. Nobody's email is shown, and the contact sees nothing about the student here.
--   * Only admins post news.

create table public.practice (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null default auth.uid() references public.students (id) on delete cascade,
  day        date not null,
  minutes    integer not null check (minutes between 1 and 600),
  focus      text not null default '' check (char_length(focus) <= 80),
  note       text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index practice_student on public.practice (student_id, day desc);

create table public.goals (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null default auth.uid() references public.students (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 120),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);
create index goals_student on public.goals (student_id);

create table public.news (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 100),
  body       text not null default '' check (char_length(body) <= 1500),
  event_at   timestamptz,  -- only for events
  place      text not null default '' check (char_length(place) <= 120),
  created_at timestamptz not null default now()
);

alter table public.students
  add column weekly_minutes integer not null default 60 check (weekly_minutes between 10 and 1500),
  add column contact_id uuid references public.team (id) on delete set null,
  add column contact_ok boolean not null default false; -- false while the student is only asking
create index students_contact on public.students (contact_id);

-- Stops one login filling the database.
create function public.limit_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'practice' then
    if new.day > current_date + 1 or new.day < current_date - 60 then raise exception 'bad_day'; end if;
    if (select count(*) from public.practice where student_id = new.student_id and day = new.day) >= 20 then raise exception 'too_many'; end if;
  elsif (select count(*) from public.goals where student_id = new.student_id) >= 50 then raise exception 'too_many';
  end if;
  return new;
end $$;
create trigger limit_practice before insert on public.practice for each row execute function public.limit_rows();
create trigger limit_goals before insert on public.goals for each row execute function public.limit_rows();

create function public.can_be_contact(p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team where id = p_team and role in ('president', 'chair') and background = 'cleared');
$$;

create function public.guard_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.contact_id is null then new.contact_ok := false;
  elsif not public.can_be_contact(new.contact_id) then raise exception 'not_cleared';
  end if;
  return new;
end $$;
create trigger guard_contact before insert or update of contact_id, contact_ok on public.students
  for each row execute function public.guard_contact();

create function public.drop_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_be_contact(new.id) then
    update public.students set contact_id = null where contact_id = new.id;
  end if;
  return new;
end $$;
create trigger drop_contact after update of role, background on public.team
  for each row execute function public.drop_contact();

-- What a student's own page needs besides their practice and goals.
create function public.my_student_page() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'instrument', s.instrument, 'weekly_minutes', s.weekly_minutes, 'age_group', s.age_group,
    'contact', (select jsonb_build_object('name', t.first_name, 'role', t.role, 'committee', k.name, 'chapter', c.name, 'ok', s.contact_ok)
       from public.team t join public.chapters c on c.id = t.chapter_id left join public.committees k on k.id = t.committee_id where t.id = s.contact_id),
    'choices', case when s.contact_id is null then coalesce(
      (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.first_name, 'role', t.role, 'committee', k.name, 'chapter', c.name) order by c.name, t.first_name)
         from public.team t join public.chapters c on c.id = t.chapter_id left join public.committees k on k.id = t.committee_id
        where public.can_be_contact(t.id)), '[]'::jsonb) end)
    from public.students s where s.id = (select auth.uid()) and s.status = 'active';
$$;

create function public.save_my_settings(p_instrument text, p_weekly_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.students set instrument = btrim(coalesce(p_instrument, '')), weekly_minutes = p_weekly_minutes
   where id = (select auth.uid()) and status = 'active';
  if not found then raise exception 'not_allowed'; end if;
end $$;

-- Asks for a contact, or takes the question back with null. It can't replace a contact GMI already agreed to.
create function public.ask_for_contact(p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.students set contact_id = p_team, contact_ok = false
   where id = (select auth.uid()) and status = 'active' and not contact_ok;
  if not found then raise exception 'not_allowed'; end if;
end $$;

alter table public.practice enable row level security;
alter table public.goals enable row level security;
alter table public.news enable row level security;
revoke all on public.practice, public.goals, public.news from public, anon, authenticated;
grant all on public.practice, public.goals, public.news to service_role;
grant select, delete on public.practice, public.goals, public.news to authenticated;
grant insert (day, minutes, focus, note) on public.practice to authenticated;
grant insert (title), update (done) on public.goals to authenticated;
grant insert (title, body, event_at, place), update (title, body, event_at, place) on public.news to authenticated;
grant update (contact_id, contact_ok) on public.students to authenticated; -- admins only, through the existing policy

create policy "own practice"  on public.practice for all to authenticated
  using (student_id = (select auth.uid()) and (select public.is_active_student()))
  with check (student_id = (select auth.uid()) and (select public.is_active_student()));
create policy "own goals"     on public.goals for all to authenticated
  using (student_id = (select auth.uid()) and (select public.is_active_student()))
  with check (student_id = (select auth.uid()) and (select public.is_active_student()));
create policy "admins read practice" on public.practice for select to authenticated using ((select public.is_admin()));
create policy "admins read goals"    on public.goals    for select to authenticated using ((select public.is_admin()));
create policy "students read news"   on public.news     for select to authenticated using ((select public.is_active_student()));
create policy "admins run news"      on public.news     for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke execute on function
  public.limit_rows(), public.can_be_contact(uuid), public.guard_contact(), public.drop_contact(),
  public.my_student_page(), public.save_my_settings(text, integer), public.ask_for_contact(uuid)
  from public, anon, authenticated;
grant execute on function
  public.my_student_page(), public.save_my_settings(text, integer), public.ask_for_contact(uuid) to authenticated;
