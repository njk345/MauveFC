import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const id = (n: number, i: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(i).padStart(12, "0")}`;
const C = id(1, 1), OTHER = id(1, 2);
// SAM captains spring, plays fall, and has no part in summer.
const OWNER = id(3, 1), SAM = id(3, 2), LEE = id(3, 3), OUT = id(3, 4), GUEST = id(3, 5), NEW = id(3, 6);
const pOwner = id(5, 1), pSam = id(5, 2), pLee = id(5, 3), pGuest = id(5, 5), pFall = id(5, 6);
const SPRING = id(6, 1), FALL = id(6, 2), SUMMER = id(6, 3), OTHER_SEASON = id(6, 4);
const seasons = [SPRING, FALL, SUMMER];
const match = Object.fromEntries(seasons.map((s, i) => [s, id(7, i + 1)]));
const done = Object.fromEntries(seasons.map((s, i) => [s, id(8, i + 1)]));

test("owner, captain and teammate access follows the season", async (t) => {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const files = (await readdir(dir))
    .filter((n) => n.endsWith(".sql") && !n.endsWith("_leagueapps_hourly_refresh.sql"))
    .sort();
  const roles = files.find((n) => n.endsWith("_club_roles.sql"))!;
  for (const file of files.filter((n) => n < roles))
    await db.exec(await readFile(new URL(file, dir), "utf8"));

  const as = (user: string) =>
    db.exec(`reset role;select set_config('request.jwt.claim.sub','${user}',false);set role ${user ? "authenticated" : "anon"};`);
  const admin = () => db.exec("reset role;select set_config('request.jwt.claim.sub','',false);");
  const rpc = async (name: string, args: unknown[]) =>
    (await db.query<any>(
      `select ${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) data`,
      args.map((a) => (a && typeof a === "object" ? JSON.stringify(a) : a)),
    )).rows[0].data;
  const access = () => rpc("get_team_access", [C]);

  await db.exec(`
    insert into clubs(id,name) values('${C}','Club'),('${OTHER}','Other');
    insert into auth.users(id,email,email_confirmed_at) values
      ${[OWNER, SAM, LEE, OUT, GUEST].map((u, i) => `('${u}','user${i}@example.test',now())`).join(",")};
    insert into players(id,club_id,name,number,position,initials,is_public) values
      ${[pOwner, pSam, pLee, pGuest, pFall].map((p, i) => `('${p}','${C}','Player ${i}',${i},'Midfielder','P${i}',false)`).join(",")};
    insert into club_memberships(club_id,user_id,role,player_id) values
      ('${C}','${OWNER}','captain','${pOwner}'),('${C}','${SAM}','player','${pSam}'),('${C}','${LEE}','player','${pLee}'),
      ('${C}','${GUEST}','player','${pGuest}'),('${OTHER}','${OUT}','captain',null);
    insert into seasons(id,club_id,name,competition,format,year,term,team_name) values
      ${seasons.map((s, i) => `('${s}','${C}','Season ${i}','League','7v7',2026,'Fall','Our FC')`).join(",")},
      ('${OTHER_SEASON}','${OTHER}','Theirs','League','7v7',2026,'Fall','Their FC');
    insert into season_roster(club_id,season_id,player_id) values
      ('${C}','${SPRING}','${pLee}'),('${C}','${FALL}','${pSam}'),('${C}','${FALL}','${pFall}'),('${C}','${SUMMER}','${pLee}');
    insert into private.player_details(club_id,player_id,email,relationship_note) values
      ('${C}','${pFall}','fall@example.test','Fall note'),('${C}','${pLee}','lee@example.test','Lee note');
    insert into matches(id,club_id,season_id,opponent,opponent_code,venue,round,kickoff,status) values
      ${seasons.flatMap((s, i) => [
        `('${match[s]}','${C}','${s}','Next ${i}','NX','Pitch',1,'2099-01-01T20:00:00Z','scheduled')`,
        `('${done[s]}','${C}','${s}','Past ${i}','PA','Pitch',2,'2026-01-01T20:00:00Z','completed')`,
      ]).join(",")};
    insert into private.match_rsvps(club_id,match_id,player_id,response) values
      ('${C}','${match[SPRING]}','${pLee}','in'),('${C}','${match[FALL]}','${pFall}','in'),('${C}','${match[SUMMER]}','${pLee}','out');
    insert into private.match_lineups(club_id,match_id,draft_payload,revision) values
      ${seasons.map((s) => `('${C}','${match[s]}','{"draft":true}',1)`).join(",")};
    insert into private.match_guests(club_id,match_id,player_id,added_by) values('${C}','${match[SUMMER]}','${pGuest}','${OWNER}');
  `);
  await db.exec(await readFile(new URL(roles, dir), "utf8"));

  const result = {
    home: 1, away: 0, onFieldHome: 1, onFieldAway: 0, basis: "played", reason: "",
    attendance: "unrecorded", scorers: "unrecorded", assists: "unrecorded", ownGoals: 0, stats: [], published: true,
  };
  const fixture = (season: string, extra = {}) => ({
    seasonId: season, opponent: "New", opponentCode: "NW", color: "#111111", kickoff: "", venue: "Pitch",
    round: 9, home: true, status: "scheduled", ...extra,
  });
  const player = (name: string, extra = {}) => ({ name, number: 44, position: "Defender", initials: "NP", ...extra });
  const denied = /access required|seasons you captain|membership required/i;

  await t.test("the existing captain becomes the owner and an older site still recognises them", async () => {
    await as(OWNER);
    const mine = await access();
    assert.equal(mine.owner, true);
    assert.equal(mine.role, "captain");
    assert.equal(mine.playerId, pOwner);
    await as(SAM);
    const sam = await access();
    assert.deepEqual([sam.owner, sam.role, sam.captainSeasonIds, sam.teamSeasonIds], [false, "player", [], [FALL]]);
  });

  await t.test("only an owner chooses captains, and only people with accounts", async () => {
    for (const user of [SAM, LEE, OUT, ""]) {
      await as(user);
      await assert.rejects(rpc("set_season_captain", [SPRING, pSam, true]));
    }
    await as(OWNER);
    await assert.rejects(rpc("set_season_captain", [SPRING, pFall, true]), /needs an account/);
    await assert.rejects(rpc("set_season_captain", [OTHER_SEASON, pSam, true]), /Owner/);
    await rpc("set_season_captain", [SPRING, pSam, true]);
    await as(SAM);
    assert.deepEqual((await access()).captainSeasonIds, [SPRING]);
    await assert.rejects(rpc("set_season_captain", [FALL, pSam, true]), /Owner/);
    for (const table of ["season_captains", "owner_invites", "role_changes"])
      await assert.rejects(db.query(`select * from private.${table}`), /permission denied/);
    await assert.rejects(db.query("update club_memberships set role='owner'"), /permission denied/);
  });

  await t.test("matchday data is limited to each person's seasons", async () => {
    const seen = async () => {
      const team = await rpc("get_team_club", [C]);
      return {
        rsvps: team.rsvps.map((r: any) => r.matchId).sort(),
        drafts: team.lineups.filter((l: any) => l.hasDraft).map((l: any) => l.matchId).sort(),
        matches: team.matches.length,
      };
    };
    await as(OWNER);
    assert.deepEqual(await seen(), { rsvps: seasons.map((s) => match[s]), drafts: seasons.map((s) => match[s]), matches: 6 });
    await as(SAM);
    assert.deepEqual(await seen(), { rsvps: [match[SPRING], match[FALL]], drafts: [match[SPRING]], matches: 6 });
    await as(LEE);
    assert.deepEqual(await seen(), { rsvps: [match[SPRING], match[SUMMER]], drafts: [], matches: 6 });
    await as(GUEST);
    assert.deepEqual(await seen(), { rsvps: [match[SUMMER]], drafts: [], matches: 6 });
    await as(OUT);
    await assert.rejects(seen(), denied);
  });

  // Every season write, aimed at one season. Each must be refused elsewhere.
  const writes = (season: string): [string, unknown[]][] => [
    ["save_match_result", [done[season], 0, result]],
    ["save_fixture", [C, fixture(season)]],
    ["save_fixture", [C, fixture(SPRING, { id: match[season], revision: 0 })]],
    ["set_fixture_removed", [match[season], 0, true]],
    ["save_match_lineup", [match[season], 1, {}, false]],
    ["unshare_match_lineup", [match[season], 1]],
    ["add_match_guest", [match[season], 0, pOwner, null, false]],
    ["remove_match_guest", [match[season], 0, pGuest]],
    ["save_match_story", [done[season], 0, 0, "Recap", null, "off"]],
    ["use_league_fixture", [match[season], 0]],
    ["set_season_complete", [season, 0, true]],
    ["update_season_details", [season, 0, {}]],
    ["configure_manual_standings", [season, 0, false, []]],
    ["write_manual_league_result", [season, 0, {}, false]],
    ["get_manual_league_results", [season]],
    ["preview_season_player_removal", [season, pLee]],
    ["remove_season_player", [season, pLee, {}]],
    ["save_roster_player", [C, season, player("Intruder")]],
    ["request_league_sync", [C, season]],
  ];
  await t.test("a captain cannot reach another season by sending requests directly", async () => {
    for (const [user, targets] of [[SAM, [FALL, SUMMER]], [LEE, seasons], [OUT, seasons], [GUEST, seasons]] as const) {
      await as(user);
      for (const season of targets)
        for (const [name, args] of writes(season))
          await assert.rejects(rpc(name, args), denied, `${name} should refuse`);
    }
    await as(SAM);
    for (const [name, args] of [
      ["create_club_season", [C, { id: id(9, 1) }, null]],
      ["delete_club_season", [SPRING, 0, "Season 0"]],
      ["revoke_player_access", [C, pLee]],
      ["link_captain_profile", [C, pFall]],
      ["request_league_sync", [C]],
      ["set_owner_invite", [C, pSam, true]],
      ["remove_club_owner", [C, pOwner]],
    ] as [string, unknown[]][])
      await assert.rejects(rpc(name, args), /Owner access required/, name);
    // A mismatched club and season is refused too.
    await assert.rejects(rpc("save_roster_player", [OTHER, SPRING, player("Swap")]));
    await admin();
    assert.equal((await db.query("select 1 from players where name='Intruder'")).rows.length, 0);
  });

  await t.test("a captain runs their own season", async () => {
    await as(SAM);
    await rpc("save_match_result", [done[SPRING], 0, { ...result, published: false }]);
    assert.equal((await db.query("select * from match_drafts")).rows.length, 1);
    await rpc("save_match_result", [done[SPRING], 0, result]);
    await rpc("save_match_story", [done[SPRING], 1, 0, "Good win", null, "off"]);
    assert.ok((await rpc("get_match_story", [done[SPRING]])).editor);
    await rpc("save_fixture", [C, fixture(SPRING)]);
    const added = await rpc("save_roster_player", [C, SPRING, player("Spring Signing", {
      captainDetails: { email: "signing@example.test", revision: 0 },
    })]);
    const guest = await rpc("add_match_guest", [match[SPRING], 0, pFall, null, false]);
    await rpc("remove_match_guest", [match[SPRING], guest.revision, pFall]);
    await rpc("remove_season_player", [SPRING, added, await rpc("preview_season_player_removal", [SPRING, added])]);
    await rpc("set_season_complete", [SPRING, 0, true]);
    // A finished season stays editable by its captain.
    await rpc("set_season_complete", [SPRING, 1, false]);
    const club = await rpc("get_captain_club", [C]);
    assert.equal(club.seasons.length, 3);
    await as(LEE);
    await assert.rejects(rpc("get_captain_club", [C]), denied);
    assert.equal((await rpc("get_match_story", [done[SPRING]])).editor, undefined);
  });

  await t.test("any captain reads contacts, but edits only players in their seasons", async () => {
    const directory = async () =>
      Object.fromEntries((await rpc("get_player_directory", [C])).map((p: any) => [p.id, p]));
    await as(SAM);
    const list = await directory();
    assert.equal(list[pFall].captainDetails.relationshipNote, "Fall note");
    assert.deepEqual([list[pFall].canEdit, list[pLee].canEdit], [false, true]);
    await assert.rejects(rpc("save_player_details", [C, pFall, 0, { phone: "1" }]), /seasons you captain/);
    await rpc("save_player_details", [C, pLee, 0, { phone: "555-0100" }]);
    await as(LEE);
    assert.equal((await directory())[pFall].captainDetails, undefined);
  });

  await t.test("teammates suggest lineups and RSVP only where they play", async () => {
    await as(LEE);
    await rpc("save_match_rsvp", [match[SPRING], "maybe"]);
    await assert.rejects(rpc("save_match_rsvp", [match[FALL], "in"]), /roster/);
    await assert.rejects(rpc("post_lineup_suggestion", [match[FALL], {}]), denied);
    // Allowed people reach lineup validation instead of an access error.
    await assert.rejects(rpc("post_lineup_suggestion", [match[SPRING], {}]), (e: Error) => !denied.test(e.message));
    await as(GUEST);
    await assert.rejects(rpc("post_lineup_suggestion", [match[SUMMER], {}]), (e: Error) => !denied.test(e.message));
    await assert.rejects(rpc("post_lineup_suggestion", [match[SPRING], {}]), denied);
  });

  await t.test("captains invite only their players and never receive a link into an existing account", async () => {
    await as(SAM);
    await assert.rejects(rpc("prepare_player_invite", [C, pFall, "fall@example.test"]), denied);
    assert.deepEqual((await rpc("get_player_accounts", [C])).map((a: any) => a.playerId), [pLee]);
    assert.equal((await rpc("prepare_player_invite", [C, pLee, "user2@example.test"])).type, "existing");
    const fresh = await rpc("save_roster_player", [C, SPRING, player("Fresh Face")]);
    const invite = await rpc("prepare_player_invite", [C, fresh, "fresh@example.test"]);
    assert.equal(invite.type, "invite");
    // Someone invited before who never signed in can still get a new link.
    await admin();
    await db.query("insert into auth.users(id,email) values($1,'fresh@example.test')", [NEW]);
    await as(SAM);
    assert.equal((await rpc("prepare_player_invite", [C, fresh, "fresh@example.test"])).type, "recovery");
    await as(OWNER);
    for (const [p, email] of [[pLee, "user2@example.test"], [pSam, "user1@example.test"], [pOwner, "user0@example.test"]])
      assert.equal((await rpc("prepare_player_invite", [C, p, email])).type, "existing");
  });

  await t.test("a removed captain is refused immediately and keeps their place in the squad", async () => {
    await as(OWNER);
    await rpc("set_season_captain", [SPRING, pSam, false]);
    await as(SAM);
    for (const [name, args] of writes(SPRING)) await assert.rejects(rpc(name, args), denied, name);
    assert.equal((await db.query("select * from match_drafts")).rows.length, 0);
    assert.deepEqual((await access()).teamSeasonIds, [FALL]);
    await rpc("save_match_rsvp", [match[FALL], "in"]);
  });

  await t.test("ownership needs acceptance and the last owner stays", async () => {
    await as(OWNER);
    await assert.rejects(rpc("remove_club_owner", [C, null]), /at least one owner/);
    await assert.rejects(rpc("revoke_player_access", [C, pOwner]), /owner/);
    await rpc("set_owner_invite", [C, pSam, true]);
    await as(LEE);
    await assert.rejects(rpc("answer_owner_invite", [C, true]), /no longer available/);
    await as(SAM);
    assert.deepEqual([(await access()).owner, (await access()).ownerInvite], [false, true]);
    await rpc("answer_owner_invite", [C, false]);
    await assert.rejects(rpc("answer_owner_invite", [C, true]), /no longer available/);
    await as(OWNER);
    await rpc("set_owner_invite", [C, pSam, true]);
    await as(SAM);
    await rpc("answer_owner_invite", [C, true]);
    assert.equal((await access()).owner, true);
    await rpc("save_fixture", [C, fixture(SUMMER)]);
    await as(OWNER);
    await rpc("remove_club_owner", [C, null]);
    assert.equal((await access()).owner, false);
    await assert.rejects(rpc("save_fixture", [C, fixture(SPRING)]), denied);
    await as(SAM);
    await assert.rejects(rpc("remove_club_owner", [C, pSam]), /at least one owner/);
  });

  await t.test("a new season carries forward only the captains the owner picks", async () => {
    await as(SAM);
    const input = {
      id: id(6, 9), source: "manual", year: 2027, term: "Spring", name: "Next", teamName: "Our FC", competition: "League",
      location: "NYC", leagueWebsite: "", timeZone: "America/New_York", format: "7v7", completed: false,
      manualStandings: false, teams: [], rosterPlayerIds: [], captainPlayerIds: [pLee],
    };
    const season = await rpc("create_club_season", [C, input, null]);
    await as(LEE);
    assert.deepEqual((await access()).captainSeasonIds, [season]);
    await as(SAM);
    await rpc("delete_club_season", [season, 0, "Next"]);
    await as(LEE);
    assert.deepEqual((await access()).captainSeasonIds, []);
  });

  await t.test("removing an account clears its roles, and changes are recorded privately", async () => {
    await as(SAM);
    await rpc("set_season_captain", [SUMMER, pLee, true]);
    await rpc("revoke_player_access", [C, pLee]);
    await admin();
    assert.equal((await db.query("select * from private.season_captains")).rows.length, 0);
    const actions = (await db.query<any>("select action from private.role_changes order by id")).rows.map((r) => r.action);
    assert.deepEqual(actions, [
      "captain_added", "captain_removed", "owner_invited", "owner_declined", "owner_invited", "owner_accepted",
      "owner_removed", "captain_added", "captain_added", "access_removed",
    ]);
    await as(LEE);
    assert.equal((await access()).member, false);
    await assert.rejects(rpc("get_team_club", [C]), denied);
  });
  await db.close();
});
