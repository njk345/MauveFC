"use client";
import { useEffect, useState } from "react";
import { playoffRounds } from "@/features/matches/playoffs";
import type { Match, PlayoffRound } from "@/lib/types";
import { useAuth } from "./auth/auth-provider";
import { usePrototype } from "./prototype-provider";

const choices: [PlayoffRound, string][] = [
  ["finals", "Final"],
  ["semifinals", "Semifinal"],
  ["quarterfinals", "Quarterfinal"],
  ["playoffs", "Other playoff"],
];

/** Asks whoever runs the season whether its last game was a playoff. */
export function PlayoffPrompt({ match }: { match: Match }) {
  const auth = useAuth();
  const { saveFixture, setNotice } = usePrototype();
  const key = `mauve-not-playoff:${match.id}`;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Saved answers are only known in the browser, so ask after mounting.
  useEffect(() => {
    try {
      setOpen(!localStorage.getItem(key));
    } catch {
      setOpen(true);
    }
  }, [key]);
  if (!open || (auth.live && !auth.captainOf(match.seasonId))) return null;

  async function mark(round: PlayoffRound) {
    setBusy(true);
    setError("");
    try {
      await saveFixture({ ...match, playoffRound: round });
      setNotice(
        `Marked as a playoff game (${playoffRounds[round].toLowerCase()}). You can change it in Fixtures.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this game.");
    } finally {
      setBusy(false);
    }
  }
  function regular() {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Without storage the question simply returns on the next visit.
    }
    setOpen(false);
  }
  return (
    <div className="playoff-prompt" role="group" aria-label="Was this a playoff game?">
      <strong>Was this a playoff game?</strong>
      <p>Playoff games don’t count toward the regular-season record. Only captains see this.</p>
      <div>
        {choices.map(([round, label]) => (
          <button key={round} type="button" disabled={busy} onClick={() => void mark(round)}>
            {label}
          </button>
        ))}
        <button type="button" disabled={busy} onClick={regular}>
          No, regular season
        </button>
      </div>
      {error && <p className="form-errors" role="alert">{error}</p>}
    </div>
  );
}
