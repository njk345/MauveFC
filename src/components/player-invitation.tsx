"use client";
import { useState } from "react";
import { answerPlayerInvite } from "@/lib/supabase/repository";
import { clubHref } from "@/lib/club-path";
import { clubId } from "@/lib/supabase/config";
import type { PlayerInvitation } from "@/lib/types";
import { useAuth } from "./auth/auth-provider";
import { usePrototype } from "./prototype-provider";

export function PlayerInvitationBanner({
  invitation,
}: {
  invitation: PlayerInvitation;
}) {
  const auth = useAuth(),
    { setNotice } = usePrototype();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { clubName, playerName, invitedBy } = invitation;
  async function answer(accept: boolean) {
    setBusy(true);
    setError("");
    try {
      await answerPlayerInvite(invitation, accept);
      if (accept && invitation.clubSlug && invitation.clubId !== clubId) {
        window.location.assign(clubHref("/team/", invitation.clubSlug));
        return;
      }
      setNotice(accept ? `You’ve joined ${clubName}.` : "Invitation declined.");
      await auth.refreshAccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your answer.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="section owner-invitation"
      aria-label={`Invitation to ${clubName}`}
    >
      <p>
        <strong>
          {invitedBy
            ? `${invitedBy} invited you to join ${clubName}.`
            : `You’re invited to join ${clubName}.`}
        </strong>{" "}
        Your account will be linked to the player profile for {playerName}.
      </p>
      <div className="button-row">
        <button className="button small" disabled={busy} onClick={() => void answer(true)}>
          Join {clubName}
        </button>
        <button className="button secondary small" disabled={busy} onClick={() => void answer(false)}>
          Decline
        </button>
      </div>
      {error && <p className="form-errors" role="alert">{error}</p>}
    </section>
  );
}
