import assert from "node:assert/strict";
import test from "node:test";
import { needsSeasonLocation, seasonFieldLocation } from "../src/features/seasons/field-location";
import { seasonYears } from "../src/features/seasons/details";
import { seasonCalendar, type CalendarSnapshot } from "../supabase/functions/season-calendar/calendar";
import type { Match } from "../src/lib/types";

const seasonId = "10000000-0000-4000-8000-000000000001";
const clubId = "20000000-0000-4000-8000-000000000002";
const fixture: Match = {
  id: "match-1",
  seasonId,
  opponent: "Opponents",
  opponentCode: "OP",
  venue: "Field 3",
  round: 1,
  color: "#543854",
  status: "scheduled",
  home: true,
  kickoff: "2027-02-11T20:30:00-05:00",
  revision: 2,
};
const snapshot = {
  seasons: [{ id: seasonId, name: "Winter 2027", teamName: "Mauve, FC", location: "BBP Pier 5" }],
  matches: [
    { ...fixture, opponent: "Équipe 🏟️ ".repeat(12) + ";\nLOCATION:other" },
    { ...fixture, id: "other-season", seasonId: "other" },
    { ...fixture, id: "undated", kickoff: "2027-03-04" },
    { ...fixture, id: "postponed", status: "postponed" },
    { ...fixture, id: "cancelled", status: "cancelled" },
  ],
  players: [{ name: "Never included in the calendar" }],
} satisfies CalendarSnapshot & { players: { name: string }[] };

test("the season feed scopes fixtures, keeps revision-stable UIDs, and escapes iCalendar text", () => {
  const ics = seasonCalendar(snapshot, seasonId, new Date("2026-12-05T00:00:00Z"))!;
  const unfolded = ics.replace(/\r\n /g, "");
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  for (const line of ics.split("\r\n"))
    assert.ok(Buffer.byteLength(line, "utf8") <= 75);
  assert.match(unfolded, /UID:match-1@mauve-fc-prototype\r\n/);
  assert.match(unfolded, /DTSTART:20270212T013000Z\r\nDTEND:20270212T023000Z/);
  assert.ok(unfolded.includes("X-WR-CALNAME:Mauve\\, FC · Winter 2027"));
  assert.ok(unfolded.includes("\\;\\nLOCATION:other"));
  assert.ok(unfolded.includes("LOCATION:Field 3\\, BBP Pier 5"));
  assert.ok(unfolded.includes("STATUS:CANCELLED"));
  assert.doesNotMatch(unfolded, /other-season|undated|postponed|Never included/);
  assert.equal(seasonCalendar(snapshot, "missing"), undefined);

  const changed = seasonCalendar(
    { ...snapshot, matches: [{ ...fixture, revision: 3, kickoff: "2027-02-19T02:30:00Z" }] },
    seasonId,
  );
  assert.match(changed!, /UID:match-1@mauve-fc-prototype/);
  assert.match(changed!, /SEQUENCE:3\r\nDTSTART:20270219T023000Z/);
});

test("the calendar endpoint requires only a public season URL and drops caller authorization", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Deno");
  const originalFetch = globalThis.fetch;
  let handler: (request: Request) => Promise<Response> = async () => {
    throw new Error("Missing calendar handler");
  };
  Object.defineProperty(globalThis, "Deno", {
    configurable: true,
    value: {
      serve(callback: typeof handler) { handler = callback; },
      env: {
        get(name: string) {
          const variables: Record<string, string> = {
            SUPABASE_URL: "https://backend.example",
            SUPABASE_PUBLISHABLE_KEYS: '{"default":"public-test-key"}',
          };
          return variables[name];
        },
      },
    },
  });
  let requests = 0;
  globalThis.fetch = async (input, init) => {
    requests++;
    assert.equal(input, "https://backend.example/rest/v1/rpc/get_public_club");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("apikey"), "public-test-key");
    assert.equal(headers.get("authorization"), null);
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), { p_club_id: clubId });
    return Response.json(snapshot);
  };
  try {
    await import(new URL("../supabase/functions/season-calendar/index.ts", import.meta.url).href);
    const feed = `https://example.test/season-calendar?club=${clubId}&season=${seasonId}`;
    assert.equal((await handler(new Request(feed, { method: "POST" }))).status, 405);
    assert.equal((await handler(new Request("https://example.test/season-calendar"))).status, 400);
    assert.equal(requests, 0);
    const response = await handler(new Request(feed, { headers: { Authorization: "Bearer synthetic" } }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "text/calendar; charset=utf-8");
    assert.match(await response.text(), /BEGIN:VCALENDAR/);
    const head = await handler(new Request(feed, { method: "HEAD" }));
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    assert.equal((await handler(new Request(feed.replace(seasonId, clubId)))).status, 404);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous) Object.defineProperty(globalThis, "Deno", previous);
    else Reflect.deleteProperty(globalThis, "Deno");
  }
});

test("the map follows a next match, otherwise uses an archive venue and avoids an ambiguous field number", () => {
  const next = {
    ...fixture,
    venue: "Chelsea Piers Brooklyn Field House (CPFH) (Field 1 (CPFH-1))",
  };
  assert.deepEqual(seasonFieldLocation("Chelsea Piers Prospect Heights", [next], next), {
    name: "Chelsea Piers Field House Brooklyn",
    query: "Chelsea Piers Field House Brooklyn, 601 Dean St, Brooklyn, NY",
    detail: "Field 1",
  });
  assert.equal(seasonFieldLocation("BBP Pier 5", [fixture, fixture, next])?.detail, "Field 3");
  assert.equal(seasonFieldLocation(undefined, [fixture]), undefined);
  assert.match(
    seasonFieldLocation("", [fixture], undefined, "https://nycsoccer.leagueapps.com/leagues/5162244/schedule")!.query,
    /Brooklyn Bridge Park Pier 5 Soccer Fields/,
  );
});

test("imports ask for a location only when games list bare field numbers", () => {
  assert.equal(needsSeasonLocation(["Field 3", "Field 2"]), true);
  assert.equal(needsSeasonLocation(["TBD", ""]), true);
  assert.equal(needsSeasonLocation(["Pier 5 (BBP) (Brooklyn Field (BBP-1))", "TBD"]), false);
});

test("the year dropdown runs newest first and keeps an older saved year", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  assert.deepEqual(seasonYears(2026, now).slice(0, 2), [2027, 2026]);
  assert.equal(seasonYears(2026, now).at(-1), 1990);
  assert.equal(seasonYears(1984, now).at(-1), 1984);
});
