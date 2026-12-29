set local lock_timeout='5s';
set local statement_timeout='30s';
-- Owners manage the whole club. Captains are chosen for each season. Everyone
-- else is a teammate in the seasons whose roster includes their linked player.
-- public.is_captain(club) now means owner, so a check that has not been moved
-- to a season below refuses captains instead of trusting them club-wide.
alter table public.club_memberships drop constraint club_memberships_role_check;
update public.club_memberships set role='owner' where role='captain';
alter table public.club_memberships add constraint club_memberships_role_check check(role in ('owner','player'));

create table private.season_captains (
 club_id uuid not null,season_id uuid not null,user_id uuid not null,
 granted_by uuid references auth.users(id) on delete set null,granted_at timestamptz not null default now(),
 primary key(season_id,user_id),
 foreign key(season_id,club_id) references public.seasons(id,club_id) on delete cascade,
 foreign key(club_id,user_id) references public.club_memberships(club_id,user_id) on delete cascade
);
create index season_captains_member_idx on private.season_captains(club_id,user_id);
create index season_captains_granted_by_idx on private.season_captains(granted_by);
-- A new owner must accept before the role applies.
create table private.owner_invites (
 club_id uuid not null,user_id uuid not null,
 invited_by uuid not null references auth.users(id) on delete cascade,created_at timestamptz not null default now(),
 primary key(club_id,user_id),
 foreign key(club_id,user_id) references public.club_memberships(club_id,user_id) on delete cascade
);
create index owner_invites_invited_by_idx on private.owner_invites(invited_by);
-- Private history of who changed access. IDs are kept without foreign keys so
-- the record outlives a deleted season or account.
create table private.role_changes (
 id bigint generated always as identity primary key,club_id uuid not null,season_id uuid,
 actor_id uuid,subject_id uuid not null,
 action text not null check(action in ('captain_added','captain_removed','owner_invited','owner_invite_cancelled','owner_accepted','owner_declined','owner_removed','access_removed')),
 created_at timestamptz not null default now()
);
create index role_changes_club_idx on private.role_changes(club_id,created_at desc);
alter table private.season_captains enable row level security;
alter table private.owner_invites enable row level security;
alter table private.role_changes enable row level security;
revoke all on private.season_captains,private.owner_invites,private.role_changes from public,anon,authenticated;

create or replace function public.is_captain(p_club_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.club_memberships where club_id=p_club_id and user_id=auth.uid() and role='owner');
$$;
create or replace function private.is_team_member(p_club_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.club_memberships where club_id=p_club_id and user_id=auth.uid());
$$;
create function private.can_manage_season(p_season_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.seasons s where s.id=p_season_id and (public.is_captain(s.club_id)
  or exists(select 1 from private.season_captains c where c.season_id=s.id and c.club_id=s.club_id and c.user_id=auth.uid())));
