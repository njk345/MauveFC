import assert from "node:assert/strict";
import test from "node:test";

test("static exports omit player identities even when the live snapshot includes public players", async (t) => {
  const settings = {
    NEXT_PUBLIC_SUPABASE_URL: "https://club.example.test",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-key",
    NEXT_PUBLIC_MAUVE_CLUB_ID: "fixture-club",
  };
  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const snapshot = {
    players: [{ id: "public-player", name: "Public Player", bio: "Public bio" }],
    roster: [{ seasonId: "season", playerId: "public-player" }],
    seasons: [{ id: "season", name: "Fall" }],
    matches: [
      { id: "played", result: { home: 3, away: 1, published: true, stats: [{ playerId: "public-player", goals: 1 }] } },
      { id: "upcoming" },
    ],
  };
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.match(String(input), /\/rest\/v1\/rpc\/get_public_club$/);
    assert.match(init?.cache ?? "", /^(no-store|force-cache)$/);
    return Response.json(snapshot);
  });
  const { readPublicClub } = await import("../src/lib/supabase/repository");
  const bootstrap = await readPublicClub(true);
  assert.deepEqual(bootstrap.players, []);
  assert.deepEqual(bootstrap.roster, []);
  assert.deepEqual(bootstrap.matches[0].result, { home: 3, away: 1, published: true, stats: [] });
  assert.deepEqual(bootstrap.matches[1], { id: "upcoming" });
  assert.deepEqual(bootstrap.seasons, snapshot.seasons);
  assert.doesNotMatch(JSON.stringify(bootstrap), /public-player|Public Player|Public bio/);
  assert.deepEqual(await readPublicClub(), snapshot);
});
