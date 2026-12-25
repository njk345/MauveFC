"use client";
import { useState } from "react";
import { UserMinus } from "lucide-react";
import type { Player, Season, SeasonPlayerRecord } from "@/lib/types";
import { usePrototype } from "./prototype-provider";
import { Modal } from "./modal";

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

export function RemoveSeasonPlayerButton({
  player,
  season,
  disabled,
  onRemoved,
}: {
  player: Player;
  season: Season;
  disabled?: boolean;
  onRemoved: () => void;
}) {
  const { previewSeasonPlayerRemoval, removeSeasonPlayer, setNotice } =
    usePrototype();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [record, setRecord] = useState<SeasonPlayerRecord | null>(null);
  const [error, setError] = useState("");

  async function review() {
    setBusy(true);
    setRecord(null);
    setError("");
    try {
      setRecord(await previewSeasonPlayerRemoval(season.id, player.id));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load this player’s season.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(expected: SeasonPlayerRecord) {
    setBusy(true);
    setError("");
    try {
      await removeSeasonPlayer(season.id, player.id, expected);
      setOpen(false);
      setNotice(
        `${player.name} removed from ${season.name}. Their club profile was kept.`,
      );
      onRemoved();
    } catch (e) {
      // The confirmed numbers may be out of date, so ask for another review.
      setRecord(null);
      setError(e instanceof Error ? e.message : "Could not remove this player.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="text-link fixture-remove-link"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          void review();
        }}
      >
        <UserMinus size={16} /> Remove from this season
      </button>
      {open && (
        <Modal
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <section
            className="dialog fixture-remove-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="season-player-remove-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="eyebrow">CAPTAIN / ROSTER</span>
            <h2 id="season-player-remove-title">
              Remove {player.name} from {season.name}?
            </h2>
            {record && (
              <>
                <p>This permanently clears their record for the season:</p>
                <ul className="season-player-record">
                  <li>
                    <strong>{record.appearances}</strong>
                    {record.appearances === 1 ? "appearance" : "appearances"}
                  </li>
                  <li>
                    <strong>{record.goals}</strong>
                    {record.goals === 1 ? "goal" : "goals"}
                  </li>
                  <li>
                    <strong>{record.assists}</strong>
                    {record.assists === 1 ? "assist" : "assists"}
                  </li>
                </ul>
                <p>
                  {[
                    record.lineups > 0 &&
                      `They will be taken out of ${plural(record.lineups, "saved lineup")}.`,
                    record.awards > 0 &&
                      `Their MVP recognition in ${plural(record.awards, "game")} will be cleared.`,
                    record.hiddenGames > 0 &&
                      `Stats in ${plural(record.hiddenGames, "removed or unpublished game")} will be cleared too.`,
                    "The season will no longer appear on their profile.",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </p>
                <p>
                  Match scores stay the same
                  {record.goals > 0
                    ? ", so their goals will have no scorer listed"
                    : ""}
                  . Their club profile, account and other seasons are kept.
                  Adding them back later will not restore these stats.
                </p>
              </>
            )}
            {!record && !error && <p role="status">Checking their season…</p>}
            {error && (
              <p className="form-errors" role="alert">
                {error}
              </p>
            )}
            <div className="button-row">
              <button
                type="button"
                autoFocus
                className="button secondary"
                disabled={busy && !!record}
                onClick={() => setOpen(false)}
              >
                Keep player
              </button>
              {error ? (
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void review()}
                >
                  Review again
                </button>
              ) : (
                <button
                  type="button"
                  className="button fixture-remove-confirm"
                  disabled={busy || !record}
                  onClick={() => record && void remove(record)}
                >
                  {busy && record ? "Removing…" : "Remove player"}
                </button>
              )}
            </div>
          </section>
        </Modal>
      )}
    </>
  );
}
