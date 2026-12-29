import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { mauveSlug, reservedSlugs, clubSlugFrom } from "../src/lib/club-path";

const id = (n: number, i: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(i).padStart(12, "0")}`;
const MAUVE = id(1, 1), NEW = id(1, 2), THIRD = id(1, 3);
const OPERATOR = id(3, 1), FOUNDER = id(3, 2), OUTSIDER = id(3, 3), UNVERIFIED = id(3, 4);

test("starting a club", async (t) => {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;$$;
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
    create schema net;create table net.sent(at timestamptz default clock_timestamp(),body jsonb);
    create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer) returns bigint language sql as $$insert into net.sent(body) values(body) returning 1::bigint;$$;
    alter default privileges in schema public grant execute on functions to anon,authenticated;`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const files = (await readdir(dir))
    .filter((n) => n.endsWith(".sql") && !n.endsWith("_leagueapps_hourly_refresh.sql"))
    .sort();
  const change = files.find((n) => n.endsWith("_club_addresses_and_setup.sql"))!;
  for (const file of files.filter((n) => n < change))
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values('${OPERATOR}','op@example.test',now()),
    ('${FOUNDER}','Founder@example.test',now()),('${OUTSIDER}','out@example.test',now()),('${UNVERIFIED}','later@example.test',null);
    insert into clubs(id,name,published) values('${MAUVE}','Mauve FC',true);
    insert into club_memberships(club_id,user_id,role) values('${MAUVE}','${OPERATOR}','owner');`);
  await db.exec(await readFile(new URL(change, dir), "utf8"));

  const as = (user: string) =>
    db.exec(`reset role;select set_config('request.jwt.claim.sub','${user}',false);set role ${user ? "authenticated" : "anon"};`);
  const admin = () => db.exec("reset role;select set_config('request.jwt.claim.sub','',false);");
  const rpc = async (name: string, args: unknown[] = []) =>
    (await db.query<any>(`select ${name}(${args.map((_, i) => "$" + (i + 1)).join(",")}) data`, args)).rows[0].data;

  await t.test("the existing club keeps its address and its owner runs the site", async () => {
    await as("");
    const club = await rpc("find_club", [mauveSlug]);
    assert.deepEqual(club, { id: MAUVE, name: "Mauve FC", slug: "mauve-fc", color: "mauve", published: true });
    await as(OPERATOR);
    const access = await rpc("get_team_access", [null]);
    assert.deepEqual([access.member, access.operator, access.canStartClub], [false, true, true]);
    assert.deepEqual(access.clubs, [{ ...club, owner: true }]);
  });

  await t.test("only invited people with a verified email can start one", async () => {
    for (const user of [FOUNDER, OUTSIDER, UNVERIFIED]) {
      await as(user);
      assert.equal((await rpc("get_team_access", [null])).canStartClub, false);
      await assert.rejects(rpc("create_club", [NEW, "Penguins", "penguins", "navy"]), /need an invitation/);
    }
    await as("");
    await assert.rejects(rpc("create_club", [NEW, "Penguins", "penguins", "navy"]));
    await as(OPERATOR);
    assert.equal((await rpc("prepare_club_founder_invite", ["founder@example.test"])).type, "existing");
    const later = await rpc("prepare_club_founder_invite", ["later@example.test"]);
    assert.deepEqual([later.type, later.accountId], ["recovery", UNVERIFIED]);
    assert.equal((await rpc("prepare_club_founder_invite", ["new@example.test"])).type, "invite");
    await as(UNVERIFIED);
    await assert.rejects(rpc("create_club", [NEW, "Penguins", "penguins", "navy"]), /need an invitation/);
  });

  await t.test("operator tools refuse everyone else", async () => {
    await as(FOUNDER);
    for (const [name, args] of [
      ["get_site_admin", []], ["set_imports_paused", [true]],
      ["prepare_club_founder_invite", ["a@example.test"]],
      ["cancel_club_founder_invite", ["new@example.test", id(1, 9)]],
    ] as const)
      await assert.rejects(rpc(name, [...args]), /site operator/, name);
  });

  await t.test("addresses are checked, and nothing is left behind when one is refused", async () => {
    await as(FOUNDER);
    for (const [slug, reason] of [
      ["login", /reserved/], ["mauve-fc", /already taken/], ["Penguins", /lowercase/],
      ["ab", /3 to 40/], ["a--b", /lowercase/], ["-abc", /lowercase/], ["a/b/c", /lowercase/], [null, /3 to 40/],
    ] as const)
      await assert.rejects(rpc("create_club", [NEW, "Penguins", slug, "navy"]), reason, String(slug));
    await assert.rejects(rpc("create_club", [NEW, " ", "penguins", "navy"]), /club name/);
    await assert.rejects(rpc("create_club", [NEW, "Penguins", "penguins", "sparkly"]));
    await admin();
    assert.equal((await db.query<any>("select count(*)::int n from clubs")).rows[0].n, 1);
  });

  await t.test("the site and the database reserve the same names", async () => {
    const taken = new Set(reservedSlugs);
    for (const page of await readdir(new URL("../src/app/", import.meta.url), { withFileTypes: true }))
      if (page.isDirectory() && !page.name.startsWith("["))
        assert.ok(taken.has(page.name), `${page.name} is a page, so no club can take it`);
    await as(FOUNDER);
    for (const slug of reservedSlugs.filter((s) => s.length > 2))
      await assert.rejects(rpc("create_club", [NEW, "Penguins", slug, "navy"]), /reserved/, slug);
    assert.equal(clubSlugFrom("  FC Köln & Friends! "), "fc-koln-friends");
  });

  await t.test("one invitation starts one private club, even when repeated", async () => {
    await as(FOUNDER);
    for (let i = 0; i < 2; i++)
      assert.equal(await rpc("create_club", [NEW, " Penguins ", "penguins", "navy"]), "penguins");
    const access = await rpc("get_team_access", [NEW]);
    assert.deepEqual([access.owner, access.operator, access.canStartClub], [true, false, false]);
    assert.deepEqual(access.clubs, [
      { id: NEW, name: "Penguins", slug: "penguins", color: "navy", published: false, owner: true },
    ]);
    await assert.rejects(rpc("create_club", [THIRD, "Second", "second-club", "navy"]), /need an invitation/);
    assert.deepEqual((await rpc("get_captain_club", [NEW])).seasons, []);
    await assert.rejects(rpc("get_captain_club", [MAUVE]));
    for (const viewer of ["", OUTSIDER, OPERATOR]) {
      await as(viewer);
      assert.equal(await rpc("find_club", ["penguins"]), null, "private looks the same as unknown");
      await assert.rejects(rpc("get_public_club", [NEW]), /Club not found/);
    }
    assert.equal(await rpc("find_club", ["no-such-club"]), null);
  });

  await t.test("a renamed club keeps its old address", async () => {
    await as(OPERATOR);
    await assert.rejects(rpc("update_club", [NEW, "Taken over", "penguins", "red"]), /Owner access/);
    await assert.rejects(rpc("set_club_published", [NEW, true]), /Owner access/);
    await as(FOUNDER);
    await rpc("update_club", [NEW, "Penguins United", "penguins-united", "teal"]);
    await rpc("set_club_published", [NEW, true]);
    await as("");
    for (const slug of ["penguins", "PENGUINS-united"])
      assert.deepEqual(await rpc("find_club", [slug]), {
        id: NEW, name: "Penguins United", slug: "penguins-united", color: "teal", published: true,
      });
    await as(OPERATOR);
    await assert.rejects(rpc("create_club", [THIRD, "Copycats", "penguins", "red"]), /already taken/);
    assert.equal(await rpc("create_club", [THIRD, "Third", "third-club", "red"]), "third-club");
    assert.equal((await rpc("get_team_access", [null])).canStartClub, true);
    await as(FOUNDER);
    await rpc("update_club", [NEW, "Penguins", "penguins", "teal"]);
    assert.equal((await rpc("find_club", ["penguins-united"])).slug, "penguins");
  });

  await t.test("LeagueApps checks are spread out and can be paused", async () => {
    await admin();
    const season = (i: number) => id(6, i);
    for (let i = 1; i <= 5; i++) {
      const club = [MAUVE, NEW, THIRD][i % 3];
      await db.exec(`insert into seasons(id,club_id,name,competition,format,year,term,team_name,completed,completed_at) values('${season(i)}','${club}','S${i}','L','7v7',2026,'Fall','T',${i === 5},${i === 5 ? "now()" : "null"});
        insert into private.league_sources(club_id,season_id,program_id,team_id,team_name,last_attempt) values('${club}','${season(i)}','${i}','${i}','T',${i === 1 ? "now()-interval '30 minutes'" : `now()-interval '${i} hours'`});`);
    }
    const due = async () => (await db.query<any>("select private.dispatch_due_league_syncs() n")).rows[0].n;
    const sent = async () => (await db.query<any>("select count(*)::int n from net.sent")).rows[0].n;
    await as(OPERATOR);
    await rpc("set_imports_paused", [true]);
    assert.equal((await rpc("get_site_admin")).importsPaused, true);
    await assert.rejects(rpc("request_league_sync", [MAUVE, season(3)]), /paused/);
    await admin();
    assert.equal(await due(), 0);
    assert.equal(await sent(), 0);
    await as(OPERATOR);
    await rpc("set_imports_paused", [false]);
    await admin();
    assert.equal(await due(), 2, "at most two at a time");
    const waited = await db.query<any>("select season_id from private.league_runs order by season_id");
    assert.deepEqual(waited.rows.map((r) => r.season_id), [season(3), season(4)], "longest wait first");
    assert.equal(await due(), 1, "then the rest, skipping recent and finished seasons");
    assert.equal(await due(), 0);
    assert.equal(await sent(), 3);
  });
  await db.close();
});
