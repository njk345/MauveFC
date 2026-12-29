-- Gives each club an address, lets invited people start one, and adds a switch
-- that pauses every LeagueApps import.
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$begin
 if (select md5(prosrc) from pg_proc where oid='private.dispatch_league_sync(uuid,uuid)'::regprocedure)<>'d5203b5f6c71b3a8b8ebfd4cd6d911f8' then raise exception 'League dispatcher changed; review before applying';end if;
end;$$;

-- Addresses. Every address a club has used stays its own, so old links can
-- forward and nobody else can take them.
alter table public.clubs
 add column slug text unique,
 add column color text not null default 'mauve' check(color in ('mauve','navy','blue','teal','green','gold','orange','red','black'));
create table private.club_slugs (
 slug text primary key check(length(slug) between 3 and 40 and slug~'^[a-z0-9]+(-[a-z0-9]+)*$'),
 club_id uuid not null references public.clubs(id) on delete cascade,
 created_at timestamptz not null default now()
);
create index club_slugs_club_idx on private.club_slugs(club_id);
alter table private.club_slugs enable row level security;
revoke all on private.club_slugs from public,anon,authenticated;

create function private.claim_club_slug(p_club_id uuid,p_slug text) returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce(length(p_slug),0) not between 3 and 40 or p_slug!~'^[a-z0-9]+(-[a-z0-9]+)*$' then
  raise exception 'Use 3 to 40 lowercase letters, numbers and hyphens for the link';
 end if;
 -- Existing pages and names the site may need later. Keep in step with src/app.
 if p_slug=any(array['about','account','admin','api','app','assets','billing','blog','calendar','captain','club','clubs','contact','fonts','help','home','icons','images','index','install','invite','join','legal','login','logout','manifest','me','new','next','not-found','password','players','pricing','privacy','profile','public','results','schedule','search','settings','signin','sign-in','signup','sign-up','start','static','stats','status','sunday-club','sundayclub','support','team','teams','terms','www']) then
  raise exception 'That link is reserved. Choose another.';
 end if;
 insert into private.club_slugs(slug,club_id) values(p_slug,p_club_id) on conflict(slug) do nothing;
 if not exists(select 1 from private.club_slugs where slug=p_slug and club_id=p_club_id) then
  raise exception 'That link is already taken. Choose another.';
 end if;
 update public.clubs set slug=p_slug where id=p_club_id;
end;$$;
revoke all on function private.claim_club_slug(uuid,text) from public,anon,authenticated;
select private.claim_club_slug(id,'mauve-fc') from public.clubs where (select count(*) from public.clubs)=1;

-- Private and unknown clubs get the same empty answer.
create function private.find_club(p_slug text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'color',c.color,'published',c.published)
 from private.club_slugs s join public.clubs c on c.id=s.club_id
 where s.slug=lower(p_slug) and private.can_read_club(c.id);
$$;
create function public.find_club(p_slug text) returns jsonb language sql stable set search_path='' as $$select private.find_club(p_slug);$$;
revoke all on function private.find_club(text),public.find_club(text) from public,anon,authenticated;
grant execute on function private.find_club(text),public.find_club(text) to anon,authenticated;

-- Site operators invite the people who may start a club.
create table private.site_operators (user_id uuid primary key references auth.users(id) on delete cascade);
insert into private.site_operators(user_id) select user_id from public.club_memberships where role='owner';
create table private.club_founder_invites (
 email text primary key check(email=lower(btrim(email)) and length(email)<=254),
 generation uuid not null default gen_random_uuid(),
 invited_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '30 days',
 club_id uuid references public.clubs(id) on delete set null,
 used_at timestamptz
);
create index club_founder_invites_club_idx on private.club_founder_invites(club_id);
create index club_founder_invites_invited_by_idx on private.club_founder_invites(invited_by);
create table private.site_settings (id boolean primary key default true check(id),imports_paused boolean not null default false);
insert into private.site_settings default values;
alter table private.site_operators enable row level security;
alter table private.club_founder_invites enable row level security;
alter table private.site_settings enable row level security;
revoke all on private.site_operators,private.club_founder_invites,private.site_settings from public,anon,authenticated;

create function private.is_operator() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.site_operators where user_id=auth.uid());
$$;
create function private.can_start_club() returns boolean language sql stable security definer set search_path='' as $$
 select private.is_operator() or exists(
  select 1 from auth.users u join private.club_founder_invites i on i.email=lower(btrim(u.email))
  where u.id=auth.uid() and u.email_confirmed_at is not null and i.used_at is null and i.expires_at>now());
$$;
revoke all on function private.is_operator(),private.can_start_club() from public,anon,authenticated;

