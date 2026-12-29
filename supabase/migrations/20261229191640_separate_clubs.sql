-- Separates clubs before a second one joins: a club stays private until its
-- owner publishes it, and nobody joins a club without accepting its invitation.
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Existing clubs already have public sites. New ones start private.
alter table public.clubs add column published boolean not null default false;
update public.clubs set published=true;

create function private.can_read_club(p_club_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.clubs where id=p_club_id and published) or private.is_team_member(p_club_id);
$$;
revoke all on function private.can_read_club(uuid) from public,anon,authenticated;
grant execute on function private.can_read_club(uuid) to anon,authenticated;

-- PT404 makes the API answer "not found", the same as for a club that doesn't exist.
create or replace function public.get_public_club(p_club_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.can_read_club(p_club_id) then raise exception 'Club not found' using errcode='PT404';end if;
 return private.league_club_snapshot(p_club_id,false);
end;$$;
create or replace function public.get_season_stats(p_club_id uuid,p_season_id uuid) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if not private.can_read_club(p_club_id) then raise exception 'Club not found' using errcode='PT404';end if;
 return private.season_stats(p_club_id,p_season_id);
end;$$;
create or replace function public.get_archive_stats(p_club_id uuid,p_season_ids uuid[]) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if not private.can_read_club(p_club_id) then raise exception 'Club not found' using errcode='PT404';end if;
 return private.archive_season_stats(p_club_id,p_season_ids);
end;$$;
-- A match in a private club looks the same as a match without a story.
create function private.can_read_match_club(p_match_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.matches where id=p_match_id and private.can_read_club(club_id));
$$;
revoke all on function private.can_read_match_club(uuid) from public,anon,authenticated;
grant execute on function private.can_read_match_club(uuid) to anon,authenticated;
create or replace function public.get_match_story(p_match_id uuid) returns jsonb language sql stable set search_path='' as $$
 select case when private.can_read_match_club(p_match_id) then private.match_story(p_match_id) else jsonb_build_object('recap','') end;
$$;

-- The same rule for the published columns that visitors can read directly.
create policy readable_club on public.matches as restrictive for select to anon,authenticated using(private.can_read_club(club_id));
create policy readable_club on public.match_results as restrictive for select to anon,authenticated using(private.can_read_club(club_id));
create policy readable_club on public.match_player_stats as restrictive for select to anon,authenticated using(private.can_read_club(club_id));
create policy readable_club on public.players as restrictive for select to anon,authenticated using(private.can_read_club(club_id));

-- Invitations wait for an answer. Only the verified owner of the invited
-- mailbox sees them, whichever club's page they are on.
create function private.my_player_invites() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('clubId',i.club_id,'clubName',c.name,'playerName',p.name,'invitedBy',inviter.name,'generation',i.generation) order by c.name,i.created_at),'[]'::jsonb)
 from auth.users u
 join private.player_invites i on i.email=lower(btrim(u.email)) and i.expires_at>now()
 join public.clubs c on c.id=i.club_id
 join public.players p on p.id=i.player_id and p.club_id=i.club_id
 left join public.club_memberships m on m.club_id=i.club_id and m.user_id=i.created_by
 left join public.players inviter on inviter.id=m.player_id and inviter.club_id=i.club_id
 where u.id=auth.uid() and u.email_confirmed_at is not null;
$$;
revoke all on function private.my_player_invites() from public,anon,authenticated;

create function private.answer_player_invite(p_club_id uuid,p_generation uuid,p_accept boolean) returns void language plpgsql security definer set search_path='' as $$
declare mail text;target uuid;begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 if p_accept is null then raise exception 'Choose whether to accept this invitation';end if;
 select lower(btrim(email)) into mail from auth.users where id=auth.uid() and email_confirmed_at is not null;
 select player_id into target from private.player_invites where club_id=p_club_id and generation=p_generation and email=mail;
 -- Match the captain's lock order: player, then invitation.
 perform 1 from public.players where id=target and club_id=p_club_id for update;
 perform 1 from private.player_invites where club_id=p_club_id and player_id=target and generation=p_generation and email=mail and expires_at>now() for update;
 if not found then raise exception 'This invitation has expired or was withdrawn. Ask your captain for a new one.';end if;
 if p_accept then
  if exists(select 1 from public.club_memberships where club_id=p_club_id and ((player_id=target and user_id<>auth.uid()) or (user_id=auth.uid() and player_id<>target))) then
   raise exception 'This invitation doesn’t match your account. Ask your captain to check it.';
  end if;
  insert into public.club_memberships(club_id,user_id,role,player_id) values(p_club_id,auth.uid(),'player',target)
  on conflict(club_id,user_id) do update set player_id=excluded.player_id;
 end if;
 delete from private.player_invites where club_id=p_club_id and player_id=target;
end;$$;
create function public.answer_player_invite(p_club_id uuid,p_generation uuid,p_accept boolean) returns void language sql set search_path='' as $$select private.answer_player_invite(p_club_id,p_generation,p_accept);$$;
revoke all on function private.answer_player_invite(uuid,uuid,boolean),public.answer_player_invite(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function private.answer_player_invite(uuid,uuid,boolean),public.answer_player_invite(uuid,uuid,boolean) to authenticated;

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
  'invitations',private.my_player_invites());
end;$$;
drop function private.accept_player_invites(uuid);

-- Adds the club name for the invitation email.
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
 -- Someone who has never signed in is emailed a link, which proves the address
 -- is theirs. Existing accounts sign in as usual. Captains never get a sign-in link.
 return jsonb_build_object('generation',g,'clubName',(select name from public.clubs where id=p_club_id),
  -- Lets the invitation email name this club when an unused account already exists.
  'accountId',case when account.email_confirmed_at is null then account.id end,'type',case
  when account.id is null then 'invite'
  when account.email_confirmed_at is null and not exists(select 1 from public.club_memberships where user_id=account.id) then 'recovery'
  else 'existing' end);
end;$function$;
