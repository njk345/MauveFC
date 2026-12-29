"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { clubHref, mauveSlug } from "@/lib/club-path";
import {
  cancelFounderInvite,
  createFounderInvite,
  readSiteAdmin,
  setImportsPaused,
} from "@/lib/supabase/repository";
import type { SiteAdmin } from "@/lib/types";
import { useAuth } from "./auth/auth-provider";
import { Crest } from "./brand";
import { PageHeading } from "./page-heading";
import { usePrototype } from "./prototype-provider";

/** One club opens straight away, unless there is something to choose here. */
function onlyClub(auth: ReturnType<typeof useAuth>) {
  return auth.clubs.length === 1 && !auth.invitations.length &&
    (auth.operator || !auth.canStartClub)
    ? auth.clubs[0]
    : null;
}
export function FrontPage() {
  const auth = useAuth(),
    [browsing, setBrowsing] = useState<boolean | null>(null);
  // Links from inside a club ask for the list.
  useEffect(
    () => setBrowsing(new URLSearchParams(window.location.search).has("clubs")),
    [],
  );
  const only = onlyClub(auth);
  const forwarding = browsing === false && auth.user && only;
  useEffect(() => {
    if (forwarding) window.location.replace(clubHref("/", only!.slug));
  }, [forwarding]);
  if (forwarding || (auth.configured && auth.loading))
    return (
      <p className="section page-section" role="status">
        {forwarding ? `Opening ${only!.name}…` : "Checking your account…"}
      </p>
    );
  if (!auth.user)
    return (
      <div className="section page-section front-page">
        <h1>Sunday Club</h1>
        <p className="page-slogan">Your team, between Sundays.</p>
        <p>
          Fixtures, results, stats and who’s playing this week, in one place for
          your rec team.
        </p>
        <div className="button-row">
          {auth.live && (
            <a className="button" href="/login/">
              Sign in <ArrowRight size={15} />
            </a>
          )}
          <a className="button secondary" href={`/${mauveSlug}/`}>
            See Mauve FC
          </a>
        </div>
        {auth.error && <p role="alert">{auth.error}</p>}
      </div>
    );
  return (
    <div className="section page-section">
      <PageHeading title="Your clubs" slogan="Pick a shirt." />
      {auth.clubs.length ? (
        <ul className="club-list">
          {auth.clubs.map((club) => (
            <li key={club.id} data-club={club.color}>
              <a href={clubHref("/", club.slug)}>
                <Crest small club={club} />
                <span>
                  <strong>{club.name}</strong>
                  <small>
                    {club.owner ? "Owner" : "Member"} ·{" "}
                    {club.published ? "Public" : "Private"}
                  </small>
                </span>
                <ArrowRight size={16} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {auth.invitations.length
            ? "Accept your invitation above to join."
            : auth.canStartClub
              ? "You’re invited to start a club."
              : `You’re not in a club yet. Ask your captain to invite ${auth.user.email}.`}
        </p>
      )}
      {auth.canStartClub && (
        <a className="button" href="/new/">
          <Plus size={15} /> Start a club
        </a>
      )}
      {auth.operator && <SiteTools />}
    </div>
  );
}

function SiteTools() {
  const { setNotice } = usePrototype();
  const [admin, setAdmin] = useState<SiteAdmin | null>(null),
    [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setError("");
    try {
      const notice = await work();
      setAdmin(await readSiteAdmin());
      if (notice) setNotice(notice);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn’t work. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => void run(async () => {}), []);
  return (
    <section className="management-form site-tools" aria-labelledby="site-tools">
      <h2 id="site-tools">Run Sunday Club</h2>
      <p>Only you can see this part.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const { emailed } = await createFounderInvite(email);
            setEmail("");
            return emailed
              ? `We emailed ${email}.`
              : `${email} already has an account, so no email was sent. Ask them to sign in at sundayclub.app.`;
          });
        }}
      >
        <label className="form-field">
          <span>Invite someone to start a club</span>
          <input
            type="email"
            required
            maxLength={254}
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <button className="button small" disabled={busy}>
          Send invitation
        </button>
      </form>
      {!!admin?.invites.length && (
        <ul className="founder-invites" aria-label="Waiting to start a club">
          {admin.invites.map((invite) => (
            <li key={invite.generation}>
              <span>
                {invite.email} · {invite.expired ? "Expired" : "Invited"}
              </span>
              <button
                className="text-link"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await cancelFounderInvite(invite.email, invite.generation);
                    return "Invitation cancelled.";
                  })
                }
              >
                Cancel
              </button>
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <div className="site-imports">
          <p>
            {admin.importsPaused
              ? "LeagueApps imports are paused for every club. What’s already imported stays, and captains can still enter games by hand."
              : "LeagueApps imports are running."}
          </p>
          <button
            className="button secondary small"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await setImportsPaused(!admin.importsPaused);
                return admin.importsPaused ? "Imports resumed." : "Imports paused.";
              })
            }
          >
            {admin.importsPaused ? "Resume imports" : "Pause all imports"}
          </button>
        </div>
      )}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