create function private.create_club(p_club_id uuid,p_name text,p_slug text,p_color text) returns text language plpgsql security definer set search_path='' as $$
declare v_name text:=btrim(p_name);mail text;invited boolean;begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 if p_club_id is null then raise exception 'Missing club request ID';end if;
 -- Lock the invitation so it starts one club. Repeating a finished request
 -- returns the club it made.
 select lower(btrim(email)) into mail from auth.users where id=auth.uid() and email_confirmed_at is not null;
 perform 1 from private.club_founder_invites where email=mail for update;
 if exists(select 1 from public.club_memberships where club_id=p_club_id and user_id=auth.uid() and role='owner') then
  return (select slug from public.clubs where id=p_club_id);
 end if;
 if not private.can_start_club() then raise exception 'You need an invitation to start a club' using errcode='42501';end if;
 if coalesce(length(v_name),0) not between 2 and 60 then raise exception 'Enter a club name of 2 to 60 characters';end if;
 if exists(select 1 from public.clubs where id=p_club_id) then raise exception 'Reload the page and try again';end if;
 insert into public.clubs(id,name,color) values(p_club_id,v_name,coalesce(p_color,'mauve'));
 perform private.claim_club_slug(p_club_id,p_slug);
 insert into public.club_memberships(club_id,user_id,role) values(p_club_id,auth.uid(),'owner');
 update private.club_founder_invites set used_at=now(),club_id=p_club_id where email=mail and used_at is null and expires_at>now();
 return p_slug;
end;$$;
create function private.update_club(p_club_id uuid,p_name text,p_slug text,p_color text) returns void language plpgsql security definer set search_path='' as $$
declare v_name text:=btrim(p_name);begin
 if not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 if coalesce(length(v_name),0) not between 2 and 60 then raise exception 'Enter a club name of 2 to 60 characters';end if;
 update public.clubs set name=v_name,color=p_color where id=p_club_id;
 if p_slug is distinct from (select slug from public.clubs where id=p_club_id) then perform private.claim_club_slug(p_club_id,p_slug);end if;
end;$$;
create function private.set_club_published(p_club_id uuid,p_published boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_published is null then raise exception 'Choose who can see this club';end if;
 update public.clubs set published=p_published where id=p_club_id;
end;$$;

create function private.prepare_club_founder_invite(p_email text) returns jsonb language plpgsql security definer set search_path='' as $$
declare mail text:=lower(btrim(p_email));account auth.users;g uuid;begin
 if not private.is_operator() then raise exception 'Only the site operator can do this' using errcode='42501';end if;
 if mail is null or length(mail)>254 or mail!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid email';end if;
 select * into account from auth.users where lower(btrim(email))=mail;
 insert into private.club_founder_invites(email,invited_by) values(mail,auth.uid())
 on conflict(email) do update set generation=gen_random_uuid(),invited_by=auth.uid(),created_at=now(),expires_at=now()+interval '30 days',club_id=null,used_at=null returning generation into g;
 return jsonb_build_object('generation',g,'accountId',case when account.email_confirmed_at is null then account.id end,
  'type',case when account.id is null then 'invite' when account.email_confirmed_at is null then 'recovery' else 'existing' end);
end;$$;
create function private.cancel_club_founder_invite(p_email text,p_generation uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_operator() then raise exception 'Only the site operator can do this' using errcode='42501';end if;
 delete from private.club_founder_invites where email=lower(btrim(p_email)) and generation=p_generation and used_at is null;
end;$$;
create function private.get_site_admin() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_operator() then raise exception 'Only the site operator can do this' using errcode='42501';end if;
 return jsonb_build_object('importsPaused',(select imports_paused from private.site_settings),
  'invites',coalesce((select jsonb_agg(jsonb_build_object('email',email,'generation',generation,'expired',expires_at<=now()) order by created_at desc) from private.club_founder_invites where used_at is null),'[]'::jsonb));
end;$$;
create function private.set_imports_paused(p_paused boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_operator() then raise exception 'Only the site operator can do this' using errcode='42501';end if;
 update private.site_settings set imports_paused=coalesce(p_paused,true);
end;$$;
create function private.imports_paused() returns boolean language sql stable security definer set search_path='' as $$select imports_paused from private.site_settings;$$;

create function public.create_club(p_club_id uuid,p_name text,p_slug text,p_color text) returns text language sql set search_path='' as $$select private.create_club(p_club_id,p_name,p_slug,p_color);$$;
create function public.update_club(p_club_id uuid,p_name text,p_slug text,p_color text) returns void language sql set search_path='' as $$select private.update_club(p_club_id,p_name,p_slug,p_color);$$;
create function public.set_club_published(p_club_id uuid,p_published boolean) returns void language sql set search_path='' as $$select private.set_club_published(p_club_id,p_published);$$;
create function public.prepare_club_founder_invite(p_email text) returns jsonb language sql set search_path='' as $$select private.prepare_club_founder_invite(p_email);$$;
create function public.cancel_club_founder_invite(p_email text,p_generation uuid) returns void language sql set search_path='' as $$select private.cancel_club_founder_invite(p_email,p_generation);$$;
create function public.get_site_admin() returns jsonb language sql stable set search_path='' as $$select private.get_site_admin();$$;
create function public.set_imports_paused(p_paused boolean) returns void language sql set search_path='' as $$select private.set_imports_paused(p_paused);$$;
create function public.imports_paused() returns boolean language sql stable set search_path='' as $$select private.imports_paused();$$;
do $$declare f text;begin
 foreach f in array array['create_club(uuid,text,text,text)','update_club(uuid,text,text,text)','set_club_published(uuid,boolean)','prepare_club_founder_invite(text)','cancel_club_founder_invite(text,uuid)','get_site_admin()','set_imports_paused(boolean)','imports_paused()'] loop
  execute format('revoke all on function private.%s,public.%s from public,anon,authenticated',f,f);
  execute format('grant execute on function private.%s,public.%s to authenticated',f,f);
 end loop;
end;$$;

-- One lookup tells the site which clubs this person can open. It works without
-- a club, for the front page and sign-in.
create or replace function private.my_player_invites() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('clubId',i.club_id,'clubName',c.name,'clubSlug',c.slug,'playerName',p.name,'invitedBy',inviter.name,'generation',i.generation) order by c.name,i.created_at),'[]'::jsonb)
 from auth.users u
 join private.player_invites i on i.email=lower(btrim(u.email)) and i.expires_at>now()
 join public.clubs c on c.id=i.club_id
 join public.players p on p.id=i.player_id and p.club_id=i.club_id
 left join public.club_memberships m on m.club_id=i.club_id and m.user_id=i.created_by
 left join public.players inviter on inviter.id=m.player_id and inviter.club_id=i.club_id
 where u.id=auth.uid() and u.email_confirmed_at is not null;
$$;
create or replace function public.get_team_access(p_club_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.club_memberships;is_member boolean;begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 select * into m from public.club_memberships where club_id=p_club_id and user_id=auth.uid();
 is_member:=found;
 return jsonb_build_object('member',is_member,'role',case m.role when 'owner' then 'captain' else m.role end,'playerId',m.player_id,
  'owner',coalesce(m.role='owner',false),
  'captainSeasonIds',coalesce((select jsonb_agg(season_id) from private.season_captains where club_id=p_club_id and user_id=auth.uid()),'[]'::jsonb),
  'teamSeasonIds',coalesce((select jsonb_agg(season_id) from public.season_roster where club_id=p_club_id and player_id=m.player_id),'[]'::jsonb),
  'ownerInvite',exists(select 1 from private.owner_invites where club_id=p_club_id and user_id=auth.uid()),
  'invitations',private.my_player_invites(),
  'clubs',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'color',c.color,'published',c.published,'owner',cm.role='owner') order by lower(c.name),c.id) from public.club_memberships cm join public.clubs c on c.id=cm.club_id where cm.user_id=auth.uid()),'[]'::jsonb),
  'operator',private.is_operator(),
  'canStartClub',private.can_start_club());
