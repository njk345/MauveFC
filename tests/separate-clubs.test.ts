import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const id = (n: number, i: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(i).padStart(12, "0")}`;
// The first club was public before this change. The second starts afterwards.
const OLD = id(1, 1), NEW = id(1, 2);
const OLD_OWNER = id(3, 1), NEW_OWNER = id(3, 2), ALEX = id(3, 3), UNVERIFIED = id(3, 4);
const pOldOwner = id(5, 1), pNewOwner = id(5, 2), pOldAlex = id(5, 3), pNewAlex = id(5, 4), pSpare = id(5, 5);
const seasonOf = { [OLD]: id(6, 1), [NEW]: id(6, 2) };
const matchOf = { [OLD]: id(7, 1), [NEW]: id(7, 2) };

test("clubs stay separate", async (t) => {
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
  const change = files.find((n) => n.endsWith("_separate_clubs.sql"))!;
  for (const file of files.filter((n) => n < change))
    await db.exec(await readFile(new URL(file, dir), "utf8"));

  const as = (user: string) =>
    db.exec(`reset role;select set_config('request.jwt.claim.sub','${user}',false);set role ${user ? "authenticated" : "anon"};`);
  const admin = () => db.exec("reset role;select set_config('request.jwt.claim.sub','',false);");
  const rpc = async (name: string, args: unknown[]) =>
    (await db.query<any>(
      `select ${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) data`, args,
    )).rows[0].data;
  const addClub = (club: string, owner: string, ownerPlayer: string, player: string) =>
    db.exec(`
      insert into clubs(id,name) values('${club}','Club ${club === OLD ? "Old" : "New"}');
      insert into players(id,club_id,name,number,position,initials,is_public) values
        ('${ownerPlayer}','${club}','Owner Person',1,'Midfielder','OP',true),('${player}','${club}','Alex Player',2,'Midfielder','AP',true);
      insert into club_memberships(club_id,user_id,role,player_id) values('${club}','${owner}','owner','${ownerPlayer}');
      insert into seasons(id,club_id,name,competition,format,year,term,team_name) values('${seasonOf[club]}','${club}','Fall','League','7v7',2026,'Fall','FC');
      insert into season_roster(club_id,season_id,player_id) values('${club}','${seasonOf[club]}','${ownerPlayer}'),('${club}','${seasonOf[club]}','${player}');
      insert into matches(id,club_id,season_id,opponent,opponent_code,venue,round,kickoff,status) values
        ('${matchOf[club]}','${club}','${seasonOf[club]}','Rivals','RV','Pitch',1,'2026-01-01T20:00:00Z','completed');
      insert into match_results(match_id,club_id,home,away,on_field_home,on_field_away,basis,attendance,scorers,assists,own_goals,published) values
        ('${matchOf[club]}','${club}',2,1,2,1,'played','complete','complete','complete',0,true);
      insert into match_player_stats(club_id,match_id,player_id,appeared,goals,assists) values('${club}','${matchOf[club]}','${ownerPlayer}',true,2,0);
      insert into private.match_recaps(match_id,club_id,recap,poll_status) values('${matchOf[club]}','${club}','A fine win.','off');`);

  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values
    ('${OLD_OWNER}','old@example.test',now()),('${NEW_OWNER}','new@example.test',now()),
    ('${ALEX}','Alex@example.test',now()),('${UNVERIFIED}','later@example.test',null);`);
  await addClub(OLD, OLD_OWNER, pOldOwner, pOldAlex);
  const publicReads = (club: string) => [
    ["get_public_club", [club]],
    ["get_season_stats", [club, seasonOf[club]]],
    ["get_archive_stats", [club, [seasonOf[club]]]],
  ] as const;
  const tables = ["matches", "match_results", "match_player_stats", "players"];
  const direct = async (club: string) => {
    const counts = [];
    const ids = { matches: matchOf[club], match_results: matchOf[club], match_player_stats: matchOf[club] } as Record<string, string>;
    for (const table of tables)
      counts.push((await db.query<any>(
        table === "players"
          ? `select count(id)::int n from players where id in ('${pOldOwner}','${pNewOwner}') and id='${club === OLD ? pOldOwner : pNewOwner}'`
          : `select count(${table === "matches" ? "id" : "match_id"})::int n from ${table} where ${table === "matches" ? "id" : "match_id"}='${ids[table]}'`,
      )).rows[0].n);
    for (const view of ["public_season_totals", "public_player_season_totals"])
      counts.push((await db.query<any>(`select count(*)::int n from ${view} where club_id='${club}'`)).rows[0].n);
    return counts;
  };

  await as("");
  const before: any[] = [];
  for (const [name, args] of publicReads(OLD)) before.push(await rpc(name, [...args]));
  before.push(await rpc("get_match_story", [matchOf[OLD]]), await direct(OLD));
  await admin();
  await db.exec(await readFile(new URL(change, dir), "utf8"));
  await addClub(NEW, NEW_OWNER, pNewOwner, pNewAlex);

  await t.test("a club that was public looks exactly the same to visitors", async () => {
    await as("");
    const after = [];
    for (const [name, args] of publicReads(OLD)) after.push(await rpc(name, [...args]));
    after.push(await rpc("get_match_story", [matchOf[OLD]]), await direct(OLD));
    assert.deepEqual(after, before);
    assert.deepEqual(after.at(-1), [1, 1, 1, 1, 1, 1]);
  });

  await t.test("a new club is hidden from visitors and from other clubs", async () => {
    for (const viewer of ["", OLD_OWNER]) {
      await as(viewer);
      for (const [name, args] of publicReads(NEW))
        await assert.rejects(rpc(name, [...args]), /Club not found/, name);
      assert.deepEqual(await rpc("get_match_story", [matchOf[NEW]]), { recap: "" });
      assert.deepEqual(await direct(NEW), [0, 0, 0, 0, 0, 0]);
    }
    await assert.rejects(rpc("get_public_club", [id(1, 9)]), /Club not found/, "a missing club looks the same");
  });

  await t.test("its own members can read it", async () => {
    await as(NEW_OWNER);
    for (const [name, args] of publicReads(NEW)) assert.ok(await rpc(name, [...args]), name);
    assert.equal((await rpc("get_match_story", [matchOf[NEW]])).recap, "A fine win.");
    assert.deepEqual(await direct(NEW), [1, 1, 1, 1, 1, 1]);
  });

  await t.test("publishing a club opens only what visitors may see", async () => {
    await admin();
    await db.exec(`update clubs set published=true where id='${NEW}'`);
    await as("");
    for (const [name, args] of publicReads(NEW)) assert.ok(await rpc(name, [...args]), name);
    await admin();
    await db.exec(`update clubs set published=false where id='${NEW}'`);
  });

  await t.test("an owner has no private access to another club", async () => {
    await as(OLD_OWNER);
    for (const [name, args] of [
      ["get_captain_club", [NEW]], ["get_team_club", [NEW]], ["get_lineup_posts", [NEW]],
      ["get_player_directory", [NEW]], ["get_member_player_profiles", [NEW]], ["get_player_accounts", [NEW]],
      ["get_my_player_profile", [NEW]], ["get_member_profile_extras", [NEW, pNewAlex]],
      ["get_player_lineup_roles", [NEW, pNewAlex]], ["prepare_player_invite", [NEW, pNewAlex, "x@example.test"]],
      ["save_match_rsvp", [matchOf[NEW], "in"]], ["request_league_sync", [NEW, seasonOf[NEW]]],
      ["revoke_player_access", [NEW, pNewAlex]], ["set_season_captain", [seasonOf[NEW], pNewAlex, true]],
    ] as const)
      await assert.rejects(rpc(name, [...args]), name);
  });

  const invitations = async () => (await rpc("get_team_access", [OLD])).invitations;
  await t.test("each invitation is seen and answered on its own", async () => {
    await as(OLD_OWNER);
    const prepared = await rpc("prepare_player_invite", [OLD, pOldAlex, "alex@example.test"]);
    assert.equal(prepared.clubName, "Club Old");
    assert.deepEqual([prepared.type, prepared.accountId], ["existing", null]);
    await as(NEW_OWNER);
    await rpc("prepare_player_invite", [NEW, pNewAlex, "alex@example.test"]);

    await as(ALEX);
    const access = await rpc("get_team_access", [OLD]);
    assert.equal(access.member, false, "signing in joins nothing");
    assert.deepEqual(
      access.invitations.map((i: any) => [i.clubId, i.clubName, i.playerName, i.invitedBy]),
      [[NEW, "Club New", "Alex Player", "Owner Person"], [OLD, "Club Old", "Alex Player", "Owner Person"]],
    );
    const [fresh, old] = access.invitations;
    await assert.rejects(rpc("answer_player_invite", [OLD, fresh.generation, true]), /expired or was withdrawn/);
    await assert.rejects(rpc("answer_player_invite", [OLD, old.generation, null]), /Choose whether/);
    await rpc("answer_player_invite", [OLD, old.generation, true]);
    assert.equal((await rpc("get_team_access", [OLD])).playerId, pOldAlex);
    assert.equal((await rpc("get_team_access", [NEW])).member, false);
    await assert.rejects(rpc("get_team_club", [NEW]));
    assert.deepEqual((await invitations()).map((i: any) => i.clubId), [NEW]);

    await rpc("answer_player_invite", [NEW, fresh.generation, false]);
    assert.deepEqual(await invitations(), []);
    assert.equal((await rpc("get_team_access", [NEW])).member, false);
    await assert.rejects(rpc("answer_player_invite", [NEW, fresh.generation, true]), /expired or was withdrawn/);
    assert.equal((await rpc("get_team_access", [OLD])).member, true, "declining one club leaves the other alone");
  });

  await t.test("only the verified owner of an address can see or use its invitation", async () => {
    await admin();
    await db.exec(`insert into players(id,club_id,name,number,position,initials) values('${pSpare}','${OLD}','Spare',3,'Midfielder','SP')`);
    await as(OLD_OWNER);
    const { generation, type, accountId } = await rpc("prepare_player_invite", [OLD, pSpare, "later@example.test"]);
    assert.deepEqual([type, accountId], ["recovery", UNVERIFIED]);
    for (const user of [UNVERIFIED, NEW_OWNER]) {
      await as(user);
      assert.deepEqual(await invitations(), []);
      await assert.rejects(rpc("answer_player_invite", [OLD, generation, true]), /expired or was withdrawn/);
    }
    await as("");
    await assert.rejects(rpc("answer_player_invite", [OLD, generation, true]));
    await admin();
    await db.exec(`update auth.users set email_confirmed_at=now() where id='${UNVERIFIED}';
      update private.player_invites set expires_at=now()-interval '1 minute' where player_id='${pSpare}'`);
    await as(UNVERIFIED);
    assert.deepEqual(await invitations(), []);
    await assert.rejects(rpc("answer_player_invite", [OLD, generation, true]), /expired or was withdrawn/);
    await admin();
    await db.exec(`update private.player_invites set expires_at=now()+interval '1 day' where player_id='${pSpare}'`);
    await as(UNVERIFIED);
    await rpc("answer_player_invite", [OLD, generation, true]);
    assert.equal((await rpc("get_team_access", [OLD])).playerId, pSpare);
  });
  await db.close();
});
