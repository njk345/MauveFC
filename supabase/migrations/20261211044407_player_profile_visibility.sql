set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Visibility belongs to the club player identity, including guest appearances.
-- Every public projection already uses players.is_public. Bind the edit
-- version to that value and to the selected membership's player ID.
create or replace function private.my_player_profile(p_club_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
  where m.club_id = p_club_id and m.user_id = auth.uid() and m.role in ('captain', 'player');
  if not found then
    raise exception 'Link a player profile to your team account first' using errcode = '42501';
  end if;
  return profile;
end;
$$;

create or replace function private.save_my_player_profile(
  p_club_id uuid, p_expected_version text, p_changes jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
  where m.club_id = p_club_id and m.user_id = auth.uid() and m.role in ('captain', 'player')
  for update of p;
  if not found then
    raise exception 'Link a player profile to your team account first' using errcode = '42501';
  end if;
  perform 1 from public.club_memberships
  where club_id = p_club_id and user_id = auth.uid() and player_id = player.id
    and role in ('captain', 'player') for share;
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
$$;

create or replace function public.save_roster_player(p_club_id uuid,p_season_id uuid,p_player jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare player_id uuid:=coalesce(nullif(p_player->>'id','')::uuid,gen_random_uuid());begin
 if not public.is_captain(p_club_id) then raise exception 'Captain access required' using errcode='42501';end if;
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
 if p_player ? 'captainDetails' then
  perform private.save_player_details(p_club_id,player_id,(p_player->'captainDetails'->>'revision')::integer,(p_player->'captainDetails')||case when p_player ? 'preferredPositions' then jsonb_build_object('preferredPositions',p_player->'preferredPositions') else '{}'::jsonb end);
 end if;
 insert into public.season_roster(club_id,season_id,player_id) values(p_club_id,p_season_id,player_id) on conflict do nothing;return player_id;
end;$$;

create or replace function private.save_player_details(p_club_id uuid,p_player_id uuid,p_expected_revision integer,p_details jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d private.player_details;mail text;tel text;note text;positions text[];begin
 if not public.is_captain(p_club_id) then raise exception 'Captain access required' using errcode='42501';end if;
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
end;$$;
