"use client";
import { clubName } from "@/lib/club-path";
import Link from "@/components/club-link";
import { playerHref } from "@/lib/player-link";
import { matchdayHref } from "@/lib/matchday-link";
import { ArrowUpRight, CalendarDays, CalendarPlus, MapPin } from "lucide-react";
import { OpponentBadge } from "./brand";
import { date, day, month, time } from "@/lib/format";
import type { Match, Season } from "@/lib/types";
import { usePrototype } from "./prototype-provider";
import { outcome } from "@/features/stats/queries";
import { isFinalsWin } from "@/features/matches/playoffs";
import { seasonFieldLocation } from "@/features/seasons/field-location";
import { PlayoffBadge, FinalsVictory } from "./playoff-celebration";
import { ResultDecision } from "./result-decision";
import { useSeasonTeamName } from "./use-season-team-name";
import { useAuth } from "./auth/auth-provider";
import { rsvpsOpen } from "@/features/matches/kickoff";
import { HomeRsvp } from "./rsvp-control";
export function FormBadge({ value }: { value: string | null }) {
  return <span className={`form-badge form-${value}`}>{value || "—"}</span>;
}
export function MatchRow({
  match,
  action = "details",
  onOpen,
}: {
  match: Match;
  action?: "details" | "edit";
  onOpen?: (match: Match) => void;
}) {
  const result = match.result?.published ? match.result : undefined;
  return (
    <div
      className={`match-row ${result ? "finished" : ""} ${isFinalsWin(match) ? "championship-result" : ""} ${result?.decision && result.decision !== "regulation" ? "has-decision" : ""}`}
    >
      <div className="match-date">
        <strong>{day(match.kickoff)}</strong>
        <span>{month(match.kickoff)}</span>
      </div>
      <div className="match-information">
        <div className="match-round">
          MATCHDAY {String(match.round).padStart(2, "0")}{" "}
          <span>· {match.home ? "HOME" : "AWAY"}</span>
        </div>
        <PlayoffBadge match={match} />
        <div className="match-opponent">
          <OpponentBadge small code={match.opponentCode} color={match.color} />
          {onOpen ? (
            <button
              className="match-title-button"
              onClick={() => onOpen(match)}
            >
              {match.opponent}
            </button>
          ) : (
            <strong>{match.opponent}</strong>
          )}
        </div>
        <span className="match-venue">
          <MapPin size={12} />
          {match.venue}
        </span>
      </div>
      <div className="match-row-end">
        {result ? (
          <>
            <div className="result-score-stack">
              <strong className="row-score">
                {result.home} <span>–</span> {result.away}
              </strong>
              <ResultDecision result={result} />
              <FinalsVictory match={match} />
            </div>
            <FormBadge value={outcome(match)} />
          </>
        ) : (
          <div className="match-time">
            <strong>
              {match.status === "postponed"
                ? "Postponed"
                : match.status === "cancelled"
                  ? "Cancelled"
                  : time(match.kickoff)}
            </strong>
            <span>
              {match.status === "scheduled"
                ? match.source &&
                  match.kickoff &&
                  Date.parse(match.kickoff) < Date.now()
                  ? "Awaiting league result"
                  : "New York time"
                : "New date to follow"}
            </span>
          </div>
        )}
        {action === "edit" ? (
          <Link
            className="icon-button row-detail"
            href={`/captain/?match=${match.id}`}
            aria-label={`Edit result against ${match.opponent}`}
          >
            <ArrowUpRight size={18} />
          </Link>
        ) : onOpen ? (
          <button
            className="icon-button row-detail"
            onClick={() => onOpen(match)}
            aria-label={`View ${match.opponent} match details`}
          >
            <ArrowUpRight size={18} />
          </button>
        ) : (
          <Link
            className="icon-button row-detail"
            href={result ? "/results/" : "/schedule/"}
            aria-label="View match"
          >
            <ArrowUpRight size={18} />
          </Link>
        )}
      </div>
    </div>
  );
}
export function CalendarButton({
  match,
  compact = false,
}: {
  match: Match;
  compact?: boolean;
}) {
  const { live } = usePrototype();
  const teamName = useSeasonTeamName(match.seasonId);
  function download() {
    if (!match.kickoff) return;
    const stamp = (d: Date) =>
      d
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "");
    const start = new Date(match.kickoff),
      end = new Date(start.getTime() + 60 * 60 * 1000);
    const data = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Mauve FC//Club Fixtures//EN",
      "BEGIN:VEVENT",
      `UID:${match.id}@mauve-fc-prototype`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${live ? "" : "[SAMPLE] "}${teamName.replace(/[\r\n]/g, " ").replace(/[,;]/g, " ")} vs ${match.opponent.replace(/[\r\n]/g, " ").replace(/[,;]/g, " ")}`,
      `LOCATION:${match.venue.replace(/,/g, "\\,")}`,
      live
        ? `DESCRIPTION:${clubName()} club fixture.`
        : "DESCRIPTION:Fictional fixture from the Mauve FC prototype.",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob([data], { type: "text/calendar;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `fixture-${match.id}${live ? "" : "-sample"}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <button
      className={`button ${compact ? "secondary small" : "light"}`}
      disabled={
        !match.kickoff ||
        match.status === "cancelled" ||
        match.status === "postponed"
      }
      onClick={download}
    >
      <CalendarPlus size={16} />
      {compact ? "Add to calendar" : "Add this match"}
    </button>
  );
}
export function FixtureCard({ match, season, scheduleUrl }: {
  match: Match;
  season: Season;
  scheduleUrl?: string;
}) {
  const auth = useAuth();
  const field = seasonFieldLocation(season.location, [match], match, scheduleUrl);
  const venue = field ? [field.name, field.detail].filter(Boolean).join(" · ") : match.venue;
  return (
    <article className="fixture-card home-next-match">
      <div className="home-card-heading">
        <h2>Next match</h2>
        <span>Matchday {match.round}</span>
      </div>
      <PlayoffBadge match={match} />
      <div className="home-next-opponent">
        <OpponentBadge small code={match.opponentCode} color={match.color} />
        <strong>vs {match.opponent}</strong>
      </div>
      <ul className="home-next-details">
        <li>
          <CalendarDays size={16} aria-hidden="true" />
          {date(match.kickoff, "long", season.timeZone)}
          {match.kickoff && ` · ${time(match.kickoff, season.timeZone)}`}
        </li>
        {venue && <li><MapPin size={16} aria-hidden="true" /> {venue}</li>}
      </ul>
      {auth.live && auth.user && auth.member && auth.teamOf(match.seasonId) && rsvpsOpen(match) && (
        <HomeRsvp key={`${auth.user.id}:${match.id}`} match={match} />
      )}
      <div className="matchday-fixture-actions">
        <Link className="button light" href={auth.member ? matchdayHref(match.id) : "/schedule/"}>
          {auth.member ? "Matchday hub" : "View schedule"}
        </Link>
        <CalendarButton match={match} />
      </div>
    </article>
  );
}
