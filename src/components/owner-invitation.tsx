"use client";
import { clubName } from "@/lib/club-path";
import { useState } from "react";
import { answerOwnerInvite } from "@/lib/supabase/repository";
import { useAuth } from "./auth/auth-provider";
import { usePrototype } from "./prototype-provider";

export function OwnerInvitation() {
  const auth = useAuth(),
    { setNotice } = usePrototype();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function answer(accept: boolean) {
    setBusy(true);
    setError("");
    try {
      await answerOwnerInvite(accept);
      setNotice(accept ? "You’re now an owner of the club." : "Invitation declined.");
      await auth.refreshAccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your answer.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="section owner-invitation" aria-label="Owner invitation">
      <p>
        <strong>You’re invited to become an owner of {clubName()}.</strong> Owners
        manage every season, choose captains and control who has access.
      </p>
      <div className="button-row">
        <button className="button small" disabled={busy} onClick={() => void answer(true)}>
          Accept
        </button>
        <button className="button secondary small" disabled={busy} onClick={() => void answer(false)}>
          Decline
        </button>
      </div>
      {error && <p className="form-errors" role="alert">{error}</p>}
    </section>
  );
}
