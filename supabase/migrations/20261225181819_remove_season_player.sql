set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Take a player out of one season, including everything recorded for them in
-- that season. Their club profile, account and every other season are kept.
-- Official scores stay as they are, so goals can become unattributed.

create function private.lineup_without_player(p_payload jsonb, p_player_id uuid)
returns jsonb language sql immutable set search_path = '' as $$
  select case when private.lineup_has_player(p_payload, p_player_id) then
    p_payload || jsonb_build_object(
      'starters', coalesce((
        select jsonb_agg(case when s.value = to_jsonb(p_player_id::text) then 'null'::jsonb else s.value end order by s.ordinality)
        from jsonb_array_elements(p_payload->'starters') with ordinality s
      ), '[]'::jsonb),
      'bench', coalesce((
        select jsonb_agg(b.value order by b.ordinality)
        from jsonb_array_elements(p_payload->'bench') with ordinality b
        where b.value <> to_jsonb(p_player_id::text)
      ), '[]'::jsonb)
    ) || case when p_payload ? 'benchPositions'
      then jsonb_build_object('benchPositions', (p_payload->'benchPositions') - p_player_id::text)
      else '{}'::jsonb end
  else p_payload end
$$;

-- A record cannot stay "complete" once one of its contributors is gone.
create function private.result_draft_without_player(p_payload jsonb, p_player_id uuid)
returns jsonb language sql immutable set search_path = '' as $$
  select p_payload
    || jsonb_build_object('stats', coalesce((
      select jsonb_agg(s.value order by s.ordinality)
      from jsonb_array_elements(p_payload->'stats') with ordinality s
      where s.value->>'playerId' <> p_player_id::text
    ), '[]'::jsonb))
    || case when p_payload->>'attendance' = 'complete' and own.appeared then '{"attendance":"partial"}'::jsonb else '{}'::jsonb end
    || case when p_payload->>'scorers' = 'complete' and own.goals > 0 then '{"scorers":"partial"}'::jsonb else '{}'::jsonb end
    || case when p_payload->>'assists' = 'complete' and own.assists > 0 then '{"assists":"partial"}'::jsonb else '{}'::jsonb end
  from (
    select coalesce(bool_or((s.value->>'appeared')::boolean), false) as appeared,
      coalesce(sum((s.value->>'goals')::integer), 0) as goals,
      coalesce(sum((s.value->>'assists')::integer), 0) as assists
    from jsonb_array_elements(p_payload->'stats') s
    where s.value->>'playerId' = p_player_id::text
  ) own
$$;

-- What the captain confirms. Removal compares this again under lock.
-- Votes in a poll that is still open are private, so they are not counted.
create function private.season_player_record(p_season_id uuid, p_player_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  with games as (
    select m.id, m.removed_at is null and m.status = 'completed' and coalesce(r.published, false) as counted
    from public.matches m left join public.match_results r on r.match_id = m.id
    where m.season_id = p_season_id
  ), stats as (
    select s.*, g.counted from public.match_player_stats s join games g on g.id = s.match_id
    where s.player_id = p_player_id
  )
  select jsonb_build_object(
    'appearances', (select count(*) from stats where counted and appeared),
    'goals', (select coalesce(sum(goals), 0) from stats where counted),
    'assists', (select coalesce(sum(assists), 0) from stats where counted),
    'hiddenGames', (select count(*) from stats where not counted and (appeared or goals > 0 or coalesce(assists, 0) > 0)),
    'lineups', (select count(*) from private.match_lineups l join games g on g.id = l.match_id
      where private.lineup_has_player(l.published_payload, p_player_id) or private.lineup_has_player(l.draft_payload, p_player_id)),
    'awards', (select count(*) from private.match_recaps c join games g on g.id = c.match_id
      where c.captain_pick_id = p_player_id or (c.poll_status = 'closed' and exists (
        select 1 from private.match_mvp_votes v where v.match_id = c.match_id and v.player_id = p_player_id
      )))
  )
$$;

create function private.preview_season_player_removal(p_season_id uuid, p_player_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.seasons;
begin
  select * into s from public.seasons where id = p_season_id;
  if auth.uid() is null or s.id is null or not public.is_captain(s.club_id) then
    raise exception 'Captain access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.season_roster where season_id = s.id and player_id = p_player_id) then
    raise exception 'This player is no longer on this season’s roster. Reload the roster.' using errcode = '40001';
  end if;
  return private.season_player_record(s.id, p_player_id);
end;
$$;

create function private.remove_season_player(p_season_id uuid, p_player_id uuid, p_expected jsonb)
returns void language plpgsql security definer set search_path = '' as $$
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
  if auth.uid() is null or s.id is null or not public.is_captain(s.club_id) then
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
$$;

create function public.preview_season_player_removal(p_season_id uuid, p_player_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.preview_season_player_removal(p_season_id, p_player_id);
$$;
create function public.remove_season_player(p_season_id uuid, p_player_id uuid, p_expected jsonb)
returns void language sql security invoker set search_path = '' as $$
  select private.remove_season_player(p_season_id, p_player_id, p_expected);
$$;

revoke all on function private.lineup_without_player(jsonb, uuid),
  private.result_draft_without_player(jsonb, uuid), private.season_player_record(uuid, uuid),
  private.preview_season_player_removal(uuid, uuid), private.remove_season_player(uuid, uuid, jsonb),
  public.preview_season_player_removal(uuid, uuid), public.remove_season_player(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function private.preview_season_player_removal(uuid, uuid),
  private.remove_season_player(uuid, uuid, jsonb),
  public.preview_season_player_removal(uuid, uuid), public.remove_season_player(uuid, uuid, jsonb)
  to authenticated;
