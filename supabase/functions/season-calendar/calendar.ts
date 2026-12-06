type CalendarSeason = {
  id: string;
  name: string;
  teamName?: string;
  location?: string;
};

type CalendarFixture = {
  id: string;
  seasonId: string;
  opponent: string;
  kickoff: string | null;
  venue: string;
  status: "scheduled" | "completed" | "postponed" | "cancelled";
  revision?: number;
};

export type CalendarSnapshot = {
  seasons: CalendarSeason[];
  matches: CalendarFixture[];
};

const stamp = (date: Date) =>
  date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

function escapeText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[,;]/g, "\\$&");
}

// RFC 5545 counts UTF-8 octets, including the continuation line's space.
const encoder = new TextEncoder();
function fold(line: string) {
  if (encoder.encode(line).length <= 75) return line;
  let folded = "";
  let width = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (width + bytes > 75) {
      folded += "\r\n ";
      width = 1;
    }
    folded += char;
    width += bytes;
  }
  return folded;
}

export function seasonCalendar(
  snapshot: CalendarSnapshot,
  seasonId: string,
  generated = new Date(),
): string | undefined {
  const season = snapshot.seasons.find((entry) => entry.id === seasonId);
  if (!season) return;

  const team = season.teamName || "Mauve FC";
  const fixtures = snapshot.matches
    .filter((fixture) => fixture.seasonId === seasonId && fixture.kickoff?.includes("T"))
    .map((fixture) => ({ fixture, start: new Date(fixture.kickoff!) }))
    .filter(({ start, fixture }) => Number.isFinite(start.getTime()) && fixture.status !== "postponed")
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mauve FC//Club Fixtures//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(`${team} · ${season.name}`)}`,
  ];
  for (const { fixture, start } of fixtures) {
    const venue = fixture.venue.trim();
    const location = season.location?.trim();
    const field =
      location && /^(?:field|pitch|court)\s*(?:\d+|[a-z])$/i.test(venue)
        ? `${venue}, ${location}`
        : venue || location || "";
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeText(fixture.id)}@mauve-fc-prototype`,
      `DTSTAMP:${stamp(generated)}`,
      `SEQUENCE:${fixture.revision ?? 0}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(new Date(start.getTime() + 60 * 60 * 1000))}`,
      `SUMMARY:${escapeText(`${team} vs ${fixture.opponent}`)}`,
      `LOCATION:${escapeText(field)}`,
      `STATUS:${fixture.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