$$;
create function private.can_manage_match(p_match_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.matches m where m.id=p_match_id and private.can_manage_season(m.season_id));
$$;
create function private.captains_any_season(p_club_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.is_captain(p_club_id) or exists(select 1 from private.season_captains where club_id=p_club_id and user_id=auth.uid());
$$;
-- Roster players see a whole season; a guest sees only the match they joined.
create function private.can_view_match(p_match_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.matches m join public.club_memberships cm on cm.club_id=m.club_id and cm.user_id=auth.uid()
  where m.id=p_match_id and (private.can_manage_season(m.season_id) or private.match_player_eligible(m.id,cm.player_id)));
$$;
create function private.can_manage_player(p_club_id uuid,p_player_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.is_captain(p_club_id) or exists(select 1 from private.season_captains c where c.club_id=p_club_id and c.user_id=auth.uid() and (
  exists(select 1 from public.season_roster r where r.season_id=c.season_id and r.player_id=p_player_id)
  or exists(select 1 from private.match_guests g join public.matches m on m.id=g.match_id where m.season_id=c.season_id and g.player_id=p_player_id)));
$$;
revoke all on function private.can_manage_season(uuid),private.can_manage_match(uuid),private.captains_any_season(uuid),private.can_view_match(uuid),private.can_manage_player(uuid,uuid) from public,anon,authenticated;
-- Row policies run as the signed-in user, so this one check stays callable.
grant execute on function private.can_manage_match(uuid) to authenticated;
alter policy own_captain_drafts on public.match_drafts using(editor_id=auth.uid() and private.can_manage_match(match_id));

-- `role` keeps its earlier values so a site published before this change still
-- works for owners. New clients read the fields after it.
create or replace function public.get_team_access(p_club_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.club_memberships;is_member boolean;begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 perform private.accept_player_invites(auth.uid());
 select * into m from public.club_memberships where club_id=p_club_id and user_id=auth.uid();
 is_member:=found;
 return jsonb_build_object('member',is_member,'role',case m.role when 'owner' then 'captain' else m.role end,'playerId',m.player_id,
  'owner',coalesce(m.role='owner',false),
  'captainSeasonIds',coalesce((select jsonb_agg(season_id) from private.season_captains where club_id=p_club_id and user_id=auth.uid()),'[]'::jsonb),
  'teamSeasonIds',coalesce((select jsonb_agg(season_id) from public.season_roster where club_id=p_club_id and player_id=m.player_id),'[]'::jsonb),
  'ownerInvite',exists(select 1 from private.owner_invites where club_id=p_club_id and user_id=auth.uid()));
end;$$;

create function private.set_season_captain(p_season_id uuid,p_player_id uuid,p_captain boolean) returns void language plpgsql security definer set search_path='' as $$
declare c uuid;target uuid;begin
 select club_id into c from public.seasons where id=p_season_id for key share;
 if auth.uid() is null or c is null or not public.is_captain(c) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_captain is null then raise exception 'Choose whether this person is a captain';end if;
 select user_id into target from public.club_memberships where club_id=c and player_id=p_player_id for key share;
 if target is null then raise exception 'This player needs an account before they can be a captain';end if;
 if p_captain then
  insert into private.season_captains(club_id,season_id,user_id,granted_by) values(c,p_season_id,target,auth.uid()) on conflict do nothing;
 else
  delete from private.season_captains where season_id=p_season_id and user_id=target;
 end if;
 if found then insert into private.role_changes(club_id,season_id,actor_id,subject_id,action) values(c,p_season_id,auth.uid(),target,case when p_captain then 'captain_added' else 'captain_removed' end);end if;
end;$$;
create function private.set_owner_invite(p_club_id uuid,p_player_id uuid,p_invited boolean) returns void language plpgsql security definer set search_path='' as $$
declare target public.club_memberships;begin
 if auth.uid() is null or not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_invited is null then raise exception 'Choose whether to invite this person';end if;
 select * into target from public.club_memberships where club_id=p_club_id and player_id=p_player_id for update;
 if not found then raise exception 'This player needs an account before they can be an owner';end if;
 if p_invited then
  if target.role='owner' then raise exception 'This person is already an owner';end if;
  insert into private.owner_invites(club_id,user_id,invited_by) values(p_club_id,target.user_id,auth.uid()) on conflict do nothing;
 else
  delete from private.owner_invites where club_id=p_club_id and user_id=target.user_id;
 end if;
 if found then insert into private.role_changes(club_id,actor_id,subject_id,action) values(p_club_id,auth.uid(),target.user_id,case when p_invited then 'owner_invited' else 'owner_invite_cancelled' end);end if;
end;$$;
create function private.answer_owner_invite(p_club_id uuid,p_accept boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_accept is null then raise exception 'Accept or decline the invitation';end if;
 perform 1 from public.clubs where id=p_club_id for update;
 delete from private.owner_invites where club_id=p_club_id and user_id=auth.uid();
 if not found then raise exception 'This invitation is no longer available' using errcode='42501';end if;
 if p_accept then update public.club_memberships set role='owner' where club_id=p_club_id and user_id=auth.uid();end if;
 insert into private.role_changes(club_id,actor_id,subject_id,action) values(p_club_id,auth.uid(),auth.uid(),case when p_accept then 'owner_accepted' else 'owner_declined' end);
end;$$;
-- A null player means the signed-in owner is stepping down.
create function private.remove_club_owner(p_club_id uuid,p_player_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare target uuid;begin
 -- One change at a time per club, so two owners cannot remove each other.
 perform 1 from public.clubs where id=p_club_id for update;
 if auth.uid() is null or not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_player_id is null then target:=auth.uid();
 else select user_id into target from public.club_memberships where club_id=p_club_id and player_id=p_player_id and role='owner';end if;
 if target is null then raise exception 'This person is not an owner';end if;
 if (select count(*) from public.club_memberships where club_id=p_club_id and role='owner')<2 then raise exception 'The club needs at least one owner. Add another owner first.';end if;
 update public.club_memberships set role='player' where club_id=p_club_id and user_id=target;
 delete from private.owner_invites where club_id=p_club_id and invited_by=target;
 insert into private.role_changes(club_id,actor_id,subject_id,action) values(p_club_id,auth.uid(),target,'owner_removed');
end;$$;
revoke all on function private.set_season_captain(uuid,uuid,boolean),private.set_owner_invite(uuid,uuid,boolean),private.answer_owner_invite(uuid,boolean),private.remove_club_owner(uuid,uuid) from public,anon,authenticated;
grant execute on function private.set_season_captain(uuid,uuid,boolean),private.set_owner_invite(uuid,uuid,boolean),private.answer_owner_invite(uuid,boolean),private.remove_club_owner(uuid,uuid) to authenticated;
create function public.set_season_captain(p_season_id uuid,p_player_id uuid,p_captain boolean) returns void language sql set search_path='' as $$select private.set_season_captain(p_season_id,p_player_id,p_captain);$$;
create function public.set_owner_invite(p_club_id uuid,p_player_id uuid,p_invited boolean) returns void language sql set search_path='' as $$select private.set_owner_invite(p_club_id,p_player_id,p_invited);$$;
create function public.answer_owner_invite(p_club_id uuid,p_accept boolean) returns void language sql set search_path='' as $$select private.answer_owner_invite(p_club_id,p_accept);$$;
create function public.remove_club_owner(p_club_id uuid,p_player_id uuid) returns void language sql set search_path='' as $$select private.remove_club_owner(p_club_id,p_player_id);$$;
revoke all on function public.set_season_captain(uuid,uuid,boolean),public.set_owner_invite(uuid,uuid,boolean),public.answer_owner_invite(uuid,boolean),public.remove_club_owner(uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_season_captain(uuid,uuid,boolean),public.set_owner_invite(uuid,uuid,boolean),public.answer_owner_invite(uuid,boolean),public.remove_club_owner(uuid,uuid) to authenticated;

-- Season work: the season always comes from the saved match or season.
CREATE OR REPLACE FUNCTION private.add_match_guest(p_match_id uuid, p_expected_revision integer, p_player_id uuid DEFAULT NULL::uuid, p_player jsonb DEFAULT NULL::jsonb, p_allow_same_name boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches; person public.players; display_name text; new_revision integer; added integer;
begin
  if auth.uid() is null then raise exception 'Captain access required' using errcode='42501';end if;
  select * into strict m from public.matches where id=p_match_id for update;
  if not private.can_manage_season(m.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
  if m.revision is distinct from p_expected_revision then raise exception 'Match changed; reload before adding a guest' using errcode='40001';end if;
  if m.status='cancelled' then raise exception 'Cannot add a guest to a cancelled fixture';end if;
  if (p_player_id is null)=(p_player is null) then raise exception 'Choose an existing player or create a new player';end if;
  if p_player_id is not null then
    select * into person from public.players where id=p_player_id and club_id=m.club_id;
    if not found then raise exception 'Player not found in this club';end if;
  else
    if jsonb_typeof(p_player) is distinct from 'object' or jsonb_typeof(p_player->'name') is distinct from 'string' then raise exception 'Enter a player name';end if;
    display_name:=regexp_replace(btrim(p_player->>'name'),'\s+',' ','g');
    if length(display_name) not between 1 and 100 or coalesce(p_player->>'number','')!~'^(0|[1-9][0-9]?)$'
      or coalesce(p_player->>'position','') not in ('Forward','Midfielder','Defender','Goalkeeper') then raise exception 'Enter a name, position and jersey number from 0 to 99';end if;
    -- Serialize identical-name creates across fixtures, without treating names
    -- as unique identities. Explicitly distinct same-name people are allowed.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(m.club_id::text||lower(display_name),0));
    if not coalesce(p_allow_same_name,false) and exists(select 1 from public.players p where p.club_id=m.club_id and lower(regexp_replace(btrim(p.name),'\s+',' ','g'))=lower(display_name)) then
      raise exception 'A player with this name already exists. Select them from the directory, or confirm this is a different person.' using errcode='23505';
    end if;
    insert into public.players(club_id,name,number,position,secondary_position,initials,is_public)
    values(m.club_id,display_name,(p_player->>'number')::integer,p_player->>'position',p_player->>'secondaryPosition',upper(left(display_name,1)||case when position(' ' in display_name)>0 then left(regexp_replace(display_name,'^.* ',''),1) else '' end),false)
    returning * into person;
  end if;
  if exists(select 1 from public.season_roster where club_id=m.club_id and season_id=m.season_id and player_id=person.id) then raise exception 'This player is already on the season roster';end if;
  if (select count(*) from private.match_guests where match_id=m.id)>=100 and not exists(select 1 from private.match_guests where match_id=m.id and player_id=person.id) then raise exception 'This game has reached its guest limit';end if;
  insert into private.match_guests(club_id,match_id,player_id,added_by) values(m.club_id,m.id,person.id,auth.uid()) on conflict do nothing;
  get diagnostics added=row_count;
  new_revision:=m.revision;
  if added>0 then
    update public.matches set revision=revision+1 where id=m.id returning revision into new_revision;
    update public.match_drafts set base_revision=new_revision,payload=jsonb_set(payload,'{baseRevision}',to_jsonb(new_revision)),updated_at=now()
    where match_id=m.id and editor_id=auth.uid() and base_revision=m.revision;
  end if;
  return jsonb_build_object('matchId',m.id,'revision',new_revision,'action','add','player',jsonb_build_object('id',person.id,'name',person.name,'number',person.number,'position',person.position,'secondaryPosition',person.secondary_position,'initials',person.initials,'hometown',person.hometown,'bio',person.bio,'isPublic',person.is_public));
end;$function$;

CREATE OR REPLACE FUNCTION private.remove_match_guest(p_match_id uuid, p_expected_revision integer, p_player_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;person public.players;new_revision integer;removed integer;before_value jsonb;after_value jsonb;
begin
  if auth.uid() is null then raise exception 'Captain access required' using errcode='42501';end if;
  select * into strict m from public.matches where id=p_match_id for update;
  if not private.can_manage_season(m.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
  if m.revision is distinct from p_expected_revision then raise exception 'Match changed; reload before removing a guest' using errcode='40001';end if;
  select * into strict person from public.players where id=p_player_id and club_id=m.club_id;
  if exists(select 1 from public.match_player_stats where match_id=m.id and player_id=person.id and (appeared or goals>0 or coalesce(assists,0)>0))
    or exists(select 1 from public.match_drafts d,jsonb_array_elements(d.payload->'stats') s where d.match_id=m.id and s->>'playerId'=person.id::text and ((s->>'appeared')::boolean or (s->>'goals')::integer>0 or coalesce((s->>'assists')::integer,0)>0))
    or exists(select 1 from private.match_lineups l where l.match_id=m.id and (private.lineup_has_player(l.draft_payload,person.id) or private.lineup_has_player(l.published_payload,person.id)))
    or exists(select 1 from private.lineup_posts p where p.match_id=m.id and private.lineup_has_player(p.payload,person.id)) then
    raise exception 'This guest is used in recorded stats or a saved lineup. Keep them in this game history, or clear current entries before removing them.';
  end if;
  delete from private.match_guests where match_id=m.id and player_id=person.id;
  get diagnostics removed=row_count;
  new_revision:=m.revision;
  if removed>0 then
    select value->'result' into before_value from jsonb_array_elements(public.club_snapshot(m.club_id,true)->'matches') where value->>'id'=m.id::text;
    delete from public.match_player_stats where match_id=m.id and player_id=person.id;
    if found and before_value is not null then
      select value->'result' into after_value from jsonb_array_elements(public.club_snapshot(m.club_id,true)->'matches') where value->>'id'=m.id::text;
      insert into public.result_history(club_id,match_id,editor_id,before_value,after_value) values(m.club_id,m.id,auth.uid(),before_value,after_value);
    end if;
    update public.matches set revision=revision+1 where id=m.id returning revision into new_revision;
    update public.match_drafts d set base_revision=new_revision,payload=jsonb_set(jsonb_set(d.payload,'{baseRevision}',to_jsonb(new_revision)),'{stats}',coalesce((select jsonb_agg(s) from jsonb_array_elements(d.payload->'stats') s where s->>'playerId'<>person.id::text),'[]'::jsonb)),updated_at=now()
    where match_id=m.id and editor_id=auth.uid() and base_revision=m.revision;
  end if;
  return jsonb_build_object('matchId',m.id,'revision',new_revision,'action','remove','player',jsonb_build_object('id',person.id,'name',person.name,'number',person.number,'position',person.position,'secondaryPosition',person.secondary_position,'initials',person.initials,'hometown',person.hometown,'bio',person.bio,'isPublic',person.is_public));
end;$function$;

CREATE OR REPLACE FUNCTION private.save_match_story(p_match_id uuid, p_expected_match_revision integer, p_expected_revision integer, p_recap text, p_pick uuid, p_poll_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches%rowtype;
  result_basis text;
  current_revision integer;
  clean_recap text := regexp_replace(coalesce(p_recap, ''), '^\s+|\s+$', '', 'g');
begin
  select * into m from public.matches where id = p_match_id for update;
  if not found or not private.can_manage_season(m.season_id) then raise exception 'Captain access required'; end if;

  select basis into result_basis from public.match_results where match_id = m.id and published;
  if m.removed_at is not null or m.status <> 'completed' or result_basis is null then
    raise exception 'Publish the match result before adding a recap';
  end if;
  select revision into current_revision from private.match_recaps where match_id = m.id;
  if m.revision is distinct from p_expected_match_revision
    or coalesce(current_revision, 0) is distinct from p_expected_revision then
    raise exception 'The result or recap changed. Reload the match to see the latest version.';
  end if;
  if char_length(clean_recap) > 600 then raise exception 'Keep the recap to 600 characters'; end if;
  if p_poll_status is null or p_poll_status not in ('off', 'open', 'closed') then
    raise exception 'Choose a valid poll status';
  end if;
  if result_basis = 'forfeit' and (p_pick is not null or p_poll_status <> 'off') then
    raise exception 'MVP awards require a played match';
  end if;
  if p_pick is not null and not exists (
    select 1 from private.match_mvp_candidates(m.id) where id = p_pick
  ) then raise exception 'Choose a player with recorded attendance'; end if;
  if p_poll_status = 'open' and not exists (select 1 from private.match_mvp_candidates(m.id)) then
    raise exception 'Record attendance to open voting';
  end if;

  insert into private.match_recaps (match_id, club_id, recap, captain_pick_id, poll_status, revision)
  values (m.id, m.club_id, clean_recap, p_pick, p_poll_status, coalesce(current_revision, 0) + 1)
  on conflict (match_id) do update set recap = excluded.recap, captain_pick_id = excluded.captain_pick_id,
    poll_status = excluded.poll_status, revision = excluded.revision;

  return private.match_story(m.id);
end;
$function$;

CREATE OR REPLACE FUNCTION private.set_fixture_removed(p_match_id uuid, p_expected_revision integer, p_removed boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;begin
 select * into strict m from public.matches where id=p_match_id for update;
 if auth.uid() is null or not private.can_manage_season(m.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 if m.revision is distinct from p_expected_revision then raise exception 'Fixture changed; reload before removing or restoring' using errcode='40001';end if;
 if p_removed is null then raise exception 'Choose a removal action';end if;
 if not p_removed and m.feed_source is null then raise exception 'Only feed fixtures can be restored';end if;
 if (m.removed_at is not null)=p_removed then return;end if;
 -- Visibility-only changes preserve current saved drafts. Source changes while
 -- archived still leave genuinely stale drafts protected by revision checks.
 if p_removed then
  update public.match_drafts set base_revision=m.revision+1,payload=jsonb_set(payload,'{baseRevision}',to_jsonb(m.revision+1)),updated_at=now() where match_id=m.id and base_revision=m.revision;
 end if;
 update public.matches set removed_at=case when p_removed then now() end,removed_by=case when p_removed then auth.uid() end,revision=revision+1 where id=m.id;
 if not p_removed then
  update public.match_drafts set base_revision=m.revision+1,payload=jsonb_set(payload,'{baseRevision}',to_jsonb(m.revision+1)),updated_at=now() where match_id=m.id and base_revision=m.revision;
 end if;
end;$function$;

CREATE OR REPLACE FUNCTION public.save_match_lineup(p_match_id uuid, p_expected_revision integer, p_payload jsonb, p_publish boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  current_lineup private.match_lineups;
begin
  select * into strict m from public.matches where id = p_match_id for update;
  if not private.can_manage_season(m.season_id) then
    raise exception 'Captain access required' using errcode = '42501';
  end if;
  select * into current_lineup from private.match_lineups where match_id = m.id for update;
  if coalesce(current_lineup.revision, 0) is distinct from p_expected_revision then
    raise exception 'The lineup changed. Reload before saving.' using errcode = '40001';
  end if;
  if p_publish is null then raise exception 'Invalid lineup'; end if;
  perform private.validate_fixture_lineup(m.id, p_payload, p_publish);

  insert into private.match_lineups(club_id, match_id, published_payload, draft_payload, revision, published_at)
  values (
    m.club_id, m.id, case when p_publish then p_payload end,
    case when not p_publish then p_payload end, 1, case when p_publish then now() end
  )
  on conflict (match_id) do update set
    published_payload = case when p_publish then p_payload else match_lineups.published_payload end,
    draft_payload = case when p_publish then null else p_payload end,
    revision = match_lineups.revision + 1,
    published_at = case when p_publish then now() else match_lineups.published_at end,
    updated_at = now();
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_match_result(p_match_id uuid, p_expected_revision integer, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;current_result public.match_results; before_snapshot jsonb; publish boolean;begin
 select * into strict m from public.matches where id=p_match_id for update;
 if not private.can_manage_season(m.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 if m.revision is distinct from p_expected_revision then raise exception 'Match changed; reload before saving' using errcode='40001';end if;
 -- Older clients may edit player stats without knowing about match decisions.
 select * into current_result from public.match_results where match_id=m.id;
 if not p_payload ? 'decision' then p_payload:=p_payload||jsonb_build_object('decision',coalesce(current_result.decision,'regulation'));end if;
 if not p_payload ? 'penaltyOutcome' then p_payload:=p_payload||jsonb_build_object('penaltyOutcome',case when p_payload->>'decision'='penalties' then current_result.penalty_outcome end);end if;
 publish:=coalesce((p_payload->>'published')::boolean,false);
 perform public.validate_result_payload(p_match_id,p_payload,publish);
 if not publish then
  insert into public.match_drafts(club_id,match_id,editor_id,payload,base_revision) values(m.club_id,m.id,auth.uid(),p_payload,m.revision)
  on conflict(match_id,editor_id) do update set payload=excluded.payload,base_revision=excluded.base_revision,updated_at=now();return;
 end if;
 select jsonb_build_object('result',to_jsonb(r),'stats',coalesce((select jsonb_agg(to_jsonb(ps)) from public.match_player_stats ps where ps.match_id=m.id),'[]'::jsonb)) into before_snapshot from public.match_results r where r.match_id=m.id;
 insert into public.match_results(match_id,club_id,home,away,on_field_home,on_field_away,basis,reason,attendance,scorers,assists,own_goals,published,editor_id,decision,penalty_outcome)
 values(m.id,m.club_id,(p_payload->>'home')::int,(p_payload->>'away')::int,(p_payload->>'onFieldHome')::int,(p_payload->>'onFieldAway')::int,p_payload->>'basis',p_payload->>'reason',p_payload->>'attendance',p_payload->>'scorers',p_payload->>'assists',(p_payload->>'ownGoals')::int,true,auth.uid(),p_payload->>'decision',p_payload->>'penaltyOutcome')
 on conflict(match_id) do update set home=excluded.home,away=excluded.away,on_field_home=excluded.on_field_home,on_field_away=excluded.on_field_away,basis=excluded.basis,reason=excluded.reason,attendance=excluded.attendance,scorers=excluded.scorers,assists=excluded.assists,own_goals=excluded.own_goals,published=true,editor_id=auth.uid(),decision=excluded.decision,penalty_outcome=excluded.penalty_outcome,updated_at=now();
 delete from public.match_player_stats where match_id=m.id;
 insert into public.match_player_stats(club_id,match_id,player_id,appeared,goals,assists)
 select m.club_id,m.id,(s->>'playerId')::uuid,(s->>'appeared')::boolean,(s->>'goals')::integer,(s->>'assists')::integer from jsonb_array_elements(p_payload->'stats') s;
 update public.matches set status='completed',revision=revision+1 where id=m.id;
 insert into public.result_history(club_id,match_id,editor_id,before_value,after_value) values(m.club_id,m.id,auth.uid(),before_snapshot,p_payload);
 delete from public.match_drafts where match_id=m.id and editor_id=auth.uid();
end;$function$;

CREATE OR REPLACE FUNCTION public.unshare_match_lineup(p_match_id uuid, p_expected_revision integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;l private.match_lineups;begin
 select * into strict m from public.matches where id=p_match_id for update;
 if not private.can_manage_season(m.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 select * into strict l from private.match_lineups where match_id=m.id for update;
 if l.revision is distinct from p_expected_revision then raise exception 'The lineup changed. Reload before saving.' using errcode='40001';end if;
 update private.match_lineups set draft_payload=coalesce(draft_payload,published_payload),published_payload=null,published_at=null,revision=revision+1,updated_at=now() where match_id=m.id;
end;$function$;

CREATE OR REPLACE FUNCTION public.use_league_fixture(p_match_id uuid, p_expected_revision integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.matches;g jsonb;begin
 select * into strict m from public.matches where id=p_match_id for update;
 if not private.can_manage_season(m.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 if m.revision is distinct from p_expected_revision then raise exception 'Fixture changed' using errcode='40001';end if;
 select snapshot into strict g from private.league_games where match_id=m.id;
 update public.matches set opponent=g->>'opponent',opponent_code=g->>'opponentCode',color='#657293',kickoff=(g->>'kickoff')::timestamptz,venue=g->>'venue',round=(g->>'round')::int,home=(g->>'home')::boolean,status=case when exists(select 1 from public.match_results where match_id=m.id and published) then 'completed' else g->>'status' end,revision=revision+1 where id=m.id;
 -- Metadata trigger marks captain edits; explicitly relinquish ownership afterwards.
 update public.matches set league_fixture_override=false where id=m.id;
end;$function$;

CREATE OR REPLACE FUNCTION private.configure_manual_standings(p_season_id uuid, p_expected_revision integer, p_enabled boolean, p_team_names jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.seasons;team text;begin
 select * into strict s from public.seasons where id=p_season_id for update;
 if not private.can_manage_season(s.id) then raise exception 'Captain access required' using errcode='42501';end if;
 if s.settings_revision is distinct from p_expected_revision then raise exception 'Season settings changed. Reload before saving.' using errcode='40001';end if;
 if exists(select 1 from private.league_sources where season_id=s.id) then raise exception 'LeagueApps standings are managed by the feed';end if;
 if p_enabled is null or jsonb_typeof(p_team_names) is distinct from 'array' or jsonb_array_length(p_team_names)>99 then raise exception 'Enter valid team names';end if;
 insert into private.season_teams(club_id,season_id,name,is_ours) values(s.club_id,s.id,s.team_name,true) on conflict do nothing;
 for team in select btrim(value) from jsonb_array_elements_text(p_team_names) loop
  if length(team) not between 1 and 100 then raise exception 'Each team name must contain 1 to 100 characters';end if;
  if lower(team)=lower(btrim(s.team_name)) then raise exception 'Our team is already included';end if;
  if not exists(select 1 from private.season_teams where season_id=s.id and lower(btrim(name))=lower(team)) then insert into private.season_teams(club_id,season_id,name) values(s.club_id,s.id,team);end if;
 end loop;
 if (select count(*) from private.season_teams where season_id=s.id)>100 then raise exception 'A season supports up to 100 league teams';end if;
 if p_enabled and (select count(*) from private.season_teams where season_id=s.id)<2 then raise exception 'Add the other league teams before enabling standings';end if;
 update public.seasons set manual_standings=p_enabled,settings_revision=settings_revision+1 where id=s.id;
end;$function$;

CREATE OR REPLACE FUNCTION private.set_season_complete(p_season_id uuid, p_expected_revision integer, p_completed boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.seasons;position integer;begin
 select * into strict s from public.seasons where id=p_season_id for update;
 if not private.can_manage_season(s.id) then raise exception 'Captain access required' using errcode='42501';end if;
 if s.completion_revision is distinct from p_expected_revision then raise exception 'Season changed; reload before saving' using errcode='40001';end if;
 if p_completed is null then raise exception 'Choose a season status';end if;
 if s.completed=p_completed then return;end if;
 if p_completed and s.manual_standings then
  select (v->>'position')::integer into position from jsonb_array_elements(private.manual_standings(s.id)) v join private.season_teams t on t.id=(v->>'teamId')::uuid where t.is_ours and (v->>'played')::integer>0;
 elsif p_completed then
  select (row.value->>'position')::integer into position from private.league_sources src cross join lateral jsonb_array_elements(src.standings) row(value)
  where src.club_id=s.club_id and src.season_id=s.id and row.value->>'teamId'=src.team_id and row.value->>'position' ~ '^[1-9][0-9]*$' limit 1;
 end if;
 update public.seasons set completed=p_completed,completed_at=case when p_completed then now() end,final_position=position,completion_revision=completion_revision+1 where id=s.id;
end;$function$;

CREATE OR REPLACE FUNCTION private.update_season_details(p_season_id uuid, p_expected_revision integer, p_details jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
<<season_details>>
declare
 s public.seasons;
 label text := btrim(coalesce(p_details->>'name', ''));
 competition text := btrim(coalesce(p_details->>'competition', ''));
 team text := btrim(coalesce(p_details->>'teamName', ''));
 location text := btrim(coalesce(p_details->>'location', ''));
 website text := btrim(coalesce(p_details->>'leagueWebsite', ''));
 zone text := coalesce(p_details->>'timeZone', '');
 format text := btrim(coalesce(p_details->>'format', ''));
 term text := coalesce(p_details->>'term', '');
 year integer := (p_details->>'year')::integer;
begin
 select * into strict s from public.seasons where id = p_season_id for update;
 if auth.uid() is null or not private.can_manage_season(s.id) then
  raise exception 'Captain access required' using errcode = '42501';
 end if;
 if s.settings_revision is distinct from p_expected_revision then
  raise exception 'Season details changed. Reload before saving.' using errcode = '40001';
 end if;
 if jsonb_typeof(p_details) is distinct from 'object' or year is null or year not between 1900 and 2100
  or term not in ('Winter','Spring','Summer','Fall')
  or length(competition) not between 1 and 150 or length(team) not between 1 and 100
  or length(format) not between 1 and 60 or length(location) > 150
  or length(website) > 500 or (website <> '' and website !~ '^https?://[^/[:space:]@]+(/[^[:space:]]*)?$') then
  raise exception 'Enter valid season, league and team details';
 end if;
 if not exists (select 1 from pg_catalog.pg_timezone_names where name = zone) then
  raise exception 'Choose a valid IANA time zone';
 end if;
 if label = '' then label := term || ' ' || year::text; end if;
 if length(label) not between 1 and 180 then raise exception 'Season labels support up to 180 characters'; end if;
 if exists (select 1 from private.season_teams where season_id = s.id and not is_ours and lower(btrim(name)) = lower(team)) then
  raise exception 'Another league team already uses that team name';
 end if;
 if zone is distinct from s.source_timezone and exists (
  select 1 from private.league_runs where season_id = s.id and state = 'running'
 ) then raise exception 'Wait for the current league refresh to finish before changing time zone'; end if;
 update public.seasons set name = label, competition = season_details.competition,
  team_name = team, location = season_details.location, league_website = website,
  source_timezone = zone, format = season_details.format, year = season_details.year,
  term = season_details.term, settings_revision = settings_revision + 1 where id = s.id;
 update private.league_sources set time_zone = zone where season_id = s.id;
 update private.season_teams set name = team where season_id = s.id and is_ours;
end; $function$;

CREATE OR REPLACE FUNCTION private.write_manual_league_result(p_season_id uuid, p_expected_revision integer, p_result jsonb, p_remove boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.seasons;r private.manual_league_results;rid uuid:=(p_result->>'id')::uuid;h uuid:=(p_result->>'homeTeamId')::uuid;a uuid:=(p_result->>'awayTeamId')::uuid;begin
 select * into strict s from public.seasons where id=p_season_id for update;
 if not private.can_manage_season(s.id) then raise exception 'Captain access required' using errcode='42501';end if;
 if exists(select 1 from private.league_sources where season_id=s.id) then raise exception 'Use the LeagueApps standings for this season';end if;
 select * into r from private.manual_league_results where id=rid for update;
 if found and (r.season_id<>s.id or r.club_id<>s.club_id) then raise exception 'Season mismatch' using errcode='42501';end if;
 if p_expected_revision is null or coalesce(r.revision,0)<>p_expected_revision then raise exception 'League result changed. Reload before saving.' using errcode='40001';end if;
 if p_remove then
  if r.id is null then raise exception 'League result was already removed';end if;
  delete from private.manual_league_results where id=r.id;return rid;
 end if;
 if not s.manual_standings then raise exception 'Enable manual standings before adding league results';end if;
 if rid is null or h is null or a is null or h=a then raise exception 'Choose two different league teams';end if;
 if (select count(*) from private.season_teams where season_id=s.id and id in (h,a) and not is_ours)<>2 then raise exception 'Choose two other teams from this season. Enter our team’s games through Fixtures and Results.';end if;
 insert into private.manual_league_results(id,club_id,season_id,home_team_id,away_team_id,home,away,played_on,decision,penalty_outcome,revision)
 values(rid,s.club_id,s.id,h,a,(p_result->>'home')::integer,(p_result->>'away')::integer,nullif(p_result->>'playedOn','')::date,coalesce(p_result->>'decision','regulation'),nullif(p_result->>'penaltyOutcome',''),coalesce(r.revision,0)+1)
 on conflict(id) do update set home_team_id=excluded.home_team_id,away_team_id=excluded.away_team_id,home=excluded.home,away=excluded.away,played_on=excluded.played_on,decision=excluded.decision,penalty_outcome=excluded.penalty_outcome,revision=excluded.revision,updated_at=now();
 return rid;
end;$function$;

CREATE OR REPLACE FUNCTION private.preview_season_player_removal(p_season_id uuid, p_player_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.seasons;
begin
  select * into s from public.seasons where id = p_season_id;
  if auth.uid() is null or s.id is null or not private.can_manage_season(s.id) then
    raise exception 'Captain access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.season_roster where season_id = s.id and player_id = p_player_id) then
    raise exception 'This player is no longer on this season’s roster. Reload the roster.' using errcode = '40001';
  end if;
  return private.season_player_record(s.id, p_player_id);
end;
$function$;

CREATE OR REPLACE FUNCTION private.remove_season_player(p_season_id uuid, p_player_id uuid, p_expected jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.seasons;
  m public.matches;
  before_value jsonb;
  own public.match_player_stats;
  had_stats boolean;
  touched boolean;
  posts uuid[];
begin
  select * into s from public.seasons where id = p_season_id for no key update;
  if auth.uid() is null or s.id is null or not private.can_manage_season(s.id) then
    raise exception 'Captain access required' using errcode = '42501';
  end if;
  -- Same lock order as season deletion: season, feed, then every match. Match
  -- locks hold back results, lineups, RSVPs and votes until this finishes.
  perform 1 from private.league_sources where season_id = s.id for update;
  perform 1 from public.matches where season_id = s.id order by id for update;
  perform 1 from public.season_roster where season_id = s.id and player_id = p_player_id for update;
  if not found then
    raise exception 'This player is no longer on this season’s roster. Reload the roster.' using errcode = '40001';
  end if;
  if private.season_player_record(s.id, p_player_id) is distinct from p_expected then
    raise exception 'This player’s season record changed. Review it again before removing them.' using errcode = '40001';
  end if;

  for m in select * from public.matches where season_id = s.id order by id loop
    -- Removed fixtures can be restored later, so clear them too. Lift the
    -- removal marker for the guards; it is put back below in this transaction.
    if m.removed_at is not null then
      update public.matches set removed_at = null, removed_by = null where id = m.id;
    end if;
    touched := false;

    select * into own from public.match_player_stats where match_id = m.id and player_id = p_player_id;
    had_stats := found;
    if had_stats then
      select jsonb_build_object('result', to_jsonb(r), 'stats', (
        select jsonb_agg(to_jsonb(ps)) from public.match_player_stats ps where ps.match_id = m.id
      )) into before_value from public.match_results r where r.match_id = m.id;
      delete from public.match_player_stats where match_id = m.id and player_id = p_player_id;
      update public.match_results set
        attendance = case when attendance = 'complete' and own.appeared then 'partial' else attendance end,
        scorers = case when scorers = 'complete' and own.goals > 0 then 'partial' else scorers end,
        assists = case when assists = 'complete' and own.assists > 0 then 'partial' else assists end,
        updated_at = now()
      where match_id = m.id;
      -- The private correction history keeps the earlier numbers.
      insert into public.result_history(club_id, match_id, editor_id, before_value, after_value)
      select m.club_id, m.id, auth.uid(), before_value, jsonb_build_object('result', to_jsonb(r), 'stats', coalesce((
        select jsonb_agg(to_jsonb(ps)) from public.match_player_stats ps where ps.match_id = m.id
      ), '[]'::jsonb)) from public.match_results r where r.match_id = m.id;
      touched := true;
    end if;

    delete from private.match_guests where match_id = m.id and player_id = p_player_id;
    touched := touched or found;
    update public.match_drafts set payload = private.result_draft_without_player(payload, p_player_id), updated_at = now()
    where match_id = m.id and jsonb_typeof(payload->'stats') = 'array'
      and payload->'stats' @> jsonb_build_array(jsonb_build_object('playerId', p_player_id::text));
    touched := touched or found;

    delete from private.match_rsvps where match_id = m.id and player_id = p_player_id;

    -- Editing a shared lineup normally records a new official post. This is a
    -- correction, so amend the existing posts and drop that extra one.
    select coalesce(array_agg(id), array[]::uuid[]) into posts from private.lineup_posts where match_id = m.id;
    update private.match_lineups set
      published_payload = private.lineup_without_player(published_payload, p_player_id),
      draft_payload = private.lineup_without_player(draft_payload, p_player_id),
      revision = revision + 1
    where match_id = m.id and (private.lineup_has_player(published_payload, p_player_id)
      or private.lineup_has_player(draft_payload, p_player_id));
    delete from private.lineup_posts where match_id = m.id and id <> all(posts);
    update private.lineup_posts set payload = private.lineup_without_player(payload, p_player_id)
    where match_id = m.id and private.lineup_has_player(payload, p_player_id);

    delete from private.match_mvp_votes where match_id = m.id and p_player_id in (player_id, voter_id);
    update private.match_recaps set captain_pick_id = null, revision = revision + 1
    where match_id = m.id and captain_pick_id = p_player_id;

    if touched then
      update public.match_drafts set base_revision = m.revision + 1,
        payload = jsonb_set(payload, '{baseRevision}', to_jsonb(m.revision + 1))
      where match_id = m.id and base_revision = m.revision;
    end if;
    if touched or m.removed_at is not null then
      update public.matches set removed_at = m.removed_at, removed_by = m.removed_by,
        revision = m.revision + case when touched then 1 else 0 end
      where id = m.id;
    end if;
  end loop;

  delete from public.season_roster where season_id = s.id and player_id = p_player_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.manual_league_results(p_season_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid;begin
 select club_id into c from public.seasons where id=p_season_id;
 if c is null or not private.can_manage_season(p_season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'seasonId',season_id,'homeTeamId',home_team_id,'awayTeamId',away_team_id,'home',home,'away',away,'playedOn',played_on,'decision',decision,'penaltyOutcome',penalty_outcome,'revision',revision) order by played_on desc nulls last,id) from private.manual_league_results where season_id=p_season_id),'[]'::jsonb);
end;$function$;

CREATE OR REPLACE FUNCTION private.request_season_sync(p_club_id uuid, p_season_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not private.can_manage_season(p_season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 perform private.dispatch_league_sync(p_club_id,p_season_id);
end;$function$;

CREATE OR REPLACE FUNCTION private.protect_league_fixture()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is not null and private.can_manage_season(new.season_id) and exists(select 1 from private.league_games where match_id=new.id) and
 (row(new.opponent,new.opponent_code,new.color,new.kickoff,new.venue,new.round,new.home) is distinct from row(old.opponent,old.opponent_code,old.color,old.kickoff,old.venue,old.round,old.home) or (new.status is distinct from old.status and new.status in ('scheduled','postponed','cancelled'))) then
  new.league_fixture_override:=true;
 end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION private.record_official_lineup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare author text;begin
 if new.published_payload is null then
  delete from private.lineup_posts where match_id=new.match_id and kind='official';
 elsif tg_op='INSERT' or new.published_at is distinct from old.published_at or new.published_payload is distinct from old.published_payload then
  if auth.uid() is null or not private.can_manage_match(new.match_id) then raise exception 'Captain access required' using errcode='42501';end if;
  select p.name into author from public.club_memberships cm join public.players p on p.id=cm.player_id and p.club_id=cm.club_id where cm.club_id=new.club_id and cm.user_id=auth.uid();
  insert into private.lineup_posts(club_id,match_id,kind,payload,author_id,author_name) values(new.club_id,new.match_id,'official',new.published_payload,auth.uid(),coalesce(author,'Captain'));
 end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION public.save_fixture(p_club_id uuid, p_fixture jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare fixture_id uuid:=coalesce(nullif(p_fixture->>'id','')::uuid,gen_random_uuid());current_match public.matches;begin
 if coalesce(p_fixture->>'status','') not in ('scheduled','postponed','cancelled','completed') then raise exception 'Invalid fixture status';end if;
 if p_fixture ? 'playoffRound' and p_fixture->'playoffRound'<>'null'::jsonb and (jsonb_typeof(p_fixture->'playoffRound') is distinct from 'string' or p_fixture->>'playoffRound' not in ('playoffs','quarterfinals','semifinals','finals')) then raise exception 'Invalid playoff round';end if;
 select * into current_match from public.matches where id=fixture_id for update;
 if found then
  if current_match.club_id<>p_club_id then raise exception 'Club mismatch' using errcode='42501';end if;
  if not private.can_manage_season(current_match.season_id) then raise exception 'Captain access required' using errcode='42501';end if;
  if current_match.revision<>coalesce((p_fixture->>'revision')::integer,-1) then raise exception 'Fixture changed' using errcode='40001';end if;
  if exists(select 1 from public.match_results where match_id=fixture_id and published) and (current_match.season_id<>(p_fixture->>'seasonId')::uuid or p_fixture->>'status'<>'completed') then raise exception 'A published result keeps its season and completed status';end if;
  update public.matches set opponent=btrim(p_fixture->>'opponent'),opponent_code=p_fixture->>'opponentCode',color=p_fixture->>'color',kickoff=nullif(p_fixture->>'kickoff','')::timestamptz,venue=btrim(p_fixture->>'venue'),round=(p_fixture->>'round')::integer,home=(p_fixture->>'home')::boolean,status=p_fixture->>'status',playoff_round=case when p_fixture ? 'playoffRound' then p_fixture->>'playoffRound' else current_match.playoff_round end,revision=revision+1 where id=fixture_id;
  -- A classification-only edit cannot change a saved result's score or roster.
  -- Rebase only the editing captain's current draft; others stay protected.
  if p_fixture ? 'playoffRound' and current_match.playoff_round is distinct from (p_fixture->>'playoffRound')
    and row(current_match.season_id,current_match.opponent,current_match.opponent_code,current_match.color,current_match.kickoff,current_match.venue,current_match.round,current_match.home,current_match.status)
      is not distinct from row((p_fixture->>'seasonId')::uuid,btrim(p_fixture->>'opponent'),p_fixture->>'opponentCode',p_fixture->>'color',nullif(p_fixture->>'kickoff','')::timestamptz,btrim(p_fixture->>'venue'),(p_fixture->>'round')::integer,(p_fixture->>'home')::boolean,p_fixture->>'status') then
    update public.match_drafts set base_revision=current_match.revision+1,payload=jsonb_set(payload,'{baseRevision}',to_jsonb(current_match.revision+1)),updated_at=now()
    where match_id=fixture_id and editor_id=auth.uid() and base_revision=current_match.revision;
  end if;
 else
  if not private.can_manage_season((p_fixture->>'seasonId')::uuid) then raise exception 'Captain access required' using errcode='42501';end if;
  if p_fixture->>'status'='completed' then raise exception 'Publish a result to complete a new match';end if;
  insert into public.matches(id,club_id,season_id,opponent,opponent_code,color,kickoff,venue,round,home,status,playoff_round) values(fixture_id,p_club_id,(p_fixture->>'seasonId')::uuid,btrim(p_fixture->>'opponent'),p_fixture->>'opponentCode',p_fixture->>'color',nullif(p_fixture->>'kickoff','')::timestamptz,btrim(p_fixture->>'venue'),(p_fixture->>'round')::int,(p_fixture->>'home')::boolean,p_fixture->>'status',p_fixture->>'playoffRound');
 end if;
 return fixture_id;
end;$function$;

CREATE OR REPLACE FUNCTION public.save_roster_player(p_club_id uuid, p_season_id uuid, p_player jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare player_id uuid:=coalesce(nullif(p_player->>'id','')::uuid,gen_random_uuid());begin
 if not private.can_manage_season(p_season_id) then raise exception 'Captain access required' using errcode='42501';end if;
 if exists(select 1 from public.players where id=player_id and club_id<>p_club_id) then raise exception 'Club mismatch' using errcode='42501';end if;
 insert into public.players(id,club_id,name,number,position,secondary_position,initials,hometown,bio,is_public) values(player_id,p_club_id,btrim(p_player->>'name'),(p_player->>'number')::integer,p_player->>'position',p_player->>'secondaryPosition',p_player->>'initials',coalesce(p_player->>'hometown',''),coalesce(p_player->>'bio',''),coalesce((p_player->>'isPublic')::boolean,false))
 on conflict(id) do update set name=excluded.name,number=excluded.number,position=excluded.position,
  secondary_position=case
   when p_player ? 'secondaryPosition' then excluded.secondary_position
   when players.secondary_position=excluded.position then null
   else players.secondary_position end,
  initials=excluded.initials,hometown=excluded.hometown,bio=excluded.bio,
  is_public=case when p_player ? 'isPublic' then excluded.is_public else players.is_public end
  where public.players.club_id=p_club_id;
 if not found then raise exception 'Club mismatch' using errcode='42501';end if;
 insert into public.season_roster(club_id,season_id,player_id) values(p_club_id,p_season_id,player_id) on conflict do nothing;
 if p_player ? 'captainDetails' then
  perform private.save_player_details(p_club_id,player_id,(p_player->'captainDetails'->>'revision')::integer,(p_player->'captainDetails')||case when p_player ? 'preferredPositions' then jsonb_build_object('preferredPositions',p_player->'preferredPositions') else '{}'::jsonb end);
 end if;
 return player_id;
end;$function$;

-- Owner-only work.
CREATE OR REPLACE FUNCTION private.create_club_season(p_club_id uuid, p_input jsonb, p_preview_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare sid uuid:=(p_input->>'id')::uuid;fingerprint text:=md5(p_input::text||coalesce(p_preview_id::text,''));existing public.seasons;pv private.season_import_previews;team text;opponent text;player uuid;job uuid;is_manual boolean;begin
 if not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 if sid is null then raise exception 'Missing season request ID';end if;
 if octet_length(p_input::text)>50000 or length(coalesce(p_input->>'name',''))>150 then raise exception 'Season details are too long';end if;
 select * into existing from public.seasons where id=sid for update;
 if found then
  if existing.club_id=p_club_id and existing.creation_hash=fingerprint then return sid;end if;
  raise exception 'This season request already exists. Reload seasons.';
 end if;
 if coalesce(p_input->>'source','') not in ('manual','leagueapps') or coalesce(p_input->>'term','') not in ('Winter','Spring','Summer','Fall') or (p_input->>'year')::integer not between 1900 and 2100 then raise exception 'Choose a season, year and source';end if;
 if p_input->>'year' is null then raise exception 'Enter the season year';end if;
 if length(btrim(coalesce(p_input->>'competition',''))) not between 1 and 150 or length(btrim(coalesce(p_input->>'location',''))) not between 1 and 150 then raise exception 'Enter the league name and location';end if;
 if length(coalesce(p_input->>'leagueWebsite',''))>500 or (coalesce(p_input->>'leagueWebsite','')<>'' and p_input->>'leagueWebsite'!~'^https?://[^/[:space:]@]+(/[^[:space:]]*)?$') then raise exception 'Enter a valid league website URL';end if;
 if not exists(select 1 from pg_timezone_names where name=p_input->>'timeZone') then raise exception 'Choose a valid league time zone';end if;
 if coalesce(p_input->>'format','') not in ('5v5','6v6','7v7','8v8','9v9','11v11') then raise exception 'Choose a playing format';end if;
 if jsonb_typeof(p_input->'rosterPlayerIds') is distinct from 'array' or jsonb_array_length(p_input->'rosterPlayerIds')>200 then raise exception 'Choose roster players';end if;
 for player in select distinct value::uuid from jsonb_array_elements_text(p_input->'rosterPlayerIds') loop
  if not exists(select 1 from public.players where id=player and club_id=p_club_id) then raise exception 'A roster player does not belong to this club' using errcode='42501';end if;
 end loop;
 is_manual:=p_input->>'source'='manual';team:=btrim(coalesce(p_input->>'teamName',''));
 if not is_manual then
  select * into pv from private.season_import_previews where id=p_preview_id and club_id=p_club_id and created_by=auth.uid() for update;
  if not found or pv.expires_at<now() or pv.consumed_by is not null then raise exception 'Import preview expired or was already used. Preview the source again.';end if;
  if pv.config->>'timeZone' is distinct from p_input->>'timeZone' then raise exception 'Time zone changed. Preview the source again.';end if;
  if exists(select 1 from private.league_sources where club_id=p_club_id and origin=pv.config->>'origin' and program_id=pv.config->>'programId' and team_id=pv.config->>'teamId') then raise exception 'This LeagueApps team is already linked to a season';end if;
  if team='' then select v->>'name' into team from jsonb_array_elements(pv.snapshot->'standings') v where v->>'teamId'=pv.config->>'teamId';end if;
 elsif p_preview_id is not null then raise exception 'Manual seasons do not use a LeagueApps preview';end if;
 if length(team) not between 1 and 100 then raise exception 'Enter this season’s team name';end if;
 if is_manual and (jsonb_typeof(p_input->'teams') is distinct from 'array' or jsonb_array_length(p_input->'teams')>99) then raise exception 'Enter league team names';end if;
 insert into public.seasons(id,club_id,name,competition,format,year,term,team_name,location,league_website,source_timezone,manual_standings,creation_hash)
 values(sid,p_club_id,coalesce(nullif(btrim(p_input->>'name'),''),(p_input->>'term')||' '||(p_input->>'year')||' · '||btrim(p_input->>'competition')),btrim(p_input->>'competition'),p_input->>'format',(p_input->>'year')::integer,p_input->>'term',team,btrim(p_input->>'location'),coalesce(p_input->>'leagueWebsite',''),p_input->>'timeZone',is_manual and coalesce((p_input->>'manualStandings')::boolean,false),fingerprint);
 if is_manual then
  insert into private.season_teams(club_id,season_id,name,is_ours) values(p_club_id,sid,team,true);
  for opponent in select btrim(value) from jsonb_array_elements_text(p_input->'teams') loop
   if length(opponent) not between 1 and 100 then raise exception 'Each league team needs a name of 100 characters or fewer';end if;
   if exists(select 1 from private.season_teams where season_id=sid and lower(btrim(name))=lower(opponent)) then raise exception 'League team names must be distinct, including our team';end if;
   insert into private.season_teams(club_id,season_id,name) values(p_club_id,sid,opponent);
  end loop;
  if coalesce((p_input->>'manualStandings')::boolean,false) and jsonb_array_length(p_input->'teams')<1 then raise exception 'Add at least one other league team to construct standings';end if;
 else
  insert into private.league_sources(club_id,season_id,program_id,team_id,team_name,origin,time_zone) values(p_club_id,sid,pv.config->>'programId',pv.config->>'teamId',(select v->>'name' from jsonb_array_elements(pv.snapshot->'standings') v where v->>'teamId'=pv.config->>'teamId'),pv.config->>'origin',pv.config->>'timeZone');
  insert into private.league_runs(club_id,season_id,state,started_at) values(p_club_id,sid,'running',now()) returning token into job;
  perform public.apply_league_sync(job,pv.snapshot);
  update private.season_import_previews set consumed_by=sid where id=pv.id;
 end if;
 insert into public.season_roster(club_id,season_id,player_id) select p_club_id,sid,value::uuid from (select distinct value from jsonb_array_elements_text(p_input->'rosterPlayerIds')) players;
 -- Captains are carried forward only when the owner asks for them by name.
 if jsonb_typeof(coalesce(p_input->'captainPlayerIds','[]'::jsonb))<>'array' then raise exception 'Choose season captains';end if;
 for player in select distinct value::uuid from jsonb_array_elements_text(coalesce(p_input->'captainPlayerIds','[]'::jsonb)) loop
  perform private.set_season_captain(sid,player,true);
 end loop;
 if coalesce((p_input->>'completed')::boolean,false) then perform private.set_season_complete(sid,0,true);end if;
 return sid;
end;$function$;

CREATE OR REPLACE FUNCTION private.delete_club_season(p_season_id uuid, p_expected_revision integer, p_confirmation text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.seasons; mids uuid[];
begin
 select * into strict s from public.seasons where id = p_season_id for no key update;
 if auth.uid() is null or not public.is_captain(s.club_id) then
  raise exception 'Owner access required' using errcode = '42501';
 end if;
 if s.settings_revision is distinct from p_expected_revision then
  raise exception 'Season details changed. Reload before deleting.' using errcode = '40001';
 end if;
 if btrim(p_confirmation) is distinct from s.name then
  raise exception 'Type the season label to confirm deletion';
 end if;
 -- Let an applying feed finish before taking the stronger season lock; its
 -- inserts may still need a foreign-key key-share lock on this season.
 perform 1 from private.league_sources where season_id = s.id for update;
 perform 1 from public.seasons where id = s.id for update;
 -- All child-write guards lock their match. Serialize them before cleanup so
 -- concurrent RSVPs, lineups or stats cannot arrive between delete statements.
 perform 1 from public.matches where season_id = s.id order by id for update;
 select coalesce(array_agg(id),array[]::uuid[]) into mids from public.matches where season_id = s.id;
 -- Removed fixtures stay invisible to other transactions. Clear their removal
 -- flags here so the normal child-write guards allow the atomic cleanup.
 update public.matches set removed_at = null, removed_by = null where season_id = s.id and removed_at is not null;
 delete from private.league_runs where season_id = s.id;
 delete from private.league_games where season_id = s.id;
 delete from private.league_changes where match_id = any(mids);
 delete from private.lineup_posts where match_id = any(mids);
 delete from private.match_lineups where match_id = any(mids);
 delete from private.match_rsvps where match_id = any(mids);
 delete from private.match_guests where match_id = any(mids);
 delete from public.match_drafts where match_id = any(mids);
 delete from public.result_history where match_id = any(mids);
 delete from public.match_player_stats where match_id = any(mids);
 delete from public.match_results where match_id = any(mids);
 delete from public.matches where season_id = s.id;
 delete from public.season_roster where season_id = s.id;
 delete from private.manual_league_results where season_id = s.id;
 delete from private.season_teams where season_id = s.id;
 delete from private.season_import_previews where consumed_by = s.id;
 delete from private.league_sources where season_id = s.id;
 delete from public.seasons where id = s.id;
 -- Player identities, details, invitations and club memberships are independent
 -- of seasons and are intentionally retained, including season-only guests.
end; $function$;

CREATE OR REPLACE FUNCTION private.stage_season_import(p_club_id uuid, p_user_id uuid, p_config jsonb, p_snapshot jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare preview_id uuid;begin
 if not exists(select 1 from public.club_memberships where club_id=p_club_id and user_id=p_user_id and role='owner') then raise exception 'Owner access required' using errcode='42501';end if;
 if coalesce(p_config->>'origin','')!~'^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?\.leagueapps\.com$' or coalesce(p_config->>'programId','')!~'^[0-9]+$' or coalesce(p_config->>'teamId','')!~'^[0-9]+$' or not exists(select 1 from pg_timezone_names where name=p_config->>'timeZone') then raise exception 'Invalid LeagueApps source';end if;
 if p_snapshot->>'programId' is distinct from p_config->>'programId' or p_snapshot->>'teamId' is distinct from p_config->>'teamId' or jsonb_typeof(p_snapshot->'games') is distinct from 'array' or jsonb_typeof(p_snapshot->'standings') is distinct from 'array' then raise exception 'Invalid preview';end if;
 if jsonb_array_length(p_snapshot->'games') not between 1 and 200 or jsonb_array_length(p_snapshot->'standings') not between 2 and 100 or not exists(select 1 from jsonb_array_elements(p_snapshot->'standings') v where v->>'teamId'=p_config->>'teamId') then raise exception 'Incomplete preview';end if;
 delete from private.season_import_previews where expires_at<now()-interval '1 day';
 insert into private.season_import_previews(club_id,created_by,config,snapshot) values(p_club_id,p_user_id,p_config,p_snapshot) returning id into preview_id;
 return preview_id;
end;$function$;

CREATE OR REPLACE FUNCTION public.request_league_sync(p_club_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 perform private.dispatch_league_sync(p_club_id);
end;$function$;

CREATE OR REPLACE FUNCTION public.link_captain_profile(p_club_id uuid, p_player_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 perform 1 from public.players where club_id=p_club_id and id=p_player_id for update;
 if not found then raise exception 'Player does not belong to this club';end if;
 if exists(select 1 from public.club_memberships where club_id=p_club_id and player_id=p_player_id and user_id<>auth.uid()) then raise exception 'That profile already belongs to another account';end if;
 update public.club_memberships set player_id=p_player_id where club_id=p_club_id and user_id=auth.uid();
end;$function$;

CREATE OR REPLACE FUNCTION public.revoke_player_access(p_club_id uuid, p_player_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not public.is_captain(p_club_id) then raise exception 'Owner access required' using errcode='42501';end if;
 perform 1 from public.players where club_id=p_club_id and id=p_player_id for update;
 if not found then raise exception 'Player does not belong to this club';end if;
 if exists(select 1 from public.club_memberships where club_id=p_club_id and player_id=p_player_id and role='owner') then raise exception 'This person is an owner. Remove their owner role first.';end if;
 delete from private.player_invites where club_id=p_club_id and player_id=p_player_id;
 insert into private.role_changes(club_id,actor_id,subject_id,action)
  select club_id,auth.uid(),user_id,'access_removed' from public.club_memberships where club_id=p_club_id and player_id=p_player_id;
 delete from public.club_memberships where club_id=p_club_id and player_id=p_player_id and role='player';
end;$function$;

CREATE OR REPLACE FUNCTION public.accept_verified_captain_invite()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.email_confirmed_at is not null and new.email is not null then
  with accepted as (
   delete from public.pending_captain_invites where email=lower(btrim(new.email)) returning club_id
  ) insert into public.club_memberships(club_id,user_id,role)
    select club_id,new.id,'owner' from accepted
    on conflict(club_id,user_id) do update set role='owner';
 end if;
 return new;
end;$function$;

-- Invitations: captains reach only players in seasons they captain.
CREATE OR REPLACE FUNCTION public.cancel_player_invite(p_club_id uuid, p_player_id uuid, p_generation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not private.can_manage_player(p_club_id,p_player_id) then raise exception 'Captain access required' using errcode='42501';end if;
 delete from private.player_invites where club_id=p_club_id and player_id=p_player_id and generation=p_generation;
end;$function$;

CREATE OR REPLACE FUNCTION public.prepare_player_invite(p_club_id uuid, p_player_id uuid, p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare mail text:=lower(btrim(p_email));account auth.users;g uuid;begin
 if not private.can_manage_player(p_club_id,p_player_id) then raise exception 'Captain access required' using errcode='42501';end if;
 perform 1 from public.players where id=p_player_id and club_id=p_club_id for update;
 if not found then raise exception 'Player does not belong to this club';end if;
 if mail is null or length(mail)>254 or mail!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid player email';end if;
 select * into account from auth.users where lower(btrim(email))=mail;
 if exists(select 1 from public.club_memberships where club_id=p_club_id and player_id=p_player_id and user_id is distinct from account.id) then raise exception 'This player already has an account. Revoke its access before assigning another email.';end if;
 if exists(select 1 from public.club_memberships where club_id=p_club_id and user_id=account.id and player_id is not null and player_id<>p_player_id) then raise exception 'That account is linked to another player';end if;
 if exists(select 1 from private.player_invites where club_id=p_club_id and email=mail and player_id<>p_player_id) then raise exception 'That email already has an invitation for another player';end if;
 insert into private.player_invites(club_id,player_id,email,created_by) values(p_club_id,p_player_id,mail,auth.uid())
 on conflict(club_id,player_id) do update set email=excluded.email,generation=gen_random_uuid(),expires_at=now()+interval '7 days',created_at=now(),created_by=auth.uid() returning generation into g;
 -- A sign-in link is only for someone who has never signed in. Existing
 -- accounts use their own password reset, so no captain can act as them.
 return jsonb_build_object('generation',g,'type',case
  when account.id is null then 'invite'
  when account.email_confirmed_at is null and not exists(select 1 from public.club_memberships where user_id=account.id) then 'recovery'
  else 'existing' end);
end;$function$;

CREATE OR REPLACE FUNCTION public.get_player_accounts(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not private.captains_any_season(p_club_id) then raise exception 'Captain access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('playerId',p.id,'status',case when m.user_id is not null then 'active' when i.expires_at>now() then 'invited' when i.player_id is not null then 'expired' else 'unlinked' end,'email',coalesce(u.email,i.email),'role',case m.role when 'owner' then 'captain' else m.role end,'owner',coalesce(m.role='owner',false),'ownerInvited',exists(select 1 from private.owner_invites oi where oi.club_id=p.club_id and oi.user_id=m.user_id),'captainSeasonIds',coalesce((select jsonb_agg(sc.season_id) from private.season_captains sc where sc.club_id=p.club_id and sc.user_id=m.user_id),'[]'::jsonb),'expiresAt',i.expires_at) order by p.number,p.name) from public.players p left join public.club_memberships m on m.club_id=p.club_id and m.player_id=p.id left join auth.users u on u.id=m.user_id left join private.player_invites i on i.club_id=p.club_id and i.player_id=p.id where p.club_id=p_club_id and private.can_manage_player(p_club_id,p.id)),'[]'::jsonb);
end;$function$;

-- Reads: private matchday data is filtered by season on the server.
CREATE OR REPLACE FUNCTION private.get_lineup_posts(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not private.is_team_member(p_club_id) then raise exception 'Team membership required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'matchId',match_id,'kind',kind,'payload',payload,'authorName',author_name,'createdAt',created_at,'canDelete',kind='suggestion' and (coalesce(author_id=auth.uid(),false) or private.can_manage_match(match_id))) order by created_at desc,id desc) from private.lineup_posts where club_id=p_club_id and private.can_view_match(match_id) and exists(select 1 from public.matches m where m.id=match_id and m.removed_at is null)),'[]'::jsonb);
end;$function$;

CREATE OR REPLACE FUNCTION public.get_team_club(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb;begin
 if not private.is_team_member(p_club_id) then raise exception 'Team membership required' using errcode='42501';end if;
 data:=private.with_match_guests(public.get_public_club(p_club_id),p_club_id);
 return data || jsonb_build_object(
  'players',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'number',number,'position',position,'secondaryPosition',secondary_position,'initials',initials,'hometown',hometown,'bio',bio,'isPublic',is_public) order by number,name) from public.players where club_id=p_club_id),'[]'::jsonb),
  'roster',coalesce((select jsonb_agg(jsonb_build_object('seasonId',season_id,'playerId',player_id)) from public.season_roster where club_id=p_club_id),'[]'::jsonb),
  'rsvps',coalesce((select jsonb_agg(jsonb_build_object('matchId',r.match_id,'playerId',r.player_id,'response',r.response,'updatedAt',r.updated_at,'needsConfirmation',r.kickoff_at_response is distinct from m.kickoff)) from private.match_rsvps r join public.matches m on m.id=r.match_id where r.club_id=p_club_id and m.removed_at is null and private.can_view_match(r.match_id)),'[]'::jsonb),
  'lineups',coalesce((select jsonb_agg(jsonb_build_object('matchId',match_id,'payload',case when captain then coalesce(draft_payload,published_payload) else published_payload end,'shared',published_payload is not null,'updatedAt',case when captain then updated_at else published_at end) || case when captain then jsonb_build_object('revision',revision,'hasDraft',draft_payload is not null) else '{}'::jsonb end) from (select l.*,private.can_manage_match(l.match_id) captain from private.match_lineups l where l.club_id=p_club_id) visible where private.can_view_match(match_id) and exists(select 1 from public.matches m where m.id=match_id and m.removed_at is null) and (captain or published_payload is not null)),'[]'::jsonb)
 );
end;$function$;

CREATE OR REPLACE FUNCTION private.removed_feed_fixtures(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not private.captains_any_season(p_club_id) then raise exception 'Captain access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',m.id,'seasonId',m.season_id,'opponent',m.opponent,'opponentCode',m.opponent_code,'color',m.color,'kickoff',m.kickoff,'venue',m.venue,'round',m.round,'home',m.home,'status',m.status,'revision',m.revision,'playoffRound',m.playoff_round,
  'source',m.feed_source,'removedAt',m.removed_at,'feedAvailable',case when m.feed_source='leagueapps' then coalesce(g.last_seen>=src.last_success,false) end
 ) || case when r.published then jsonb_build_object('result',jsonb_build_object('home',r.home,'away',r.away,'onFieldHome',r.on_field_home,'onFieldAway',r.on_field_away,'basis',r.basis,'decision',r.decision,'penaltyOutcome',r.penalty_outcome,'reason',r.reason,'attendance',r.attendance,'scorers',r.scorers,'assists',r.assists,'ownGoals',r.own_goals,'published',true,'stats','[]'::jsonb)) else '{}'::jsonb end order by m.removed_at desc,m.id)
 from public.matches m left join public.match_results r on r.match_id=m.id left join private.league_games g on g.match_id=m.id left join private.league_sources src on src.club_id=g.club_id and src.season_id=g.season_id
 where m.club_id=p_club_id and private.can_manage_season(m.season_id) and m.removed_at is not null and m.feed_source is not null),'[]'::jsonb);
end;$function$;

CREATE OR REPLACE FUNCTION public.club_snapshot(p_club_id uuid, p_private boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare response jsonb;
begin
 if p_private and not private.captains_any_season(p_club_id) then raise exception 'Captain access required' using errcode='42501';end if;
 select jsonb_build_object(
  'seasons',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'competition',s.competition,'format',s.format,'completed',s.completed,'completedAt',s.completed_at,'finalPosition',case when s.completed and s.manual_standings then (select (v->>'position')::integer from jsonb_array_elements(private.manual_standings(s.id)) v join private.season_teams t on t.id=(v->>'teamId')::uuid where t.is_ours and (v->>'played')::integer>0) else s.final_position end,'revision',s.completion_revision,'year',s.year,'term',s.term,'teamName',s.team_name,'location',s.location,'leagueWebsite',s.league_website,'timeZone',s.source_timezone,'manualStandings',s.manual_standings,'settingsRevision',s.settings_revision,'source',case when exists(select 1 from private.league_sources ls where ls.season_id=s.id) then 'leagueapps' else 'manual' end,'leagueTeams',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'isOurs',t.is_ours) order by t.is_ours desc,t.name) from private.season_teams t where t.season_id=s.id),'[]'::jsonb)) order by s.year desc nulls last,case s.term when 'Fall' then 4 when 'Summer' then 3 when 'Spring' then 2 else 1 end desc,s.name,s.id) from public.seasons s where s.club_id=p_club_id),'[]'::jsonb),
  'players',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'number',p.number,'position',p.position,'secondaryPosition',p.secondary_position,'initials',p.initials,'hometown',p.hometown,'bio',p.bio) || case when p_private then jsonb_build_object('isPublic',p.is_public) else '{}'::jsonb end order by p.number) from public.players p where p.club_id=p_club_id and (p_private or p.is_public)),'[]'::jsonb),
  'roster',coalesce((select jsonb_agg(jsonb_build_object('seasonId',sr.season_id,'playerId',sr.player_id)) from public.season_roster sr join public.players p on p.id=sr.player_id where sr.club_id=p_club_id and (p_private or p.is_public)),'[]'::jsonb),
  'matches',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'seasonId',m.season_id,'opponent',m.opponent,'opponentCode',m.opponent_code,'color',m.color,'kickoff',m.kickoff,'venue',m.venue,'round',m.round,'home',m.home,'status',m.status,'revision',m.revision,'playoffRound',m.playoff_round) || case when m.feed_source is not null then jsonb_build_object('source',m.feed_source) else '{}'::jsonb end || case when r.published then jsonb_build_object('result',jsonb_build_object('home',r.home,'away',r.away,'onFieldHome',r.on_field_home,'onFieldAway',r.on_field_away,'decision',r.decision,'penaltyOutcome',r.penalty_outcome,'basis',r.basis,'reason',r.reason,'attendance',r.attendance,'scorers',r.scorers,'assists',r.assists,'ownGoals',r.own_goals,'published',true,'updatedAt',r.updated_at,'stats',coalesce((select jsonb_agg(jsonb_build_object('playerId',ps.player_id,'appeared',ps.appeared,'goals',ps.goals,'assists',ps.assists)) from public.match_player_stats ps join public.players p on p.id=ps.player_id where ps.match_id=m.id and (p_private or p.is_public)),'[]'::jsonb))) else '{}'::jsonb end order by m.round) from public.matches m left join public.match_results r on r.match_id=m.id where m.club_id=p_club_id and m.removed_at is null),'[]'::jsonb)
 ) into response;
 return response;
end;$function$;

CREATE OR REPLACE FUNCTION private.league_club_snapshot(p_club_id uuid, p_private boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb;src private.league_sources;begin
 data:=public.club_snapshot(p_club_id,p_private);
 data:=jsonb_set(data,'{matches}',coalesce((select jsonb_agg(a.value || case when l.match_id is null then '{}'::jsonb else jsonb_build_object('source','leagueapps','externalId',l.external_id,'fixtureOverride',m.league_fixture_override,'resultSource',case when r.editor_id is null then 'leagueapps' else 'captain' end) || case when p_private and private.can_manage_season(m.season_id) then jsonb_build_object('leagueScore',l.snapshot->'score','needsReview',l.needs_review) else '{}'::jsonb end end order by (a.value->>'round')::int) from jsonb_array_elements(data->'matches') a left join private.league_games l on l.match_id=(a.value->>'id')::uuid left join public.matches m on m.id=l.match_id left join public.match_results r on r.match_id=l.match_id),'[]'::jsonb));
 return data || jsonb_build_object('leagues',coalesce((select jsonb_agg(private.season_connection(id) order by year desc nulls last,case term when 'Fall' then 4 when 'Summer' then 3 when 'Spring' then 2 else 1 end desc,name,id) filter(where private.season_connection(id) is not null) from public.seasons where club_id=p_club_id),'[]'::jsonb),
 'league',(select private.season_connection(id) from public.seasons where club_id=p_club_id and private.season_connection(id) is not null order by year desc nulls last,case term when 'Fall' then 4 when 'Summer' then 3 when 'Spring' then 2 else 1 end desc,name,id limit 1));
end;$function$;

CREATE OR REPLACE FUNCTION private.match_story(p_match_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  match_club uuid;
  match_revision integer;
  result_basis text;
  story private.match_recaps%rowtype;
  response jsonb;
  captain boolean;
  voter uuid;
  can_vote boolean;
  captain_pick jsonb;
  candidates jsonb;
  own_vote uuid;
  tally jsonb;
begin
  select m.club_id, m.revision, r.basis into match_club, match_revision, result_basis
  from public.matches m
  join public.match_results r on (r.match_id, r.club_id) = (m.id, m.club_id)
  where m.id = p_match_id and m.removed_at is null and m.status = 'completed' and r.published;

  if not found then return jsonb_build_object('recap', ''); end if;

  select * into story from private.match_recaps where match_id = p_match_id;
  response := jsonb_build_object('recap', coalesce(story.recap, ''));
  if not private.is_team_member(match_club) then return response; end if;

  captain := private.can_manage_match(p_match_id);
  if captain then
    response := response || jsonb_build_object('editor', jsonb_build_object(
      'revision', coalesce(story.revision, 0), 'matchRevision', match_revision
    ));
  end if;
  if result_basis = 'forfeit' then return response; end if;

  story.poll_status := coalesce(story.poll_status, 'off');
  select player_id into voter from public.club_memberships
  where club_id = match_club and user_id = auth.uid();

  can_vote := story.poll_status = 'open' and private.match_player_eligible(p_match_id, voter);
  select to_jsonb(p) into captain_pick
  from private.match_mvp_candidates(p_match_id) p where p.id = story.captain_pick_id;

  if can_vote or captain then
    select jsonb_agg(to_jsonb(p) order by p.name, p.id) into candidates
    from private.match_mvp_candidates(p_match_id) p;
  end if;

  if story.poll_status in ('open', 'closed') then
    select v.player_id into own_vote
    from private.match_mvp_votes v
    join private.match_mvp_candidates(p_match_id) p on p.id = v.player_id
    where v.match_id = p_match_id and v.voter_id = voter
      and private.match_player_eligible(p_match_id, v.voter_id);
  end if;

  if story.poll_status = 'closed' then
    select jsonb_agg(to_jsonb(t) order by t.votes desc, t.name, t.id) into tally
    from (
      select p.id, p.name, count(*)::integer as votes
      from private.match_mvp_votes v
      join private.match_mvp_candidates(p_match_id) p on p.id = v.player_id
      where v.match_id = p_match_id and private.match_player_eligible(p_match_id, v.voter_id)
      group by p.id, p.name
    ) t;
  end if;

  return response || jsonb_build_object('awards', jsonb_build_object(
    'captainPick', captain_pick, 'pollStatus', story.poll_status,
    'candidates', coalesce(candidates, '[]'::jsonb), 'canVote', can_vote,
    'myVote', own_vote, 'tally', coalesce(tally, '[]'::jsonb)
  ));
end;
$function$;

CREATE OR REPLACE FUNCTION private.post_lineup_suggestion(p_match_id uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  post_id uuid;
  author text;
begin
  select * into strict m from public.matches where id = p_match_id for update;
  if auth.uid() is null or not private.can_view_match(m.id) then
    raise exception 'Team membership required' using errcode = '42501';
  end if;
  perform private.validate_suggested_lineup(p_match_id, p_payload);
  select p.name into author from public.club_memberships cm
  join public.players p on p.id = cm.player_id and p.club_id = cm.club_id
  where cm.club_id = m.club_id and cm.user_id = auth.uid();
  insert into private.lineup_posts(club_id, match_id, kind, payload, author_id, author_name)
  values (
    m.club_id, m.id, 'suggestion',
    jsonb_build_object(
      'formation', p_payload->'formation',
      'starters', p_payload->'starters',
      'bench', p_payload->'bench',
      'benchPositions', coalesce(p_payload->'benchPositions', '{}'::jsonb),
      'firstNamesOnly', coalesce(p_payload->'firstNamesOnly', 'false'::jsonb),
      'hideNumbers', coalesce(p_payload->'hideNumbers', 'false'::jsonb)
    ) || case when p_payload ? 'slotPositions'
      then jsonb_build_object('slotPositions', p_payload->'slotPositions')
      else '{}'::jsonb end || case when p_payload ? 'pitchOffsets'
      then jsonb_build_object('pitchOffsets', p_payload->'pitchOffsets')
      else '{}'::jsonb end,
    auth.uid(), coalesce(author, case when private.can_manage_season(m.season_id) then 'Captain' else 'Team member' end)
  ) returning id into post_id;
  return post_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.delete_lineup_suggestion(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p private.lineup_posts;begin
 select * into strict p from private.lineup_posts where id=p_post_id for update;
 if auth.uid() is null or not private.is_team_member(p.club_id) or p.kind<>'suggestion' or (p.author_id is distinct from auth.uid() and not private.can_manage_match(p.match_id)) then raise exception 'You cannot remove this lineup' using errcode='42501';end if;
 delete from private.lineup_posts where id=p.id;
end;$function$;

-- Contact details: any captain can read them, but edits follow the season.
CREATE OR REPLACE FUNCTION private.with_player_details(p_club_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if not private.captains_any_season(p_club_id) then raise exception 'Captain access required' using errcode='42501';end if;
 return jsonb_set(p_data,'{players}',coalesce((select jsonb_agg(p.value||private.player_profile_details(p_club_id,(p.value->>'id')::uuid,true) order by p.ordinality) from jsonb_array_elements(p_data->'players') with ordinality p),'[]'::jsonb));
end;$function$;

CREATE OR REPLACE FUNCTION private.player_profile_details(p_club_id uuid, p_player_id uuid, p_captain boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d private.player_details;begin
 if auth.uid() is null or not private.is_team_member(p_club_id) or (p_captain and not private.captains_any_season(p_club_id)) then
  raise exception 'Team access required' using errcode='42501';
 end if;
 select * into d from private.player_details where club_id=p_club_id and player_id=p_player_id;
 return jsonb_build_object('preferredPositions',coalesce(to_jsonb(d.preferred_positions),'[]'::jsonb))
  || coalesce((
    select jsonb_build_object('position',p.position,'secondaryPosition',p.secondary_position)
    from public.players p where p.id=p_player_id and p.club_id=p_club_id
  ), '{}'::jsonb)
  || case when p_captain then jsonb_build_object('captainDetails',jsonb_build_object('email',coalesce(d.email,''),'phone',coalesce(d.phone,''),'relationshipNote',coalesce(d.relationship_note,''),'revision',coalesce(d.revision,0))) else '{}'::jsonb end;
end;$function$;

CREATE OR REPLACE FUNCTION private.player_directory(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.is_team_member(p_club_id) then raise exception 'Team membership required' using errcode='42501';end if;
  return coalesce((select jsonb_agg((jsonb_build_object(
    'id',p.id,'name',p.name,'number',p.number,'position',p.position,'secondaryPosition',p.secondary_position,'initials',p.initials,
    'hometown',p.hometown,'bio',p.bio,'isPublic',p.is_public,
    'rosterSeasonIds',coalesce((select jsonb_agg(sr.season_id) from public.season_roster sr where sr.club_id=p_club_id and sr.player_id=p.id),'[]'::jsonb),
    'guestGames',(select count(*) from private.match_guests g join public.matches m on m.id=g.match_id where g.club_id=p_club_id and g.player_id=p.id and m.removed_at is null),
    'appearances',(select count(*) from public.match_player_stats ps join public.matches m on m.id=ps.match_id join public.match_results r on r.match_id=m.id where ps.club_id=p_club_id and ps.player_id=p.id and ps.appeared and m.status='completed' and r.published and m.removed_at is null)
  )||private.player_profile_details(p_club_id,p.id,private.captains_any_season(p_club_id))||jsonb_build_object('canEdit',private.can_manage_player(p_club_id,p.id))) order by lower(p.name),p.id) from public.players p where p.club_id=p_club_id),'[]'::jsonb);
end;$function$;

CREATE OR REPLACE FUNCTION private.save_player_details(p_club_id uuid, p_player_id uuid, p_expected_revision integer, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d private.player_details;mail text;tel text;note text;positions text[];begin
 if not private.can_manage_player(p_club_id,p_player_id) then raise exception 'You can edit details only for players in seasons you captain' using errcode='42501';end if;
 perform 1 from public.players where club_id=p_club_id and id=p_player_id for update;
 if not found then raise exception 'Player does not belong to this club' using errcode='42501';end if;
 select * into d from private.player_details where club_id=p_club_id and player_id=p_player_id for update;
 if p_expected_revision is null or p_expected_revision<>coalesce(d.revision,0) then raise exception 'Player details changed. Reload the player and try again.' using errcode='40001';end if;
 if p_details is null or jsonb_typeof(p_details)<>'object' then raise exception 'Invalid player details';end if;
 if exists(select 1 from jsonb_each(p_details) e where e.key in ('email','phone','relationshipNote') and jsonb_typeof(e.value)<>'string') then raise exception 'Contact details must be text';end if;
 mail:=case when p_details ? 'email' then lower(btrim(p_details->>'email')) else coalesce(d.email,'') end;
 tel:=case when p_details ? 'phone' then btrim(p_details->>'phone') else coalesce(d.phone,'') end;
 note:=case when p_details ? 'relationshipNote' then btrim(p_details->>'relationshipNote') else coalesce(d.relationship_note,'') end;
 if length(mail)>254 or (mail<>'' and mail!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then raise exception 'Enter a valid contact email';end if;
 if length(tel)>50 then raise exception 'Phone must be 50 characters or fewer';end if;
 if length(note)>2000 then raise exception 'Captain note must be 2000 characters or fewer';end if;
 positions:=coalesce(d.preferred_positions,'{}');
 if p_details ? 'preferredPositions' then
  if jsonb_typeof(p_details->'preferredPositions')<>'array' or jsonb_array_length(p_details->'preferredPositions')>cardinality(private.detailed_position_names()) then raise exception 'Choose valid preferred positions';end if;
  if exists(select 1 from jsonb_array_elements(p_details->'preferredPositions') v where jsonb_typeof(v)<>'string') then raise exception 'Choose valid preferred positions';end if;
  select coalesce(array_agg(distinct v order by v),'{}') into positions from jsonb_array_elements_text(p_details->'preferredPositions') v;
  if not positions <@ private.detailed_position_names() then raise exception 'Choose valid preferred positions';end if;
 end if;
 if p_details ? 'isPublic' and jsonb_typeof(p_details->'isPublic') is distinct from 'boolean' then
  raise exception 'Choose a valid profile visibility';
 end if;
 if p_details ? 'position' or p_details ? 'secondaryPosition' or p_details ? 'isPublic' then
  update public.players p
  set position=case when p_details ? 'position' then p_details->>'position' else p.position end,
      secondary_position=case
        when p_details ? 'secondaryPosition' then p_details->>'secondaryPosition'
        when p_details->>'position'=p.secondary_position then null
        else p.secondary_position end,
      is_public=coalesce((p_details->>'isPublic')::boolean,p.is_public)
  where p.id=p_player_id and p.club_id=p_club_id;
 end if;
 insert into private.player_details(club_id,player_id,email,phone,relationship_note,preferred_positions,revision)
 values(p_club_id,p_player_id,mail,tel,note,positions,coalesce(d.revision,0)+1)
 on conflict(player_id) do update set email=excluded.email,phone=excluded.phone,relationship_note=excluded.relationship_note,preferred_positions=excluded.preferred_positions,revision=excluded.revision,updated_at=now();
 return private.player_profile_details(p_club_id,p_player_id,true)
   || jsonb_build_object('isPublic', (
     select p.is_public from public.players p where p.id=p_player_id and p.club_id=p_club_id
   ));
end;$function$;

CREATE OR REPLACE FUNCTION private.my_player_profile(p_club_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare profile jsonb;
begin
  select jsonb_build_object(
    'id', p.id, 'name', p.name, 'initials', p.initials,
    'number', p.number, 'position', p.position, 'secondaryPosition', p.secondary_position,
    'isPublic', p.is_public, 'bio', p.bio, 'hometown', p.hometown,
    'preferredPositions', coalesce(d.preferred_positions, '{}'::text[]),
    'email', coalesce(d.email, ''), 'phone', coalesce(d.phone, ''),
    'shareEmail', coalesce(d.share_email, false), 'sharePhone', coalesce(d.share_phone, false),
    'photo', replace(encode(a.jpeg, 'base64'), E'\n', ''),
    'version', md5(jsonb_build_array(p.id, coalesce(d.revision, 0), p.bio, p.hometown, p.is_public)::text)
  ) into profile
  from public.club_memberships m
  join public.players p on p.id = m.player_id and p.club_id = m.club_id
  left join private.player_details d on d.player_id = p.id and d.club_id = p.club_id
  left join private.player_portraits a on a.player_id = p.id and a.club_id = p.club_id
  where m.club_id = p_club_id and m.user_id = auth.uid() and m.role in ('owner', 'player');
  if not found then
    raise exception 'Link a player profile to your team account first' using errcode = '42501';
  end if;
  return profile;
end;
$function$;

CREATE OR REPLACE FUNCTION private.save_my_player_profile(p_club_id uuid, p_expected_version text, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  player public.players;
  details private.player_details;
  new_bio text;
  new_hometown text;
  new_email text;
  new_phone text;
  positions text[];
  photo bytea;
begin
  -- Lock the player first, as captain and invitation workflows do, then
  -- recheck the linked membership before writing any player data.
  select p.* into player
  from public.players p
  join public.club_memberships m on m.player_id = p.id and m.club_id = p.club_id
  where m.club_id = p_club_id and m.user_id = auth.uid() and m.role in ('owner', 'player')
  for update of p;
  if not found then
    raise exception 'Link a player profile to your team account first' using errcode = '42501';
  end if;
  perform 1 from public.club_memberships
  where club_id = p_club_id and user_id = auth.uid() and player_id = player.id
    and role in ('owner', 'player') for share;
  if not found then raise exception 'Team access required' using errcode = '42501'; end if;

  select * into details from private.player_details
  where club_id = p_club_id and player_id = player.id for update;
  if p_expected_version is distinct from md5(jsonb_build_array(
    player.id, coalesce(details.revision, 0), player.bio, player.hometown, player.is_public
  )::text) then
    raise exception 'Your profile changed. Reload it before saving.' using errcode = '40001';
  end if;

  if jsonb_typeof(p_changes) is distinct from 'object'
    or p_changes - array['bio','hometown','email','phone','preferredPositions','shareEmail','sharePhone','photo','isPublic'] <> '{}'::jsonb
    or (p_changes ? 'isPublic' and jsonb_typeof(p_changes->'isPublic') is distinct from 'boolean')
    or jsonb_typeof(p_changes->'bio') is distinct from 'string'
    or jsonb_typeof(p_changes->'hometown') is distinct from 'string'
    or jsonb_typeof(p_changes->'email') is distinct from 'string'
    or jsonb_typeof(p_changes->'phone') is distinct from 'string'
    or jsonb_typeof(p_changes->'shareEmail') is distinct from 'boolean'
    or jsonb_typeof(p_changes->'sharePhone') is distinct from 'boolean'
    or jsonb_typeof(p_changes->'preferredPositions') is distinct from 'array' then
    raise exception 'Invalid profile details';
  end if;
  new_bio := btrim(p_changes->>'bio');
  new_hometown := btrim(p_changes->>'hometown');
  new_email := lower(btrim(p_changes->>'email'));
  new_phone := btrim(p_changes->>'phone');
  if length(new_bio) > 600 and new_bio <> player.bio then
    raise exception 'Bio must be 600 characters or fewer';
  end if;
  if length(new_hometown) > 100 and new_hometown <> player.hometown then
    raise exception 'Hometown must be 100 characters or fewer';
  end if;
  if length(new_email) > 254 or (new_email <> '' and new_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'Enter a valid contact email';
  end if;
  if length(new_phone) > 50 then raise exception 'Phone must be 50 characters or fewer'; end if;
  if jsonb_array_length(p_changes->'preferredPositions') > cardinality(private.detailed_position_names())
    or exists (select 1 from jsonb_array_elements(p_changes->'preferredPositions') v where jsonb_typeof(v) <> 'string') then
    raise exception 'Choose valid preferred positions';
  end if;
  select coalesce(array_agg(distinct v order by v), '{}') into positions
  from jsonb_array_elements_text(p_changes->'preferredPositions') v;
  if not positions <@ private.detailed_position_names() then raise exception 'Choose valid preferred positions'; end if;

  if p_changes ? 'photo' and p_changes->'photo' <> 'null'::jsonb then
    if jsonb_typeof(p_changes->'photo') <> 'string' or length(p_changes->>'photo') > 102400
      or (p_changes->>'photo') !~ '^[A-Za-z0-9+/]+={0,2}$' then
      raise exception 'Choose a valid profile photo';
    end if;
    photo := decode(p_changes->>'photo', 'base64');
    if octet_length(photo) not between 5 and 76800
      or substring(photo from 1 for 3) <> decode('ffd8ff', 'hex')
      or substring(photo from octet_length(photo) - 1 for 2) <> decode('ffd9', 'hex') then
      raise exception 'Choose a valid profile photo';
    end if;
  end if;

  update public.players set bio = new_bio, hometown = new_hometown,
    is_public = coalesce((p_changes->>'isPublic')::boolean, player.is_public)
  where id = player.id and club_id = p_club_id;
  insert into private.player_details(club_id, player_id, email, phone, preferred_positions, revision)
  values (p_club_id, player.id, new_email, new_phone, positions, coalesce(details.revision, 0) + 1)
  on conflict (player_id) do update set
    email = excluded.email, phone = excluded.phone, preferred_positions = excluded.preferred_positions,
    revision = excluded.revision, updated_at = now();
  update private.player_details set
    share_email = new_email <> '' and (p_changes->>'shareEmail')::boolean,
    share_phone = new_phone <> '' and (p_changes->>'sharePhone')::boolean
  where club_id = p_club_id and player_id = player.id;

  if p_changes ? 'photo' then
    if photo is null then
      delete from private.player_portraits where club_id = p_club_id and player_id = player.id;
    else
      insert into private.player_portraits(club_id, player_id, jpeg)
      values (p_club_id, player.id, photo)
      on conflict (player_id) do update set jpeg = excluded.jpeg;
    end if;
  end if;
  return private.my_player_profile(p_club_id);
end;
$function$;
