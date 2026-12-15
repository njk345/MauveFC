create table private.match_recaps (
  match_id uuid primary key,
  club_id uuid not null,
  recap text not null default '' check (char_length(recap) <= 600),
  captain_pick_id uuid,
  poll_status text not null default 'off' check (poll_status in ('off', 'open', 'closed')),
  revision integer not null default 1 check (revision > 0),
  unique (match_id, club_id),
  foreign key (match_id, club_id) references public.matches(id, club_id) on delete cascade,
  foreign key (captain_pick_id, club_id) references public.players(id, club_id)
);

create table private.match_mvp_votes (
  match_id uuid not null,
  club_id uuid not null,
  voter_id uuid not null,
  player_id uuid not null,
  primary key (match_id, voter_id),
  foreign key (match_id, club_id) references private.match_recaps(match_id, club_id) on delete cascade,
  foreign key (voter_id, club_id) references public.players(id, club_id),
  foreign key (player_id, club_id) references public.players(id, club_id)
);

alter table private.match_recaps enable row level security;
alter table private.match_mvp_votes enable row level security;
revoke all on private.match_recaps, private.match_mvp_votes from public, anon, authenticated;

create function private.match_mvp_candidates(p_match_id uuid)
returns table (id uuid, name text)
language sql stable set search_path = '' as $$
  select p.id, p.name
  from public.match_player_stats s
  join public.players p on (p.id, p.club_id) = (s.player_id, s.club_id)
  where s.match_id = p_match_id and s.appeared
    and private.match_player_eligible(s.match_id, s.player_id)
$$;

create function private.match_story(p_match_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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

  captain := public.is_captain(match_club);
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
$$;

create function private.save_match_story(
  p_match_id uuid, p_expected_match_revision integer, p_expected_revision integer,
  p_recap text, p_pick uuid, p_poll_status text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  result_basis text;
  current_revision integer;
  clean_recap text := regexp_replace(coalesce(p_recap, ''), '^\s+|\s+$', '', 'g');
begin
  select * into m from public.matches where id = p_match_id for update;
  if not found or not public.is_captain(m.club_id) then raise exception 'Captain access required'; end if;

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
$$;

create function private.cast_match_mvp_vote(p_match_id uuid, p_player_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  voter uuid;
begin
  select * into m from public.matches where id = p_match_id for update;
  if not found or not private.is_team_member(m.club_id) then raise exception 'Team access required'; end if;

  select player_id into voter from public.club_memberships
  where club_id = m.club_id and user_id = auth.uid();
  if not private.match_player_eligible(m.id, voter) then
    raise exception 'Voting is open to signed-in players eligible for this fixture';
  end if;
  if m.status <> 'completed' or not exists (
    select 1 from public.match_results where match_id = m.id and published and basis <> 'forfeit'
  ) or not exists (
    select 1 from private.match_recaps where match_id = m.id and poll_status = 'open'
  ) then raise exception 'Voting is closed'; end if;
  if not exists (select 1 from private.match_mvp_candidates(m.id) where id = p_player_id) then
    raise exception 'Choose a player with recorded attendance';
  end if;

  insert into private.match_mvp_votes (match_id, club_id, voter_id, player_id)
  values (m.id, m.club_id, voter, p_player_id)
  on conflict (match_id, voter_id) do update set player_id = excluded.player_id;

  return private.match_story(m.id);
end;
$$;

create function public.get_match_story(p_match_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.match_story(p_match_id)
$$;

create function public.save_match_story(
  p_match_id uuid, p_expected_match_revision integer, p_expected_revision integer,
  p_recap text, p_pick uuid, p_poll_status text
)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.save_match_story(
    p_match_id, p_expected_match_revision, p_expected_revision, p_recap, p_pick, p_poll_status
  )
$$;

create function public.cast_match_mvp_vote(p_match_id uuid, p_player_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.cast_match_mvp_vote(p_match_id, p_player_id)
$$;

revoke all on function private.match_mvp_candidates(uuid),
  private.match_story(uuid), public.get_match_story(uuid),
  private.save_match_story(uuid, integer, integer, text, uuid, text),
  public.save_match_story(uuid, integer, integer, text, uuid, text),
  private.cast_match_mvp_vote(uuid, uuid), public.cast_match_mvp_vote(uuid, uuid)
  from public, anon, authenticated;

grant execute on function private.match_story(uuid), public.get_match_story(uuid) to anon, authenticated;
grant execute on function private.save_match_story(uuid, integer, integer, text, uuid, text),
  public.save_match_story(uuid, integer, integer, text, uuid, text),
  private.cast_match_mvp_vote(uuid, uuid), public.cast_match_mvp_vote(uuid, uuid) to authenticated;
