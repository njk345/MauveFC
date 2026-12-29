"use client";
import { useRef, useState } from "react";
import { createClub } from "@/lib/supabase/repository";
import { useAuth } from "./auth/auth-provider";
import { ClubForm } from "./club-form";
import { PageHeading } from "./page-heading";

export function NewClub() {
  const auth = useAuth(),
    [id] = useState(() => crypto.randomUUID()),
    done = useRef(false);
  if (auth.loading && !done.current)
    return (
      <p className="section page-section" role="status">
        Checking your account…
      </p>
    );
  return (
    <div className="section page-section">
      <PageHeading
        title="Start a club"
        slogan="Every team needs a home ground."
      />
      {auth.canStartClub || done.current ? (
        <div className="management-form club-setup">
          <ClubForm
            submitLabel="Create club"
            onSave={async (details) => {
              await createClub(id, details);
              done.current = true;
              window.location.assign(`/${details.slug}/captain/season/`);
            }}
          >
            <p className="help-text">
              Only people you invite can see the club until you make it public.
              You can change all of this later.
            </p>
          </ClubForm>
        </div>
      ) : (
        <div className="access-panel">
          <h2>You need an invitation.</h2>
          <p>
            {auth.user
              ? "New clubs join by invitation for now. If you were invited, sign in with the email address the invitation was sent to."
              : "New clubs join by invitation for now. If you were invited, sign in first."}
          </p>
          <a className="button" href={auth.user ? "/?clubs" : "/login/"}>
            {auth.user ? "Back to Sunday Club" : "Sign in"}
          </a>
        </div>
      )}
    </div>
  );
}
