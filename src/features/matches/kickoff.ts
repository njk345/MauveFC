import type { Match, Result } from "@/lib/types";

function kicksOffLater(match: Match, now: number) {
  return !!match.kickoff && Date.parse(match.kickoff) > now;
}

export function rsvpsOpen(match: Match, now = Date.now()) {
  return (
    match.status === "scheduled" &&
    (!match.kickoff || kicksOffLater(match, now))
  );
}

/**
 * A played score cannot exist before kickoff. Forfeits and league adjustments
 * can be decided early, and an already published result stays correctable.
 */
export function publishBlockedUntilKickoff(
  match: Match,
  result: Pick<Result, "basis">,
  now = Date.now(),
) {
  return (
    result.basis === "played" &&
    !match.result?.published &&
    kicksOffLater(match, now)
  );
}

/**
 * The game a captain most likely wants to report: the oldest one still waiting
 * for a result, then the latest published one, then the next to be played.
 * Expects fixtures ordered oldest first.
 */
export function defaultReportMatch(
  fixtures: Match[],
  now = Date.now(),
): Match | undefined {
  return (
    fixtures.find(
      (m) =>
        m.status === "scheduled" &&
        !m.result?.published &&
        !!m.kickoff &&
        !kicksOffLater(m, now),
    ) ||
    fixtures.findLast((m) => m.result?.published) ||
    fixtures.find((m) => m.status === "scheduled") ||
    fixtures[0]
  );
}
