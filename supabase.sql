create table profiles(id uuid primary key references auth.users on delete cascade,email text,full_name text,role text not null default 'member',access_until timestamptz,created_at timestamptz default now());
create table payments(payment_id text primary key,user_id uuid references profiles(id) on delete cascade,amount int,created_at timestamptz default now());
alter table profiles enable row level security;alter table payments enable row level security;
create function is_admin() returns boolean language sql security definer set search_path=public as $$select exists(select 1 from profiles where id=auth.uid() and role='admin')$$;
create policy "read own profile" on profiles for select using(auth.uid()=id);
create policy "admin reads profiles" on profiles for select using(is_admin());
create policy "read own payments" on payments for select using(auth.uid()=user_id);
create policy "admin reads payments" on payments for select using(is_admin());
create function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$begin insert into profiles(id,email,full_name) values(new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name',split_part(new.email,'@',1)));return new;end$$;
create trigger on_signup after insert on auth.users for each row execute function handle_new_user();
-- Make yourself admin after signing up:
-- update profiles set role='admin' where id=(select id from auth.users where email='you@email.com');

-- ===== Sessions, gated links, attendance, team matching =====
create table sessions(id uuid primary key default gen_random_uuid(),title text not null,starts_at timestamptz not null,ends_at timestamptz not null);
create table session_links(session_id uuid primary key references sessions on delete cascade,meet_url text not null);
create table attendance(session_id uuid references sessions on delete cascade,user_id uuid references profiles on delete cascade,joined_at timestamptz default now(),primary key(session_id,user_id));
create table member_prefs(user_id uuid primary key references profiles on delete cascade,role text,level text,problem text,slots text);
create table teams(id bigserial primary key,cohort text,score int,why jsonb,created_at timestamptz default now());
create table team_members(team_id bigint references teams on delete cascade,user_id uuid references profiles on delete cascade,primary key(team_id,user_id));
alter table sessions enable row level security;alter table session_links enable row level security;alter table attendance enable row level security;
alter table member_prefs enable row level security;alter table teams enable row level security;alter table team_members enable row level security;
create policy "members read sessions" on sessions for select to authenticated using(true);
create policy "admin manages sessions" on sessions for all using(is_admin()) with check(is_admin());
create policy "admin manages links" on session_links for all using(is_admin()) with check(is_admin());  -- members get no direct read
create policy "own attendance" on attendance for select using(auth.uid()=user_id);
create policy "admin reads attendance" on attendance for select using(is_admin());
create policy "own prefs" on member_prefs for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy "admin reads prefs" on member_prefs for select using(is_admin());
create policy "admin manages teams" on teams for all using(is_admin()) with check(is_admin());
create policy "admin manages team members" on team_members for all using(is_admin()) with check(is_admin());
create policy "own team rows" on team_members for select using(auth.uid()=user_id);
-- The only way a member gets a meet link. Active members only, from 24h before start until the end.
-- Attendance is logged only when joining from 15 minutes before start.
create function join_session(sid uuid) returns text language plpgsql security definer set search_path=public as $$
declare s sessions%rowtype;
begin
  if not exists(select 1 from profiles where id=auth.uid() and access_until>now()) then raise exception 'Subscription required'; end if;
  select * into s from sessions where id=sid;
  if not found or now()<s.starts_at-interval '24 hours' or now()>s.ends_at then raise exception 'Link not open'; end if;
  if now()>=s.starts_at-interval '15 minutes' then insert into attendance(session_id,user_id) values(sid,auth.uid()) on conflict do nothing; end if;
  return (select meet_url from session_links where session_id=sid);
end$$;
create function my_team() returns table(name text,role text) language sql security definer set search_path=public as $$
  select p.full_name,mp.role from team_members tm join profiles p on p.id=tm.user_id left join member_prefs mp on mp.user_id=p.id
  where tm.team_id=(select team_id from team_members where user_id=auth.uid() order by team_id desc limit 1)$$;
-- Add a session (as admin, in the SQL editor):
-- with s as (insert into sessions(title,starts_at,ends_at) values('Prompting and planning','2027-01-05 19:30+05:30','2027-01-05 21:00+05:30') returning id)
-- insert into session_links select id,'https://meet.google.com/xxx-xxxx-xxx' from s;
