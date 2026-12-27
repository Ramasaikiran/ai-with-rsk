-- Run once in the Supabase SQL editor, after supabase.sql. Safe to re-run.

-- Payment + access in ONE transaction. A retry after a failure still grants access.
create or replace function apply_payment(pid text,uid uuid,amt int) returns boolean language plpgsql security definer set search_path=public as $$
begin
  insert into payments(payment_id,user_id,amount) values(pid,uid,amt) on conflict do nothing;
  if not found then return false; end if;
  update profiles set access_until=greatest(coalesce(access_until,now()),now())+interval '30 days' where id=uid;
  return true;
end$$;
revoke all on function apply_payment(text,uuid,int) from public,anon,authenticated;
grant execute on function apply_payment(text,uuid,int) to service_role;

-- Members could store any text here, and it was shown in the admin panel.
alter table member_prefs drop constraint if exists prefs_values;
alter table member_prefs add constraint prefs_values check(
  (role is null or role in ('Frontend','Backend','AI and automation','Product')) and
  (level is null or level in ('Beginner','Intermediate','Advanced')) and
  (slots is null or slots in ('Weekday evenings','Weekend mornings')) and
  (problem is null or length(problem)<=200)) not valid;

create or replace function is_active() returns boolean language sql security definer set search_path=public as $$select exists(select 1 from profiles where id=auth.uid() and access_until>now())$$;

create table if not exists problems(id bigserial primary key,user_id uuid not null default auth.uid() references profiles on delete cascade,title text not null check(length(trim(title)) between 10 and 200),created_at timestamptz default now());
create table if not exists problem_votes(problem_id bigint references problems on delete cascade,user_id uuid default auth.uid() references profiles on delete cascade,primary key(problem_id,user_id));
create table if not exists feedback(session_id uuid references sessions on delete cascade,user_id uuid default auth.uid() references profiles on delete cascade,rating int not null check(rating between 1 and 5),primary key(session_id,user_id));
alter table problems enable row level security;alter table problem_votes enable row level security;alter table feedback enable row level security;
drop policy if exists "active post problems" on problems;
create policy "active post problems" on problems for insert with check(auth.uid()=user_id and is_active());
drop policy if exists "read problems" on problems;
create policy "read problems" on problems for select to authenticated using(true);
drop policy if exists "admin removes problems" on problems;
create policy "admin removes problems" on problems for delete using(is_admin());
drop policy if exists "own votes" on problem_votes;
create policy "own votes" on problem_votes for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
drop policy if exists "rate attended" on feedback;
create policy "rate attended" on feedback for all using(auth.uid()=user_id) with check(auth.uid()=user_id and exists(select 1 from attendance a where a.session_id=feedback.session_id and a.user_id=auth.uid()));
drop policy if exists "admin reads feedback" on feedback;
create policy "admin reads feedback" on feedback for select using(is_admin());
grant select,insert,update,delete on problems,problem_votes,feedback to authenticated;
grant usage on sequence problems_id_seq to authenticated;

-- Board with author first name and vote counts, without exposing profiles.
create or replace function board() returns table(id bigint,title text,author text,votes int,mine boolean) language sql security definer set search_path=public as $$
  select p.id,p.title,split_part(coalesce(pr.full_name,'Member'),' ',1),count(v.user_id)::int,coalesce(bool_or(v.user_id=auth.uid()),false)
  from problems p join profiles pr on pr.id=p.user_id left join problem_votes v on v.problem_id=p.id
  where auth.uid() is not null group by p.id,pr.full_name order by 4 desc,p.id desc limit 50$$;

-- Admin adds a session and its private link together.
create or replace function add_session(t text,s timestamptz,mins int,url text) returns uuid language plpgsql security definer set search_path=public as $$
declare sid uuid;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if length(trim(t))=0 or mins<=0 or url !~ '^https://' then raise exception 'Invalid session'; end if;
  insert into sessions(title,starts_at,ends_at) values(trim(t),s,s+make_interval(mins=>mins)) returning id into sid;
  insert into session_links values(sid,url);
  return sid;
end$$;

-- Free accounts see nothing from the dashboard, even through the API.
drop policy if exists "members read sessions" on sessions;
create policy "members read sessions" on sessions for select to authenticated using(is_active() or is_admin());
drop policy if exists "read problems" on problems;
create policy "read problems" on problems for select to authenticated using(is_active() or is_admin());
drop policy if exists "own votes" on problem_votes;
create policy "own votes" on problem_votes for all using(auth.uid()=user_id) with check(auth.uid()=user_id and is_active());
create or replace function board() returns table(id bigint,title text,author text,votes int,mine boolean) language sql security definer set search_path=public as $$
  select p.id,p.title,split_part(coalesce(pr.full_name,'Member'),' ',1),count(v.user_id)::int,coalesce(bool_or(v.user_id=auth.uid()),false)
  from problems p join profiles pr on pr.id=p.user_id left join problem_votes v on v.problem_id=p.id
  where is_active() or is_admin() group by p.id,pr.full_name order by 4 desc,p.id desc limit 50$$;
