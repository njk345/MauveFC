import type { Match } from "@/lib/types";

type FieldLocation = { name: string; query: string; detail?: string };
const numberedField = /^(?:field|pitch|court)\s*(?:\d+|[a-z])$/i;
const unknownVenue = /^(?:venue\s+)?(?:tbc|tbd|to be (?:confirmed|announced|determined)|unknown|[—-])?$/i;

export function fieldMapUrl(query: string) {
  return `https://www.google.com/maps?${new URLSearchParams({ q: query, output: "embed" })}`;
}

/** A map needs the season's own location when games list only a field number. */
export function needsSeasonLocation(venues: string[]) {
  const names = venues.map((venue) => venue.trim());
  return (
    names.some((name) => numberedField.test(name)) ||
    names.every((name) => unknownVenue.test(name))
  );
}

export function seasonFieldLocation(
  location: string | undefined,
  matches: Match[],
  next?: Match,
  scheduleUrl?: string,
): FieldLocation | undefined {
  // The original LeagueApps import named this program "Thurs 7v7 Coed —
  // BBP Group B" but saved only the numbered fields on each fixture.
  const seasonLocation = location?.trim() ||
    (scheduleUrl === "https://nycsoccer.leagueapps.com/leagues/5162244/schedule"
      ? "Brooklyn Bridge Park Pier 5"
      : "");

  function resolve(venue: string): FieldLocation | undefined {
    const field = /\bfield\s*\d+\b/i.exec(venue)?.[0];
    const fieldNumberOnly = numberedField.test(venue);
    const name = fieldNumberOnly || unknownVenue.test(venue) ? seasonLocation : venue;
    if (unknownVenue.test(name) || numberedField.test(name)) return;

    if (/\b(?:bbp|brooklyn bridge park).*pier\s*5\b/i.test(name)) {
      return {
        name: "Brooklyn Bridge Park Pier 5",
        query: "Brooklyn Bridge Park Pier 5 Soccer Fields, Brooklyn, NY",
        detail: fieldNumberOnly ? venue : field,
      };
    }
    if (/chelsea piers.*(?:brooklyn|prospect heights)|\bCPFH\b/i.test(name)) {
      return {
        name: "Chelsea Piers Field House Brooklyn",
        query: "Chelsea Piers Field House Brooklyn, 601 Dean St, Brooklyn, NY",
        detail: fieldNumberOnly ? venue : field,
      };
    }
    if (/\bpier\s*40\b/i.test(name)) {
      const pitch = /roof\s*top/i.test(name) ? "Rooftop" : /courtyard/i.test(name) ? "Courtyard" : undefined;
      return {
        name: "Pier 40",
        query: "Pier 40 at Hudson River Park, 353 West St, New York, NY",
        detail: [pitch, fieldNumberOnly ? venue : field].filter(Boolean).join(" · "),
      };
    }
    return {
      name,
      query: seasonLocation && !name.toLowerCase().includes(seasonLocation.toLowerCase())
        ? `${name}, ${seasonLocation}`
        : name,
      detail: fieldNumberOnly ? venue : undefined,
    };
  }

  const nextLocation = next && resolve(next.venue.trim());
  if (nextLocation) return nextLocation;

  // Archived seasons can span several venues. Use the most common field.
  const counts = new Map<string, { field: FieldLocation; count: number }>();
  for (const match of matches) {
    if (match.status === "cancelled" || match.status === "postponed") continue;
    const field = resolve(match.venue.trim());
    if (!field) continue;
    const key = `${field.query}|${field.detail ?? ""}`;
    const prior = counts.get(key);
    counts.set(key, { field, count: (prior?.count ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.field ?? resolve("");
}
