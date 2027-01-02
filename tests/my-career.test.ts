import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { careerTotals } from "../src/features/stats/career";

const id = (n: number, i: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(i).padStart(12, "0")}`;
const A = id(1, 1), B = id(1, 2), C = id(1, 3);
const ALEX = id(3, 1), OWNER = id(3, 2), MATE = id(3, 3), NOBODY = id(3, 4);
// Alex has a different name and number in each club. Club B also has a namesake.
const alexA = id(5, 1), alexB = id(5, 2), twin = id(5, 3), mateA = id(5, 4), ownerB = id(5, 5);
const fallA = id(6, 1), springA = id(6, 2), fallB = id(6, 3), oldB = id(6, 4), otherC = id(6, 5);

test("my career", async (t) => {
  const db = new PGlite();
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

  const as = (user: string) =>
    db.exec(`reset role;select set_config('request.jwt.claim.sub','${user}',false);set role ${user ? "authenticated" : "anon"};`);
  const admin = async (sql: string) =>
    db.exec(`reset role;select set_config('request.jwt.claim.sub','',false);${sql}`);
  const rpc = async (name: string, args: unknown[] = []) =>
    (await db.query<any>(`select ${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) data`, args)).rows[0].data;
  const career = async (user: string) => {
    await as(user);
    return rpc("get_my_career");
  };

  const player = (pid: string, club: string, name: string, number: number) =>
    `insert into players(id,club_id,name,number,position,initials) values('${pid}','${club}','${name}',${number},'Midfielder','XX');`;
  const season = (sid: string, club: string, year: number, term: string, completed = false) =>
    `insert into seasons(id,club_id,name,competition,format,year,term,team_name,completed,completed_at) values('${sid}','${club}','${term} ${year}','League','7v7',${year},'${term}','Team ${year}',${completed},${completed ? "now()" : "null"});`;
  const match = (n: number, club: string, sid: string, kickoff: string, status = "scheduled") =>
    `insert into matches(id,club_id,season_id,opponent,opponent_code,venue,round,kickoff,status) values('${id(7, n)}','${club}','${sid}','Rivals ${n}','RV','Pitch',${n},${kickoff},'${status}');`;
  const result = (n: number, club: string, home: number, away: number, o: Record<string, string> = {}) =>
    `insert into match_results(match_id,club_id,home,away,on_field_home,on_field_away,basis,attendance,scorers,assists,own_goals,published,decision,penalty_outcome) values
      ('${id(7, n)}','${club}',${home},${away},${home},${away},'played','${o.attendance ?? "complete"}','${o.scorers ?? "complete"}','${o.assists ?? "complete"}',0,${o.published ?? "true"},'${o.decision ?? "regulation"}',${o.penalty ? `'${o.penalty}'` : "null"});`;
  const stat = (n: number, club: string, pid: string, appeared: boolean, goals: number, assists: number | null) =>
    `insert into match_player_stats(club_id,match_id,player_id,appeared,goals,assists) values('${club}','${id(7, n)}','${pid}',${appeared},${goals},${assists});`;
  const past = "'2026-01-01T20:00:00Z'";

  await admin(`
    insert into auth.users(id,email,email_confirmed_at) values('${ALEX}','alex@example.test',now()),('${OWNER}','owner@example.test',now()),
      ('${MATE}','mate@example.test',now()),('${NOBODY}','nobody@example.test',now());
    insert into clubs(id,name,slug,published) values('${A}','Alpha','alpha',true),('${B}','Beta','beta',false),('${C}','Gamma','gamma',true);
    ${player(alexA, A, "Alex Player", 9)}${player(alexB, B, "A. Player", 23)}${player(twin, B, "Alex Player", 9)}
    ${player(mateA, A, "Mate Person", 4)}${player(ownerB, B, "Owner Person", 1)}
    insert into club_memberships(club_id,user_id,role,player_id) values('${A}','${ALEX}','owner','${alexA}'),('${B}','${ALEX}','player','${alexB}'),
      ('${A}','${MATE}','player','${mateA}'),('${B}','${OWNER}','owner','${ownerB}'),('${C}','${OWNER}','owner',null);
    ${season(fallA, A, 2026, "Fall")}${season(springA, A, 2026, "Spring", true)}
    ${season(fallB, B, 2026, "Fall")}${season(oldB, B, 2025, "Summer", true)}${season(otherC, C, 2026, "Fall")}
    insert into season_roster(club_id,season_id,player_id) values('${A}','${fallA}','${alexA}'),('${A}','${fallA}','${mateA}'),('${A}','${springA}','${alexA}'),
      ('${B}','${fallB}','${twin}'),('${B}','${oldB}','${alexB}'),('${B}','${oldB}','${twin}');
    ${match(1, A, fallA, past, "completed")}${result(1, A, 3, 1)}${stat(1, A, alexA, true, 2, 1)}${stat(1, A, mateA, true, 1, 0)}
    ${match(2, A, fallA, past, "completed")}${result(2, A, 1, 1, { decision: "penalties", penalty: "L" })}${stat(2, A, alexA, true, 0, 0)}
    ${match(3, A, fallA, past, "completed")}${result(3, A, 4, 0)}${stat(3, A, alexA, false, 0, 0)}
    ${match(4, A, fallA, past, "completed")}${result(4, A, 5, 0, { published: "false" })}${stat(4, A, alexA, true, 5, 0)}
    ${match(5, A, springA, past, "completed")}${result(5, A, 2, 2, { attendance: "partial", assists: "unrecorded" })}${stat(5, A, alexA, true, 1, null)}
    ${match(6, B, fallB, past, "completed")}${result(6, B, 0, 2)}${stat(6, B, twin, true, 7, 7)}
    insert into private.match_guests(club_id,match_id,player_id) values('${B}','${id(7, 6)}','${alexB}');${stat(6, B, alexB, true, 0, 0)}
    ${match(7, A, fallA, "now()+interval '3 days'")}${match(8, A, fallA, "null")}${match(9, A, fallA, "now()-interval '1 hour'")}
    ${match(10, B, fallB, "now()+interval '1 day'")}${match(11, B, fallB, "now()+interval '2 days'")}
    ${match(12, A, fallA, "now()+interval '4 days'", "postponed")}
    insert into private.match_guests(club_id,match_id,player_id) values('${B}','${id(7, 10)}','${alexB}');
    insert into private.match_rsvps(club_id,match_id,player_id,response,kickoff_at_response) select club_id,id,'${alexA}','in',kickoff-interval '1 hour' from matches where id='${id(7, 7)}';`);

  const line = (s: any) => [s.season.id, s.appearances, s.goals, s.assists, s.wins, s.draws, s.losses];

  await t.test("adds up only the linked player in each club", async () => {
    const mine = await career(ALEX);
    assert.deepEqual(mine.clubs.map((c: any) => [c.name, c.owner, c.playerId]), [["Alpha", true, alexA], ["Beta", false, alexB]]);
    assert.deepEqual(mine.seasons.map(line), [
      [fallA, 2, 2, 1, 1, 0, 1], // unpublished and unplayed games don't count
      [fallB, 1, 0, 0, 0, 0, 1], // a guest game, not the namesake's goals
      [springA, 1, 1, 0, 0, 1, 0],
      [oldB, 0, 0, 0, 0, 0, 0],
    ]);
    assert.deepEqual(mine.seasons.map((s: any) => [s.rostered, s.appearancesKnown, s.goalsKnown, s.assistsKnown]), [
      [true, true, true, true], [false, true, true, true], [true, true, true, false], [true, false, false, false],
    ]);
    assert.ok(!JSON.stringify(mine).includes(twin));
    assert.deepEqual(careerTotals(mine.seasons), {
      appearances: 4, goals: 3, assists: 1, appearancesKnown: true, goalsKnown: true, assistsKnown: true, wins: 1, draws: 1, losses: 2,
    });
  });

  await t.test("matches each club's own stats page", async () => {
    const mine = await career(ALEX);
    for (const s of mine.seasons) {
      const pid = s.clubId === A ? alexA : alexB;
      const own = (await rpc("get_season_stats", [s.clubId, s.season.id])).players.find((p: any) => p.id === pid);
      for (const key of ["appearances", "goals", "assists", "appearancesKnown", "goalsKnown", "assistsKnown"])
        assert.equal(s[key], own[key], `${s.season.name} ${key}`);
    }
  });

  await t.test("lists only coming matches this person can play in", async () => {
    const { upcoming } = await career(ALEX);
    assert.deepEqual(
      upcoming.map((m: any) => [m.id, m.canRsvp, m.response, m.needsConfirmation]),
      [[id(7, 10), false, null, false], [id(7, 7), true, "in", true], [id(7, 8), true, null, false]],
    );
  });

  await t.test("nobody else can read it", async () => {
    await as("");
    await assert.rejects(rpc("get_my_career"), /permission denied/);
    await assert.rejects(rpc("private.my_career"), /permission denied/);
    for (const user of [MATE, OWNER, NOBODY]) {
      const text = JSON.stringify(await career(user));
      for (const secret of [alexA, alexB]) assert.ok(!text.includes(secret));
    }
    const mate = await career(MATE);
    assert.deepEqual(mate.clubs.map((c: any) => c.name), ["Alpha"]);
    assert.deepEqual(mate.seasons.map(line), [[fallA, 1, 1, 0, 1, 0, 0]]);
    assert.deepEqual(await career(NOBODY), { clubs: [], seasons: [], upcoming: [] });
    const owner = await career(OWNER);
    assert.equal(owner.clubs.find((c: any) => c.id === C).playerId, null, "an unlinked owner is told, not guessed");
    assert.deepEqual(owner.seasons, []);
  });

  await t.test("follows corrections, removed games and lost access", async () => {
    await admin(`update match_player_stats set goals=1 where match_id='${id(7, 1)}' and player_id='${alexA}';
      update matches set removed_at=now() where id='${id(7, 6)}';`);
    let mine = await career(ALEX);
    assert.deepEqual(mine.seasons.map((s: any) => [s.season.id, s.goals]), [[fallA, 1], [fallB, 0], [springA, 1], [oldB, 0]]);
    assert.equal(mine.seasons[1].appearances, 0, "the removed game is gone; the guest place in match 10 remains");
    await as(OWNER);
    await rpc("revoke_player_access", [B, alexB]);
    mine = await career(ALEX);
    assert.deepEqual(mine.clubs.map((c: any) => c.id), [A]);
    assert.ok(mine.seasons.every((s: any) => s.clubId === A) && mine.upcoming.every((m: any) => m.clubId === A));
  });
});

test("a total stays unknown until one season recorded it", () => {
  const empty = { appearances: 0, goals: 0, assists: 0, appearancesKnown: false, goalsKnown: false, assistsKnown: false, wins: 0, draws: 0, losses: 0 };
  assert.equal(careerTotals([]).goalsKnown, false);
  assert.equal(careerTotals([empty, { ...empty, goalsKnown: true }]).goalsKnown, true);
});
