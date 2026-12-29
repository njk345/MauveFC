import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { MatchStory } from "../src/lib/supabase/match-story";

test("recaps are public and MVP votes stay private, eligible, and unique", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
  const [club, other, season, match, captain, member, outsider, unlinked, starter, guest, absent] =
    Array.from({ length: 11 }, (_, i) => id(i + 1));

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;$$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const filename of (await readdir(directory)).sort()) {
    if (filename.endsWith(".sql") && !filename.endsWith("_leagueapps_hourly_refresh.sql"))
      await db.exec(await readFile(new URL(filename, directory), "utf8"));
  }
  await db.exec(`
    insert into clubs(id, name,published) values ('${club}', 'Club',true), ('${other}', 'Other',true);
    insert into auth.users(id) values ('${captain}'), ('${member}'), ('${outsider}'), ('${unlinked}');
    insert into seasons(id,club_id,name,competition,format) values ('${season}','${club}','Season','League','7v7');
    insert into matches(id,club_id,season_id,opponent,opponent_code,venue,round,status,revision)
      values ('${match}','${club}','${season}','Visitors','VIS','Pitch',1,'completed',1);
    insert into players(id,club_id,name,number,position,initials) values
      ('${starter}','${club}','Private Starter',9,'Forward','PS'),
      ('${guest}','${club}','Private Guest',3,'Defender','PG'),
      ('${absent}','${club}','Absent Player',7,'Midfielder','AP');
    insert into club_memberships(club_id,user_id,role,player_id) values
      ('${club}','${captain}','owner',null), ('${club}','${member}','player','${starter}'),
      ('${club}','${unlinked}','player',null), ('${other}','${outsider}','owner',null);
    insert into season_roster(club_id,season_id,player_id) values
      ('${club}','${season}','${starter}'), ('${club}','${season}','${absent}');
    insert into private.match_guests(club_id,match_id,player_id) values ('${club}','${match}','${guest}');
    insert into match_results(match_id,club_id,home,away,on_field_home,on_field_away,basis,attendance,scorers,assists,own_goals,published)
      values ('${match}','${club}',2,1,2,1,'played','complete','unrecorded','unrecorded',0,true);
    insert into match_player_stats(club_id,match_id,player_id,appeared) values
      ('${club}','${match}','${starter}',true), ('${club}','${match}','${guest}',true),
      ('${club}','${match}','${absent}',false);
  `);

  const role = async (name: "anon" | "authenticated", user = "") =>
    db.exec(`reset role; select set_config('request.jwt.claim.sub','${user}',false); set role ${name};`);
  const read = async () =>
    (await db.query<{ story: MatchStory }>("select get_match_story($1) as story", [match])).rows[0].story;
  const save = async (revision: number, status: string, pick = guest) =>
    (await db.query<{ story: MatchStory }>("select save_match_story($1,1,$2,$3,$4,$5) as story",
      [match, revision, "  A late goal won it.  ", pick, status])).rows[0].story;
  const vote = async (candidate: string) =>
    (await db.query<{ story: MatchStory }>("select cast_match_mvp_vote($1,$2) as story",
      [match, candidate])).rows[0].story;

  await role("anon");
  assert.deepEqual(await read(), { recap: "" });
  await assert.rejects(save(0, "open"), /permission denied/);

  await role("authenticated", captain);
  await assert.rejects(save(0, "open", absent), /recorded attendance/);
  const opened = await save(0, "open");
  assert.equal(opened.editor?.revision, 1);
  assert.deepEqual(opened.awards?.captainPick, { id: guest, name: "Private Guest" });
  assert.deepEqual(opened.awards?.candidates.map(({ id }) => id), [guest, starter]);
  await assert.rejects(save(0, "closed"), /changed/);
  await assert.rejects(vote(guest), /eligible for this fixture/);
  await assert.rejects(db.query("select * from private.match_mvp_votes"), /permission denied/);

  await role("authenticated", member);
  await assert.rejects(save(1, "closed"), /Captain access required/);
  await assert.rejects(vote(absent), /recorded attendance/);
  assert.equal((await vote(guest)).awards?.myVote, guest);
  assert.equal((await vote(starter)).awards?.myVote, starter);
  assert.deepEqual((await read()).awards?.tally, []);
  assert.equal((await read()).editor, undefined);

  for (const user of [outsider, unlinked]) {
    await role("authenticated", user);
    await assert.rejects(vote(guest), /access required|eligible for this fixture/);
  }

  await role("authenticated", captain);
  assert.deepEqual((await read()).awards?.tally, []);
  const closed = await save(1, "closed");
  assert.deepEqual(closed.awards?.tally, [{ id: starter, name: "Private Starter", votes: 1 }]);
  assert.equal(closed.awards?.myVote, null);

  await role("authenticated", member);
  await assert.rejects(vote(guest), /Voting is closed/);
  assert.deepEqual((await read()).awards?.tally, closed.awards?.tally);

  await role("authenticated", outsider);
  assert.deepEqual(await read(), { recap: "A late goal won it." });
  await role("anon");
  assert.deepEqual(await read(), { recap: "A late goal won it." });

  await db.exec("reset role");
  await db.query("update match_player_stats set appeared=false where match_id=$1 and player_id=$2", [match, starter]);
  await role("authenticated", member);
  assert.deepEqual((await read()).awards?.tally, []);

  await db.exec("reset role");
  await db.query("update matches set removed_at=now() where id=$1", [match]);
  await role("authenticated", captain);
  assert.deepEqual(await read(), { recap: "" });
  await assert.rejects(save(2, "off"), /Publish the match result/);
});
