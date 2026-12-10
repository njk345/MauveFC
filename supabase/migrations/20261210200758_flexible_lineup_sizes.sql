set local lock_timeout = '5s';

-- Slot order matches src/lib/formations.ts, including goalkeeper at index 0.
create function private.lineup_formation_positions(p_formation text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_formation
    when '1-1' then array['Goalkeeper', 'Center back', 'Striker']
    when '2-1' then array['Goalkeeper', 'Left back', 'Right back', 'Striker']
    when '1-1-1' then array['Goalkeeper', 'Center back', 'Central midfield', 'Striker']
    when '2-2' then array['Goalkeeper', 'Left back', 'Right back', 'Left striker', 'Right striker']
    when '2-1-1' then array['Goalkeeper', 'Left back', 'Right back', 'Central midfield', 'Striker']
    when '1-2-1' then array['Goalkeeper', 'Center back', 'Left midfield', 'Right midfield', 'Striker']
    when '2-2-1' then array['Goalkeeper', 'Left back', 'Right back', 'Left midfield', 'Right midfield', 'Striker']
    when '2-1-2' then array['Goalkeeper', 'Left back', 'Right back', 'Central midfield', 'Left striker', 'Right striker']
    when '3-1-1' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Central midfield', 'Striker']
    when '2-3-1' then array['Goalkeeper', 'Left back', 'Right back', 'Left midfield', 'Central midfield', 'Right midfield', 'Striker']
    when '3-2-1' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Right midfield', 'Striker']
    when '2-2-2' then array['Goalkeeper', 'Left back', 'Right back', 'Left midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '3-3-1' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Right midfield', 'Striker']
    when '3-2-2' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '2-3-2' then array['Goalkeeper', 'Left back', 'Right back', 'Left midfield', 'Central midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '3-3-2' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '3-4-1' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Central midfield', 'Right midfield', 'Striker']
    when '4-3-1' then array['Goalkeeper', 'Left back', 'Center back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Right midfield', 'Striker']
    when '4-3-2' then array['Goalkeeper', 'Left back', 'Center back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '4-4-1' then array['Goalkeeper', 'Left back', 'Center back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Central midfield', 'Right midfield', 'Striker']
    when '3-4-2' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Central midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '4-4-2' then array['Goalkeeper', 'Left back', 'Center back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Central midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '4-3-3' then array['Goalkeeper', 'Left back', 'Center back', 'Center back', 'Right back', 'Central midfield', 'Central midfield', 'Central midfield', 'Left wing', 'Striker', 'Right wing']
    when '3-5-2' then array['Goalkeeper', 'Left back', 'Center back', 'Right back', 'Left midfield', 'Central midfield', 'Central midfield', 'Central midfield', 'Right midfield', 'Left striker', 'Right striker']
    when '4-2-3-1' then array['Goalkeeper', 'Left back', 'Center back', 'Center back', 'Right back', 'Defensive midfield', 'Defensive midfield', 'Left wing', 'Attacking midfield', 'Right wing', 'Striker']
  end;
$$;
revoke all on function private.lineup_formation_positions(text) from public, anon, authenticated;

create or replace function private.lineup_slot_position(p_payload jsonb, p_index integer)
returns text language sql immutable set search_path = '' as $$
  select coalesce(
    p_payload->'slotPositions'->>(p_index::text),
    (private.lineup_formation_positions(p_payload->>'formation'))[p_index + 1]
  );
$$;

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
end;
$$;

-- The season format supplies a client default. Each sheet's formation fixes
-- its own slot count, independent of how the season may be configured later.
create function private.validate_fixture_lineup(
  p_match_id uuid, p_payload jsonb, p_complete boolean
) returns void language plpgsql set search_path = '' as $$
declare player_id uuid;
begin
  perform private.validate_lineup_sheet(p_payload);
  if exists (
    select 1 from jsonb_array_elements(p_payload->'starters') s
    where jsonb_typeof(s) not in ('string', 'null')
  ) or exists (
    select 1 from jsonb_array_elements(p_payload->'bench') s
    where jsonb_typeof(s) <> 'string'
  ) then
    raise exception 'Invalid lineup player';
  end if;
  if p_complete and (p_payload->'starters') @> '[null]'::jsonb then
    raise exception 'Choose all % starters before posting', jsonb_array_length(p_payload->'starters');
  end if;
  if (
    select count(*) <> count(distinct value::uuid)
    from jsonb_array_elements_text((p_payload->'starters') || (p_payload->'bench'))
    where value is not null
  ) then
    raise exception 'A player cannot appear twice';
  end if;
  for player_id in
    select value::uuid
    from jsonb_array_elements_text((p_payload->'starters') || (p_payload->'bench'))
    where value is not null
  loop
    if not private.match_player_eligible(p_match_id, player_id) then
      raise exception 'Player is not eligible for this fixture';
    end if;
  end loop;
end;
$$;
revoke all on function private.validate_fixture_lineup(uuid,jsonb,boolean) from public, anon, authenticated;

create or replace function private.validate_suggested_lineup(p_match_id uuid, p_payload jsonb)
returns void language sql set search_path = '' as $$
  select private.validate_fixture_lineup(p_match_id, p_payload, true);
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
      else '{}'::jsonb end,
    auth.uid(), coalesce(author, case when public.is_captain(m.club_id) then 'Captain' else 'Team member' end)
  ) returning id into post_id;
  return post_id;
end;
$$;

create or replace function public.save_match_lineup(
  p_match_id uuid, p_expected_revision integer, p_payload jsonb, p_publish boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
  current_lineup private.match_lineups;
begin
  select * into strict m from public.matches where id = p_match_id for update;
  if not public.is_captain(m.club_id) then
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
$$;
