import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { seasonPlayerRecord, withoutSeasonPlayer } from "../src/features/seasons/remove-player";
import type { Match, PrototypeData } from "../src/lib/types";

const id = (prefix: string, n: number) =>
  `${prefix.repeat(8)}-${prefix.repeat(4)}-4${prefix.repeat(3)}-8${prefix.repeat(3)}-${String(n).padStart(12, "0")}`;

test("removing a season player clears that season only and keeps the person", async (t) => {
  const db = new PGlite();
  const C = id("1", 1), O = id("1", 2);
  const CAP = id("3", 1), MEM = id("3", 2), OUT = id("3", 3);
  const P = id("5", 1), Q = id("5", 2);
  const S = id("6", 1), OLD = id("6", 2);
  const M = id("7", 1), NEXT = id("7", 2), HIDDEN = id("7", 3), PAST = id("7", 4);
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir))
    .filter((n) => n.endsWith(".sql") && !n.endsWith("_leagueapps_hourly_refresh.sql"))
    .sort())
    await db.exec(await readFile(new URL(file, dir), "utf8"));

  const as = (role: string, user = "") =>
    db.exec(`reset role;select set_config('request.jwt.claim.sub','${user}',false);set role ${role};`);
  const admin = () => db.exec("reset role;select set_config('request.jwt.claim.sub','',false);");
  const rpc = async (name: string, args: unknown[]) =>
    (await db.query<any>(`select ${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) data`, args)).rows[0].data;
  const rows = async (sql: string) => (await db.query<any>(sql)).rows;

  const lineup = (starters: (string | null)[], bench: string[]) => ({
    formation: "2-3-1", starters, bench,
    benchPositions: Object.fromEntries(bench.map((p) => [p, 2])),
  });
  const others = [3, 4, 5, 6, 7, 8, 9].map((n) => id("5", n));
  await db.exec(`
    insert into clubs(id,name,published) values('${C}','Club',true),('${O}','Other',true);
    insert into auth.users(id,email) values('${CAP}','captain@example.test'),('${MEM}','member@example.test'),('${OUT}','other@example.test');
    insert into players(id,club_id,name,number,position,initials,is_public) values
      ${[P, Q, ...others].map((p, i) => `('${p}','${C}','Player ${i}',${i},'Midfielder','P${i}',true)`).join(",")};
    insert into club_memberships(club_id,user_id,role,player_id) values('${C}','${CAP}','owner','${Q}'),('${C}','${MEM}','player','${P}'),('${O}','${OUT}','owner',null);
    insert into seasons(id,club_id,name,competition,format,year,term,team_name) values
      ('${S}','${C}','Fall 2026','League','7v7',2026,'Fall','Our FC'),('${OLD}','${C}','Spring 2025','League','7v7',2025,'Spring','Our FC');
    insert into season_roster select '${C}','${S}',id from players;
    insert into season_roster values('${C}','${OLD}','${P}');
    insert into private.player_details(club_id,player_id,email) values('${C}','${P}','player@example.test');
    insert into matches(id,club_id,season_id,opponent,opponent_code,venue,round,kickoff,status,feed_source) values
      ('${M}','${C}','${S}','One','ON','Pitch',1,'2026-10-01T20:00:00Z','completed',null),
      ('${NEXT}','${C}','${S}','Two','TW','Pitch',2,'2027-10-08T20:00:00Z','scheduled',null),
      ('${HIDDEN}','${C}','${S}','Three','TH','Pitch',3,'2026-10-15T20:00:00Z','completed','leagueapps'),
      ('${PAST}','${C}','${OLD}','Four','FO','Pitch',1,'2025-04-01T20:00:00Z','completed',null);
    insert into match_results(club_id,match_id,home,away,on_field_home,on_field_away,basis,attendance,scorers,assists,own_goals,published,editor_id) values
      ('${C}','${M}',3,1,3,1,'played','complete','complete','complete',0,true,'${CAP}'),
      ('${C}','${HIDDEN}',1,0,1,0,'played','complete','complete','unrecorded',0,true,'${CAP}'),
      ('${C}','${PAST}',2,0,2,0,'played','complete','complete','complete',0,true,'${CAP}');
    insert into match_player_stats(club_id,match_id,player_id,appeared,goals,assists) values
      ('${C}','${M}','${P}',true,2,0),('${C}','${M}','${Q}',true,1,1),
      ('${C}','${HIDDEN}','${P}',true,1,null),('${C}','${PAST}','${P}',true,2,1);
    insert into private.match_guests(club_id,match_id,player_id) values('${C}','${M}','${P}');
    insert into private.match_rsvps(club_id,match_id,player_id,response) values('${C}','${NEXT}','${P}','in'),('${C}','${NEXT}','${Q}','in');
    insert into private.match_recaps(match_id,club_id,recap,captain_pick_id,poll_status) values('${M}','${C}','Good game','${P}','closed'),('${PAST}','${C}','','${P}','off');
    insert into private.match_mvp_votes values('${M}','${C}','${Q}','${P}'),('${M}','${C}','${P}','${Q}');
    insert into match_drafts(club_id,match_id,editor_id,payload,base_revision) values('${C}','${M}','${CAP}',
      '${JSON.stringify({ baseRevision: 0, attendance: "complete", scorers: "complete", assists: "complete", stats: [
        { playerId: P, appeared: true, goals: 2, assists: 0 }, { playerId: Q, appeared: true, goals: 1, assists: 1 },
      ] })}',0);
  `);
  await as("authenticated", CAP);
  await rpc("save_match_lineup", [M, 0, lineup([P, ...others.slice(0, 6)], [Q]), true]);
  await rpc("save_match_lineup", [NEXT, 0, lineup(others, [Q, P]), true]);
  await rpc("post_lineup_suggestion", [NEXT, lineup([P, ...others.slice(0, 6)], [Q])]);
  await admin();
  await db.exec(`update matches set removed_at='2026-10-20T00:00:00Z',removed_by='${CAP}' where id='${HIDDEN}'`);
  const before = await rpc("get_public_club", [C]);
  const postsBefore = await rows("select id,created_at from private.lineup_posts order by id");
  const expected = { appearances: 1, goals: 2, assists: 0, hiddenGames: 1, lineups: 2, awards: 1 };

  await t.test("only the owning captain can preview or remove", async () => {
    for (const [role, user] of [["anon", ""], ["authenticated", MEM], ["authenticated", OUT]]) {
      await as(role, user);
      await assert.rejects(rpc("preview_season_player_removal", [S, P]), /Captain access|permission denied/);
      await assert.rejects(rpc("remove_season_player", [S, P, expected]), /Captain access|permission denied/);
    }
  });

  await t.test("a changed record must be reviewed again and leaves everything in place", async () => {
    await as("authenticated", CAP);
    assert.deepEqual(await rpc("preview_season_player_removal", [S, P]), expected);
    for (const stale of [{ ...expected, goals: 1 }, null])
      await assert.rejects(rpc("remove_season_player", [S, P, stale]), /record changed/);
    await admin();
    assert.deepEqual(await rpc("get_public_club", [C]), before);
  });

  await t.test("the season's records go, scores and teammates stay", async () => {
    await as("authenticated", CAP);
    await rpc("remove_season_player", [S, P, expected]);
    await admin();
    const club = await rpc("get_public_club", [C]);
    const match = club.matches.find((m: any) => m.id === M);
    assert.deepEqual([match.result.home, match.result.away], [3, 1]);
    assert.deepEqual(match.result.stats, [{ playerId: Q, appeared: true, goals: 1, assists: 1 }]);
    // Two goals are now unattributed; P had no assists, so those stay complete.
    assert.deepEqual([match.result.attendance, match.result.scorers, match.result.assists], ["partial", "partial", "complete"]);
    assert.equal(match.revision, 1);
    assert.equal((await rows("select revision from private.match_recaps where captain_pick_id is null"))[0].revision, 2);
    assert.equal((await rows("select * from private.match_mvp_votes")).length, 0);
    assert.equal((await rows("select * from private.match_guests")).length, 0);
    assert.deepEqual((await rows("select player_id from private.match_rsvps")).map((r) => r.player_id), [Q]);
    const [draft] = await rows("select base_revision,payload from match_drafts");
    assert.equal(draft.base_revision, 1);
    assert.equal(draft.payload.baseRevision, 1);
    assert.equal(draft.payload.scorers, "partial");
    assert.deepEqual(draft.payload.stats.map((s: any) => s.playerId), [Q]);
    const [history] = await rows(`select before_value,after_value from result_history where match_id='${M}'`);
    assert.equal(history.before_value.stats.length, 2);
    assert.equal(history.after_value.stats.length, 1);
    const stats = await rpc("get_season_stats", [C, S]);
    assert.ok(!stats.players.some((p: any) => p.id === P));
    assert.ok(stats.players.some((p: any) => p.id === Q));
  });

  await t.test("lineups keep their shape without the player or an extra shared post", async () => {
    const saved = await rows("select match_id,published_payload p,revision from private.match_lineups order by match_id");
    assert.deepEqual(saved[0].p.starters, [null, ...others.slice(0, 6)]);
    assert.deepEqual(saved[1].p.starters, others);
    assert.deepEqual(saved[1].p.bench, [Q]);
    assert.deepEqual(saved[1].p.benchPositions, { [Q]: 2 });
    assert.deepEqual(await rows("select id,created_at from private.lineup_posts order by id"), postsBefore);
    assert.ok(!JSON.stringify(await rows("select payload from private.lineup_posts")).includes(P));
  });

  await t.test("a restored fixture does not bring the player back", async () => {
    const [hidden] = await rows(`select removed_at,removed_by,revision,league_fixture_override o from matches where id='${HIDDEN}'`);
    assert.equal(new Date(hidden.removed_at).toISOString(), "2026-10-20T00:00:00.000Z");
    assert.equal(hidden.removed_by, CAP);
    assert.equal(hidden.o, false);
    await as("authenticated", CAP);
    await rpc("set_fixture_removed", [HIDDEN, hidden.revision, false]);
    await admin();
    const restored = (await rpc("get_public_club", [C])).matches.find((m: any) => m.id === HIDDEN);
    assert.deepEqual(restored.result.stats, []);
  });

  await t.test("the person, their account and other seasons are untouched", async () => {
    const club = await rpc("get_public_club", [C]);
    assert.ok(club.players.some((p: any) => p.id === P));
    assert.deepEqual(club.roster.filter((r: any) => r.playerId === P), [{ seasonId: OLD, playerId: P }]);
    const past = (c: any) => c.matches.find((m: any) => m.id === PAST);
    assert.deepEqual(past(club), past(before));
    assert.equal((await rows(`select 1 from club_memberships where player_id='${P}'`)).length, 1);
    assert.equal((await rows(`select 1 from private.player_details where player_id='${P}'`)).length, 1);
    assert.equal((await rows(`select 1 from private.match_recaps where captain_pick_id='${P}'`)).length, 1);
  });

  await t.test("adding the player back starts with an empty season", async () => {
    await as("authenticated", CAP);
    await assert.rejects(rpc("remove_season_player", [S, P, expected]), /no longer on this season/);
    await rpc("save_roster_player", [C, S, { id: P, name: "Player 0", number: 0, position: "Midfielder", initials: "P0", isPublic: true }]);
    assert.deepEqual(await rpc("preview_season_player_removal", [S, P]),
      { appearances: 0, goals: 0, assists: 0, hiddenGames: 0, lineups: 0, awards: 0 });
  });
  await db.close();
});

