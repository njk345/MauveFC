"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import { mauveSlug } from "@/lib/club-path";
import { findClub, setClubPublished, updateClub } from "@/lib/supabase/repository";
import { saveMauveColor } from "@/lib/mauve-color";
import { useAuth } from "./auth/auth-provider";
import { ClubForm } from "./club-form";
import { useClub } from "./club-provider";
import { PageHeading } from "./page-heading";
import { usePrototype } from "./prototype-provider";

export function ClubSettings() {
  const auth = useAuth(),
    { setNotice } = usePrototype(),
    club = useClub(),
    // Mauve FC's name, address, crest and public pages are built into the site.
    builtIn = club?.slug === mauveSlug,
    [published, setPublished] = useState(club?.published ?? false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (!club || !auth.live) return null;
  if (!auth.owner)
    return (
      <div className="section page-section">
        <PageHeading title="Club settings" slogan="The boardroom." />
        <p>Only the club’s owners can change these settings.</p>
      </div>
    );
  const address = `sundayclub.app/${club.slug}`;
  async function publish(next: boolean) {
    if (
      !next &&
      !window.confirm(
        "Make this club private? Only members will be able to open its pages, and calendar subscriptions will stop updating.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await setClubPublished(next);
      setPublished(next);
      setNotice(next ? "Your club is public." : "Your club is private.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="section page-section club-settings">
      <PageHeading title="Club settings" slogan="The boardroom." />
      <section className="management-form">
        <h2>Who can see {club.name}</h2>
        <p>
          {published
            ? "Anyone with the link can see fixtures, results, stats and the profiles you’ve made public. Contact details, availability and lineups stay inside the team."
            : "Only members can open the club. Making it public shows fixtures, results, stats and any profiles you’ve made public."}
        </p>
        <div className="button-row">
          <button
            className="button secondary small"
            onClick={() =>
              void navigator.clipboard
                .writeText(`https://${address}/`)
                .then(() => setNotice("Club link copied."))
                .catch(() => setError(`Copy is unavailable. Your link is ${address}`))
            }
          >
            <Copy size={14} />
            Copy {address}
          </button>
          {!builtIn && (
            <button
              className={`button small${published ? " secondary" : ""}`}
              disabled={busy}
              onClick={() => void publish(!published)}
            >
              {published ? "Make private" : "Make public"}
            </button>
          )}
        </div>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="management-form">
        <h2>Name and look</h2>
        {builtIn ? (
          <>
            <p>
              {club.name}’s name, link and crest shape are built into the site,
              so they change with a site update. You can change its color here.
            </p>
            <ClubForm
              key={club.color}
              colorOnly
              initial={club}
              submitLabel="Save color"
              onSave={async ({ color }) => {
                // Saving sends every detail, so keep the stored name and link.
                const stored = await findClub(club.slug);
                if (!stored) throw new Error("The club could not be loaded. Please try again.");
                await updateClub({ ...stored, color });
                saveMauveColor(color);
                window.location.reload();
              }}
            />
          </>
        ) : (
          <ClubForm
            initial={club}
            submitLabel="Save changes"
            onSave={async (details) => {
              await updateClub(details);
              // Reload so every page picks up the new name, address and color.
              window.location.assign(`/${details.slug}/captain/club/`);
            }}
          />
        )}
      </section>
    </div>
  );
}
