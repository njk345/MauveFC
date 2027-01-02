-- My Career: one account's own numbers and upcoming matches from every club it
-- belongs to. It takes no arguments, so nobody can ask about anyone else. Only
-- the player each membership links to counts; names and emails are never matched.
-- Leaving a club ends the membership, which takes that club out of the answer.
set local lock_timeout='5s';
set local statement_timeout='30s';

create function private.my_career() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 with mine as (
  select cm.club_id,cm.player_id,cm.role,c.name,c.slug,c.color
  from public.club_memberships cm join public.clubs c on c.id=cm.club_id where cm.user_id=auth.uid()
 ), entries as (
  -- The same people a season's stats page lists: its roster and its guests.
  select s.*,mine.player_id,exists(select 1 from public.season_roster sr where sr.club_id=s.club_id and sr.season_id=s.id and sr.player_id=mine.player_id) as rostered
  from mine join public.seasons s on s.club_id=mine.club_id
 ), played as (
  select * from entries e where e.rostered or exists(
   select 1 from private.match_guests g join public.matches m on m.id=g.match_id and m.club_id=g.club_id
   where g.club_id=e.club_id and g.player_id=e.player_id and m.season_id=e.id and m.removed_at is null)
 ), records as (
  select m.season_id,ps.appeared,ps.goals,ps.assists,r.attendance,r.scorers,r.assists as assists_capture,
   case when r.decision='penalties' and r.penalty_outcome is not null then r.penalty_outcome
    when r.home>r.away then 'W' when r.home<r.away then 'L' else 'D' end as outcome
  from played p
  join public.matches m on m.season_id=p.id and m.club_id=p.club_id and m.status='completed' and m.removed_at is null
  join public.match_results r on r.match_id=m.id and r.club_id=m.club_id and r.published
  join public.match_player_stats ps on ps.match_id=m.id and ps.club_id=m.club_id and ps.player_id=p.player_id
 ), totals as (
  select season_id,
   count(*) filter(where appeared)::integer as appearances,
   coalesce(sum(goals) filter(where scorers<>'unrecorded'),0)::integer as goals,
   coalesce(sum(assists) filter(where assists_capture<>'unrecorded'),0)::integer as assists,
   bool_or(appeared or attendance='complete') as appearances_known,
   bool_or(scorers<>'unrecorded' and (goals>0 or scorers='complete')) as goals_known,
   bool_or(assists_capture<>'unrecorded' and assists is not null) as assists_known,
   count(*) filter(where appeared and outcome='W')::integer as wins,
   count(*) filter(where appeared and outcome='D')::integer as draws,
   count(*) filter(where appeared and outcome='L')::integer as losses
  from records group by season_id
 ), upcoming as (
  select m.*,e.rostered,e.team_name,v.response,v.kickoff_at_response
  from entries e join public.matches m on m.season_id=e.id and m.club_id=e.club_id
  left join private.match_rsvps v on v.match_id=m.id and v.player_id=e.player_id
  where not e.completed and m.status='scheduled' and (m.kickoff is null or m.kickoff>now())
   and private.match_player_eligible(m.id,e.player_id)
 )
 select jsonb_build_object(
  'clubs',coalesce((select jsonb_agg(jsonb_build_object('id',club_id,'name',name,'slug',slug,'color',color,'owner',role='owner','playerId',player_id) order by lower(name),club_id) from mine),'[]'::jsonb),
  'seasons',coalesce((select jsonb_agg(jsonb_build_object(
    'clubId',p.club_id,
    'season',jsonb_build_object('id',p.id,'name',p.name,'competition',p.competition,'format',p.format,'teamName',p.team_name,'year',p.year,'term',p.term,'completed',p.completed),
    'rostered',p.rostered,
    'appearances',coalesce(t.appearances,0),'goals',coalesce(t.goals,0),'assists',coalesce(t.assists,0),
    'appearancesKnown',coalesce(t.appearances_known,false),'goalsKnown',coalesce(t.goals_known,false),'assistsKnown',coalesce(t.assists_known,false),
    'wins',coalesce(t.wins,0),'draws',coalesce(t.draws,0),'losses',coalesce(t.losses,0)
   ) order by p.year desc nulls last,array_position(array['Fall','Summer','Spring','Winter'],p.term),p.name,p.id) from played p left join totals t on t.season_id=p.id),'[]'::jsonb),
  'upcoming',coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'clubId',club_id,'teamName',team_name,'opponent',opponent,'kickoff',kickoff,'timeZone',source_timezone,'venue',venue,
    'canRsvp',rostered,'response',response,'needsConfirmation',response is not null and kickoff_at_response is distinct from kickoff
   ) order by kickoff nulls last,id) from upcoming),'[]'::jsonb)
 ) into data;
 return data;
end;$$;
create function public.get_my_career() returns jsonb language sql stable set search_path='' as $$select private.my_career();$$;
revoke all on function private.my_career(),public.get_my_career() from public,anon,authenticated;
grant execute on function private.my_career(),public.get_my_career() to authenticated;
