"use client";
import Link from "@/components/club-link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { readTeamClub, writeRsvp } from "@/lib/supabase/repository";
import type { Match, MatchRsvp, RsvpResponse } from "@/lib/types";
import { useAuth } from "./auth/auth-provider";
export const rsvpChoices = [
  ["in", "In"],
  ["maybe", "Maybe"],
  ["out", "Out"],
] as const;
export function RsvpControl({
  match,
  reply,
  eligible,
  loading = false,
  onRefresh,
}: {
  match: Match;
  reply?: MatchRsvp;
  eligible: boolean;
  loading?: boolean;
  onRefresh: () => Promise<void>;
}) {
  const auth = useAuth(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function respond(response: RsvpResponse | null) {
    setBusy(true);
    setError("");
    try {
      await writeRsvp(match.id, response);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save RSVP.");
    } finally {
      setBusy(false);
    }
  }
  const canLink = auth.owner && !auth.playerId;
  if (!eligible && !loading)
    return (
      <div className="rsvp-control">
        <p>
          {canLink
            ? "Link your player profile to reply for yourself."
            : auth.captainOf(match.seasonId)
              ? "Add yourself to this season’s roster to reply."
              : "Ask your captain to link you to this season’s roster."}
        </p>
        {canLink && (
          <Link className="text-link" href="/captain/access/">
            Link my profile
          </Link>
        )}
      </div>
    );
  return (
    <div className="rsvp-control">
      <span className="eyebrow">YOUR RSVP</span>
      {reply?.needsConfirmation && (
        <p className="rsvp-reconfirm">
          Kickoff changed. Please confirm your reply.
        </p>
      )}
      <div className="rsvp-buttons">
        {rsvpChoices.map(([id, label]) => (
          <button
            key={id}
            className={`rsvp-${id} ${reply?.response === id && !reply.needsConfirmation ? "chosen" : ""}`}
            aria-pressed={reply?.response === id && !reply.needsConfirmation}
            disabled={busy || loading}
            onClick={() => void respond(id)}
          >
            {reply?.response === id && !reply.needsConfirmation && (
              <Check size={13} />
            )}{" "}
            {label}
          </button>
        ))}
      </div>
      {reply && (
        <button
          className="text-link"
          disabled={busy || loading}
          onClick={() => void respond(null)}
        >
          Clear reply
        </button>
      )}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <span className="help-text">Visible to team members.</span>
    </div>
  );
}
/** The signed-in player's own reply, for pages that do not load team data. */
export function HomeRsvp({ match }: { match: Match }) {
  const { playerId } = useAuth(),
    [data, setData] = useState<{ reply?: MatchRsvp; eligible: boolean } | null>(null),
    [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const { id, seasonId } = match;
  const load = useCallback(async (background = false) => {
    const request = ++latest.current;
    try {
      const team = await readTeamClub();
      if (request !== latest.current) return;
      setData({
        reply: team.rsvps.find((r) => r.matchId === id && r.playerId === playerId),
        eligible: team.roster.some((r) => r.seasonId === seasonId && r.playerId === playerId),
      });
      setFailed(false);
    } catch {
      if (request !== latest.current) return;
      // A failed background check keeps the reply already on screen. After a
      // save, an unconfirmed reply must not look current.
      if (!background) setData(null);
      setFailed(true);
    }
  }, [id, seasonId, playerId]);
  useEffect(() => {
    void load();
    const focus = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    window.addEventListener("focus", focus);
    return () => {
      latest.current++;
      window.removeEventListener("focus", focus);
    };
  }, [load]);
  if (failed && !data)
    return (
      <div className="rsvp-control" role="status">
        <p>Your RSVP could not be loaded.</p>
        <button className="text-link" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  return (
    <RsvpControl
      match={match}
      reply={data?.reply}
      eligible={!!data?.eligible}
      loading={!data}
      onRefresh={() => load()}
    />
  );
}
