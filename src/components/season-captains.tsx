"use client";
import Link from "@/components/club-link";
import { useEffect, useState } from "react";
import { readPlayerAccounts, writeSeasonCaptain } from "@/lib/supabase/repository";
import type { PlayerAccount, Season } from "@/lib/types";
import { usePrototype } from "./prototype-provider";

export function SeasonCaptains({ season }: { season: Season }) {
  const { players, setNotice } = usePrototype();
  const [accounts, setAccounts] = useState<PlayerAccount[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void readPlayerAccounts().then(
      (next) => active && setAccounts(next),
      (e) => active && setError(e.message),
    );
    return () => {
      active = false;
    };
  }, []);
  const name = (id: string) => players.find((p) => p.id === id)?.name || "Unknown player";
  const people = (accounts || []).filter((a) => a.status === "active" && !a.owner);
  async function change(playerId: string, captain: boolean) {
    setBusy(true);
    setError("");
    try {
      await writeSeasonCaptain(season.id, playerId, captain);
      setAccounts(await readPlayerAccounts());
      setNotice(
        captain
          ? `${name(playerId)} is now a captain for ${season.name}.`
          : `${name(playerId)} is no longer a captain for ${season.name}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change this captain.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section season-captains" aria-label="Season captains">
      <h2>Captains</h2>
      <p>
        Captains manage {season.name} only: its fixtures, results, stats,
        lineups, roster and invitations. Owners already manage every season.
      </p>
      {error && <p className="form-errors" role="alert">{error}</p>}
      {!accounts && !error && <p role="status">Loading accounts…</p>}
      {accounts && !people.length && (
        <p>
          Captains need an account first.{" "}
          <Link className="text-link" href="/captain/access/">Invite a player</Link>
        </p>
      )}
      {people.length > 0 && (
        <ul>
          {people.map((account) => {
            const captain = !!account.captainSeasonIds?.includes(season.id);
            return (
              <li key={account.playerId}>
                <span>
                  <strong>{name(account.playerId)}</strong>
                  {captain && <span className="pill">Captain</span>}
                </span>
                <button
                  className="text-link"
                  disabled={busy}
                  aria-label={`${captain ? "Remove" : "Make"} ${name(account.playerId)} ${captain ? "as captain" : "a captain"}`}
                  onClick={() => void change(account.playerId, !captain)}
                >
                  {captain ? "Remove" : "Make captain"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
