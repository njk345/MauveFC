import assert from "node:assert/strict";
import test from "node:test";
import { defaultReportMatch, publishBlockedUntilKickoff, rsvpsOpen } from "../src/features/matches/kickoff";
import { blankResult } from "../src/features/matches/player-stats";
import type { Match } from "../src/lib/types";

const now = Date.parse("2026-12-25T20:00:00Z");
const fixture = (id: string, kickoff: string | null, fields: Partial<Match> = {}): Match => ({
  id, kickoff, seasonId: "season", opponent: id, opponentCode: "FC", color: "#657293",
  venue: "Pitch", round: 1, home: true, status: "scheduled", ...fields,
});
const published = { status: "completed" as const, result: { ...blankResult([]), published: true } };
const played = fixture("played", "2026-12-10T00:45:00Z", published);
const latest = fixture("latest", "2026-12-18T00:45:00Z", published);
const next = fixture("next", "2027-01-08T00:45:00Z");
const later = fixture("later", "2027-01-15T00:45:00Z");

test("a played score is blocked until kickoff", () => {
  const score = { basis: "played" as const };
  assert.equal(publishBlockedUntilKickoff(next, score, now), true);
  assert.equal(publishBlockedUntilKickoff(next, score, Date.parse(next.kickoff!)), false);
  assert.equal(publishBlockedUntilKickoff(fixture("unknown", null), score, now), false);
});

test("early forfeits, adjustments and corrections stay possible", () => {
  assert.equal(publishBlockedUntilKickoff(next, { basis: "forfeit" }, now), false);
  assert.equal(publishBlockedUntilKickoff(next, { basis: "adjusted" }, now), false);
  assert.equal(publishBlockedUntilKickoff({ ...next, ...published }, { basis: "played" }, now), false);
});

test("result entry opens on the oldest game awaiting a score, then the latest result", () => {
  const awaiting = fixture("awaiting", "2026-12-24T00:45:00Z");
  assert.equal(defaultReportMatch([played, latest, awaiting, next], now)?.id, "awaiting");
  assert.equal(defaultReportMatch([played, latest, next, later], now)?.id, "latest");
  assert.equal(defaultReportMatch([next, later], now)?.id, "next");
  assert.equal(defaultReportMatch([], now), undefined);
});

test("RSVPs close at kickoff and for postponed games", () => {
  assert.equal(rsvpsOpen(next, now), true);
  assert.equal(rsvpsOpen(played, now), false);
  assert.equal(rsvpsOpen({ ...next, status: "postponed" }, now), false);
  assert.equal(rsvpsOpen(next, Date.parse(next.kickoff!)), false);
});
