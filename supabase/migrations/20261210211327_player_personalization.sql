set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table private.player_details
  add column share_email boolean not null default false,
  add column share_phone boolean not null default false;

-- Ordinary contact edits and re-invitations cannot share a replacement value.
create function private.reset_changed_contact_sharing() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.email is distinct from old.email then new.share_email := false; end if;
  if new.phone is distinct from old.phone then new.share_phone := false; end if;
  return new;
end;
$$;
revoke all on function private.reset_changed_contact_sharing() from public, anon, authenticated;
create trigger reset_changed_contact_sharing
  before update of email, phone on private.player_details
  for each row execute function private.reset_changed_contact_sharing();

-- Portraits are loaded individually by teammates and omitted from bulk/public
-- responses. Keep only a bounded JPEG and remove it with the player record.
create table private.player_portraits (
  club_id uuid not null,
  player_id uuid primary key,
  jpeg bytea not null check (
    octet_length(jpeg) between 5 and 76800
    and substring(jpeg from 1 for 3) = decode('ffd8ff', 'hex')
    and substring(jpeg from octet_length(jpeg) - 1 for 2) = decode('ffd9', 'hex')
  ),
  foreign key (player_id, club_id) references public.players(id, club_id) on delete cascade
);
alter table private.player_portraits enable row level security;
revoke all on private.player_portraits from public, anon, authenticated;

create function private.member_profile_extras(p_club_id uuid, p_player_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare profile jsonb;
begin
  if auth.uid() is null or not private.is_team_member(p_club_id) then
    raise exception 'Team access required' using errcode = '42501';
  end if;
  select jsonb_strip_nulls(jsonb_build_object(
    'photo', replace(encode(a.jpeg, 'base64'), E'\n', ''),
    'email', case when d.share_email then nullif(d.email, '') end,
    'phone', case when d.share_phone then nullif(d.phone, '') end
  )) into profile
  from public.players p
  left join private.player_details d on d.player_id = p.id and d.club_id = p.club_id
  left join private.player_portraits a on a.player_id = p.id and a.club_id = p.club_id
  where p.id = p_player_id and p.club_id = p_club_id;
  return coalesce(profile, '{}'::jsonb);
end;
$$;

create function private.my_player_profile(p_club_id uuid) returns jsonb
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
    'version', md5(jsonb_build_array(coalesce(d.revision, 0), p.bio, p.hometown)::text)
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

create function private.save_my_player_profile(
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
    coalesce(details.revision, 0), player.bio, player.hometown
  )::text) then
    raise exception 'Your profile changed. Reload it before saving.' using errcode = '40001';
  end if;

  if jsonb_typeof(p_changes) is distinct from 'object'
    or p_changes - array['bio','hometown','email','phone','preferredPositions','shareEmail','sharePhone','photo'] <> '{}'::jsonb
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

  update public.players set bio = new_bio, hometown = new_hometown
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

create function public.get_member_profile_extras(p_club_id uuid, p_player_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.member_profile_extras(p_club_id, p_player_id);
$$;
create function public.get_my_player_profile(p_club_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.my_player_profile(p_club_id);
$$;
create function public.save_my_player_profile(p_club_id uuid, p_expected_version text, p_changes jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.save_my_player_profile(p_club_id, p_expected_version, p_changes);
$$;

revoke all on function private.member_profile_extras(uuid, uuid), private.my_player_profile(uuid),
  private.save_my_player_profile(uuid, text, jsonb), public.get_member_profile_extras(uuid, uuid),
  public.get_my_player_profile(uuid), public.save_my_player_profile(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function private.member_profile_extras(uuid, uuid), private.my_player_profile(uuid),
  private.save_my_player_profile(uuid, text, jsonb), public.get_member_profile_extras(uuid, uuid),
  public.get_my_player_profile(uuid), public.save_my_player_profile(uuid, text, jsonb)
  to authenticated;