end;$$;

-- Imports. A few connected seasons refresh at a time, longest wait first, so
-- clubs don't all contact LeagueApps at once.
create or replace function private.dispatch_league_sync(p_club_id uuid,p_season_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare capability uuid;begin
 if private.imports_paused() then raise exception 'LeagueApps imports are paused for now. You can still enter games and results by hand.';end if;
 perform 1 from private.league_sources where club_id=p_club_id and season_id=p_season_id and enabled for update;
 if not found then raise exception 'League source is not configured for this season';end if;
 if exists(select 1 from private.league_runs where club_id=p_club_id and season_id=p_season_id and requested_at>now()-interval '5 minutes') then return;end if;
 update private.league_runs set state='failed',finished_at=now() where club_id=p_club_id and season_id=p_season_id and state in ('queued','running') and requested_at<now()-interval '10 minutes';
 if exists(select 1 from private.league_runs where club_id=p_club_id and season_id=p_season_id and state in ('queued','running')) then return;end if;
 insert into private.league_runs(club_id,season_id) values(p_club_id,p_season_id) returning token into capability;
 update private.league_sources set last_attempt=now() where club_id=p_club_id and season_id=p_season_id;
 perform net.http_post(url:='https://maupvkabgveqvwkivtyh.supabase.co/functions/v1/leagueapps-sync',body:=jsonb_build_object('token',capability),headers:='{"Content-Type":"application/json"}'::jsonb,timeout_milliseconds:=60000);
 delete from private.league_runs where club_id=p_club_id and season_id=p_season_id and requested_at<now()-interval '30 days';
end;$$;
create function private.dispatch_due_league_syncs() returns integer language plpgsql security definer set search_path='' as $$
declare due record;sent integer:=0;begin
 if private.imports_paused() then return 0;end if;
 for due in select l.club_id,l.season_id from private.league_sources l join public.seasons s on s.id=l.season_id
  where l.enabled and not s.completed and (l.last_attempt is null or l.last_attempt<=now()-interval '58 minutes')
  order by l.last_attempt nulls first,l.season_id limit 2 loop
  perform private.dispatch_league_sync(due.club_id,due.season_id);
  sent:=sent+1;
 end loop;
 return sent;
end;$$;
revoke all on function private.dispatch_due_league_syncs() from public,anon,authenticated;