test("the sample club removes the same season records", () => {
  const stat = (playerId: string, goals: number, assists: number) => ({ playerId, appeared: true, goals, assists });
  const match = (id: string, seasonId: string): Match => ({
    id, seasonId, opponent: "Other", opponentCode: "OT", color: "#657293", kickoff: "2026-10-01T20:00:00Z",
    venue: "Pitch", round: 1, home: true, status: "completed",
    result: {
      home: 3, away: 0, onFieldHome: 3, onFieldAway: 0, basis: "played", reason: "", attendance: "complete",
      scorers: "complete", assists: "complete", ownGoals: 0, published: true, stats: [stat("p", 2, 0), stat("q", 1, 1)],
    },
  });
  const data: PrototypeData = {
    version: 1, history: [], matches: [match("m", "s"), match("old", "o")],
    roster: [{ seasonId: "s", playerId: "p" }, { seasonId: "s", playerId: "q" }, { seasonId: "o", playerId: "p" }],
  };
  assert.deepEqual(seasonPlayerRecord(data, "s", "p"),
    { appearances: 1, goals: 2, assists: 0, hiddenGames: 0, lineups: 0, awards: 0 });
  const next = withoutSeasonPlayer(data, "s", "p");
  assert.deepEqual(next.roster, data.roster!.slice(1));
  assert.deepEqual(next.matches[0].result!.stats, [stat("q", 1, 1)]);
  assert.equal(next.matches[0].result!.home, 3);
  assert.equal(next.matches[0].result!.scorers, "partial");
  assert.equal(next.matches[0].result!.assists, "complete");
  assert.equal(next.matches[1], data.matches[1]);
});
