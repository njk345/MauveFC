"use client";
import { useEffect, useState } from "react";
import { careerTotals } from "@/features/stats/career";
import { clubHref } from "@/lib/club-path";
import { date, time } from "@/lib/format";
import { matchdayHref } from "@/lib/matchday-link";
import { readMyCareer } from "@/lib/supabase/repository";
import type { CareerNumbers, MyCareer } from "@/lib/types";
import { useAuth } from "./auth/auth-provider";
import { PageHeading } from "./page-heading";
import { PlayerCareer } from "./player-career";

const record = (n: CareerNumbers) => `${n.wins}W ${n.draws}D ${n.losses}L`;
const SOON = 5;

export function MyCareerPage() {
  const auth = useAuth();
  return (
    <div className="section page-section career-page">
      <PageHeading
        title="My Career"
        slogan="Every shirt, one record."
        note="Only you can see this on Sunday Club."
      />
      {auth.configured && auth.loading ? (
        <p role="status">Checking your account…</p>
      ) : !auth.user ? (
        <div className="access-panel">
          <h2>Sign in to see your career.</h2>
          <p>It adds up your stats from every club you play in.</p>
          <a className="button" href="/login/?page=career">Sign in</a>
        </div>
      ) : (
        // A different account starts from nothing.
        <Career key={auth.user.id} />
      )}
    </div>
  );
}

function Career() {
  const [career, setCareer] = useState<MyCareer>(),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [clubId, setClubId] = useState(""),
    [all, setAll] = useState(false);
  useEffect(() => {
    let active = true;
    setError("");
    void readMyCareer().then(
      (value) => active && setCareer(value),
      (failure) => active && setError(failure.message),
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  if (error)
    return (
      <div className="access-panel" role="alert">
        <p>{error}</p>
        <button className="button" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  if (!career) return <p role="status">Loading your career…</p>;
  if (!career.clubs.length)
    return <p>You’re not in a club yet. Your stats appear here once you join one.</p>;

  const clubs = new Map(career.clubs.map((club) => [club.id, club]));
  const shown = <T extends { clubId: string }>(rows: T[]) =>
    rows.filter((row) => !clubId || row.clubId === clubId);
  const seasons = shown(career.seasons),
    upcoming = shown(career.upcoming),
    totals = careerTotals(seasons);
  return (
    <>
      {career.clubs
        .filter((club) => !club.playerId)
        .map((club) => (
          <p className="career-unlinked" key={club.id}>
            Your account isn’t linked to a player in {club.name}, so those
            matches aren’t counted.{" "}
            {club.owner ? (
              <a href={clubHref("/captain/access/", club.slug)}>Link my profile</a>
            ) : (
              "Ask the club’s owner to link it."
            )}
          </p>
        ))}
      {career.clubs.length > 1 && (
        <label className="form-field">
          <span>Club</span>
          <select aria-label="Club" value={clubId} onChange={(e) => setClubId(e.target.value)}>
            <option value="">All clubs</option>
            {career.clubs.map((club) => (
              <option key={club.id} value={club.id}>{club.name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="profile-totals career-sum" role="group" aria-label="Career totals">
        {[
          ["Matches played", totals.appearancesKnown ? totals.appearances : "—"],
          ["Goals", totals.goalsKnown ? totals.goals : "—"],
          ["Assists", totals.assistsKnown ? totals.assists : "—"],
          ["Won–drawn–lost", totals.appearancesKnown ? `${totals.wins}–${totals.draws}–${totals.losses}` : "—"],
        ].map(([label, value]) => (
          <div key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <section className="career-upcoming" aria-labelledby="career-upcoming">
        <h2 id="career-upcoming">Upcoming matches</h2>
        {upcoming.length ? (
          <ul>
            {(all ? upcoming : upcoming.slice(0, SOON)).map((match) => {
              const club = clubs.get(match.clubId)!;
              return (
                <li key={match.id}>
                  <a href={clubHref(matchdayHref(match.id), club.slug)}>
                    <span>
                      <strong>{match.kickoff ? date(match.kickoff, "short", match.timeZone) : "Date TBC"}</strong>
                      {match.kickoff && <small>{time(match.kickoff, match.timeZone)}</small>}
                    </span>
                    <span>
                      <strong>{match.teamName} v {match.opponent}</strong>
                      <small>
                        {[club.name !== match.teamName && club.name, match.venue].filter(Boolean).join(" · ")}
                      </small>
                    </span>
                    <span className="career-rsvp">
                      {!match.canRsvp
                        ? "Guest"
                        : match.needsConfirmation
                          ? "Time changed"
                          : match.response
                            ? { in: "In", maybe: "Maybe", out: "Out" }[match.response]
                            : "RSVP"}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="career-caption">Nothing scheduled right now.</p>
        )}
        {!all && upcoming.length > SOON && (
          <button className="text-link" onClick={() => setAll(true)}>
            Show all {upcoming.length}
          </button>
        )}
      </section>
      <PlayerCareer
        records={seasons.map(({ clubId, season, rostered, ...stats }) => ({
          season,
          rostered,
          stats,
          clubName: clubs.get(clubId)!.name,
          record: stats.appearancesKnown ? record(stats) : undefined,
        }))}
      />
    </>
  );
}
