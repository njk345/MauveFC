import type {
  Match,
  PrototypeData,
  Result,
  SeasonPlayerRecord,
} from "@/lib/types";

// Browser-local equivalent of the remove_season_player database function.
// The sample club has no saved lineups or MVP awards.
export function seasonPlayerRecord(
  data: PrototypeData,
  seasonId: string,
  playerId: string,
): SeasonPlayerRecord {
  const own = (matches: Match[]) =>
    matches.flatMap((match) =>
      match.seasonId === seasonId
        ? (match.result?.stats || []).filter((s) => s.playerId === playerId)
        : [],
    );
  const counted = own(
    data.matches.filter(
      (match) => match.status === "completed" && match.result?.published,
    ),
  );
  return {
    appearances: counted.filter((s) => s.appeared).length,
    goals: counted.reduce((total, s) => total + s.goals, 0),
    assists: counted.reduce((total, s) => total + (s.assists ?? 0), 0),
    hiddenGames: own(data.removedFixtures || []).filter(
      (s) => s.appeared || s.goals > 0 || (s.assists ?? 0) > 0,
    ).length,
    lineups: 0,
    awards: 0,
  };
}

// Official scores stay, so a complete record becomes partial when one of its
// contributors is removed.
export function resultWithoutPlayer<T extends Result>(
  result: T,
  playerId: string,
): T {
  const own = result.stats.find((s) => s.playerId === playerId);
  if (!own) return result;
  return {
    ...result,
    stats: result.stats.filter((s) => s.playerId !== playerId),
    attendance:
      result.attendance === "complete" && own.appeared
        ? "partial"
        : result.attendance,
    scorers:
      result.scorers === "complete" && own.goals > 0
        ? "partial"
        : result.scorers,
    assists:
      result.assists === "complete" && (own.assists ?? 0) > 0
        ? "partial"
        : result.assists,
  };
}

export function withoutSeasonPlayer(
  data: PrototypeData,
  seasonId: string,
  playerId: string,
): PrototypeData {
  const seasonMatchIds = new Set(
    [...data.matches, ...(data.removedFixtures || [])]
      .filter((match) => match.seasonId === seasonId)
      .map((match) => match.id),
  );
  function clean<T extends Match>(match: T): T {
    if (!seasonMatchIds.has(match.id)) return match;
    return {
      ...match,
      ...(match.guestPlayerIds
        ? { guestPlayerIds: match.guestPlayerIds.filter((id) => id !== playerId) }
        : {}),
      ...(match.result
        ? { result: resultWithoutPlayer(match.result, playerId) }
        : {}),
    };
  }
  return {
    ...data,
    roster: data.roster?.filter(
      (entry) => entry.seasonId !== seasonId || entry.playerId !== playerId,
    ),
    matches: data.matches.map(clean),
    removedFixtures: data.removedFixtures?.map(clean),
    drafts: Object.fromEntries(
      Object.entries(data.drafts || {}).map(([id, draft]) => [
        id,
        seasonMatchIds.has(id) ? resultWithoutPlayer(draft, playerId) : draft,
      ]),
    ),
  };
}
