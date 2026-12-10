set local lock_timeout = '5s';

-- Optional pitch offsets are stored as signed percentages from each slot.
create or replace function private.validate_lineup_sheet(p_payload jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  slot_count integer := cardinality(private.lineup_formation_positions(p_payload->>'formation'));
  entry record;
begin
  if jsonb_typeof(p_payload) is distinct from 'object'
    or slot_count is null
    or jsonb_typeof(p_payload->'starters') is distinct from 'array'
    or jsonb_typeof(p_payload->'bench') is distinct from 'array' then
    raise exception 'Choose a valid lineup formation';
  end if;
  if jsonb_array_length(p_payload->'starters') <> slot_count then
    raise exception 'This formation needs % starter slots', slot_count;
  end if;
  if jsonb_array_length(p_payload->'bench') > 100 then
    raise exception 'Choose at most 100 substitutes';
  end if;
  if p_payload ? 'hideNumbers'
    and jsonb_typeof(p_payload->'hideNumbers') is distinct from 'boolean' then
    raise exception 'Invalid jersey-number option';
  end if;
  if p_payload ? 'firstNamesOnly'
    and jsonb_typeof(p_payload->'firstNamesOnly') is distinct from 'boolean' then
    raise exception 'Invalid team-sheet name option';
  end if;

  if p_payload ? 'benchPositions' then
    if jsonb_typeof(p_payload->'benchPositions') is distinct from 'object' then
      raise exception 'Invalid substitute positions';
    end if;
    for entry in select key, value from jsonb_each(p_payload->'benchPositions') loop
      if not (p_payload->'bench' @> jsonb_build_array(entry.key))
        or jsonb_typeof(entry.value) is distinct from 'number'
        or entry.value::text !~ '^(0|[1-9][0-9]?)$' then
        raise exception 'A position substitute must be on the bench with a valid position';
      end if;
      if entry.value::text::integer >= slot_count then
        raise exception 'A position substitute must be on the bench with a valid position';
      end if;
    end loop;
  end if;

  if p_payload ? 'slotPositions' then
    if jsonb_typeof(p_payload->'slotPositions') is distinct from 'object' then
      raise exception 'Invalid position roles';
    end if;
    for entry in select key, value from jsonb_each_text(p_payload->'slotPositions') loop
      if entry.key !~ '^[1-9][0-9]?$'
        or entry.value is null
        or entry.value = 'Goalkeeper'
        or not (entry.value = any(private.detailed_position_names())) then
        raise exception 'Choose a valid outfield position for this slot';
      end if;
      if entry.key::integer >= slot_count then
        raise exception 'Choose a valid outfield position for this slot';
      end if;
    end loop;
  end if;

  if p_payload ? 'pitchOffsets' then
    if jsonb_typeof(p_payload->'pitchOffsets') is distinct from 'object' then
      raise exception 'Invalid pitch offsets';
    end if;
    for entry in select key, value from jsonb_each(p_payload->'pitchOffsets') loop
      if entry.key !~ '^(0|[1-9][0-9]?)$'
        or jsonb_typeof(entry.value) is distinct from 'object'
        or jsonb_typeof(entry.value->'x') is distinct from 'number'
        or jsonb_typeof(entry.value->'y') is distinct from 'number' then
        raise exception 'Invalid pitch offset';
      end if;
      if entry.key::integer >= slot_count
        or (entry.value->>'x')::numeric not between -100 and 100
        or (entry.value->>'y')::numeric not between -100 and 100
        or entry.value - 'x' - 'y' <> '{}'::jsonb then
        raise exception 'Invalid pitch offset';
      end if;
    end loop;
  end if;
end;
$$;

create or replace function private.post_lineup_suggestion(p_match_id uuid, p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
  post_id uuid;
  author text;
begin
  select * into strict m from public.matches where id = p_match_id for update;
  if auth.uid() is null or not private.is_team_member(m.club_id) then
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
    auth.uid(), coalesce(author, case when public.is_captain(m.club_id) then 'Captain' else 'Team member' end)
  ) returning id into post_id;
  return post_id;
end;
$$;
