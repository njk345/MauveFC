"use client";
import { useEffect, useState } from "react";
import Link from "@/components/club-link";
import { clubHref, clubSlugIn, mauveSlug } from "@/lib/club-path";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, ShieldCheck } from "lucide-react";
import { getBrowserClient } from "@/lib/supabase/client";
import { useAuth } from "./auth-provider";
import type { Club } from "@/lib/types";
import { matchdayHref } from "@/lib/matchday-link";
import { PasswordForm } from "./password-form";
export function LoginPage() {
  const auth = useAuth(),
    router = useRouter(),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [mode, setMode] = useState<"password" | "link" | "reset">("password"),
    [invitation, setInvitation] = useState<{
      token_hash: string;
      type: "invite" | "recovery";
    } | null>(null),
    [linkExpired, setLinkExpired] = useState(false),
    [emailSignIn, setEmailSignIn] = useState(false),
    [matchdayPath, setMatchdayPath] = useState<string>(),
    [returnSlug, setReturnSlug] = useState<string>(),
    [code, setCode] = useState(""),
    [sent, setSent] = useState(false),
    [codeMode, setCodeMode] = useState(false),
    [changingPassword, setChangingPassword] = useState(false),
    [passwordSaved, setPasswordSaved] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [cooldown, setCooldown] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const match = query.get("match");
    // The club that sent this person here, checked before it goes in a link.
    const club = clubSlugIn(`/${query.get("club") ?? ""}/`);
    if (club) setReturnSlug(club);
    if (match) setMatchdayPath(matchdayHref(match, query.get("view") === "report"));
    if (query.get("account") === "password") setChangingPassword(true);
    const params = new URLSearchParams(window.location.hash.slice(1)),
      token_hash = params.get("token_hash"),
      type = params.get("type");
    if (token_hash && (type === "invite" || type === "recovery"))
      setInvitation({ token_hash, type });
    else if (token_hash && type === "email") void signInFromEmail(token_hash);
    else if (params.has("error_description")) {
      setError(
        "That email link is invalid or expired. Request a new one, or ask your captain to invite you again.",
      );
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);
  /**
   * Goes back to the club that asked. Links from before clubs had addresses
   * are Mauve FC's. Otherwise a single club opens and several are listed.
   */
  function clubToOpen(clubs: Pick<Club, "slug">[]) {
    if (returnSlug) return returnSlug;
    if (matchdayPath) return mauveSlug;
    return clubs.length === 1 ? clubs[0].slug : undefined;
  }
  function openPage(address: string) {
    // Only Mauve FC and shared pages have files for the router to fetch.
    const slug = clubSlugIn(address);
    if (slug && slug !== mauveSlug) window.location.assign(address);
    else router.push(address);
  }
  async function openWorkspace() {
    const { data, error } = await getBrowserClient().rpc("get_team_access", {
      p_club_id: null,
    });
    if (error)
      throw new Error(
        "Your account signed in, but team access could not be checked. Try again.",
      );
    const clubs: (Club & { owner: boolean })[] = data?.clubs ?? [
      { slug: mauveSlug, owner: data?.role === "captain" },
    ];
    const slug = clubToOpen(data?.invitations?.length ? [] : clubs);
    const owner = clubs.some((club) => club.slug === slug && club.owner);
    openPage(
      slug
        ? clubHref(matchdayPath ?? (owner ? "/captain/" : "/team/"), slug)
        : "/",
    );
    router.refresh();
  }
  async function signInFromEmail(token_hash: string) {
    setEmailSignIn(true);
    window.history.replaceState({}, "", window.location.pathname);
    try {
      const { error } = await getBrowserClient().auth.verifyOtp({
        token_hash,
        type: "email",
      });
      if (error)
        throw new Error("That link is invalid or expired. Request a new one.");
      await openWorkspace();
    } catch (e) {
      setMode("link");
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      setEmailSignIn(false);
    }
  }
  async function openEmailLink() {
    if (!invitation) return;
    setBusy(true);
    setError("");
    auth.startPasswordSetup();
    window.history.replaceState({}, "", window.location.pathname);
    try {
      const { error } = await getBrowserClient().auth.verifyOtp(invitation);
      if (error) {
        // Only a rejected link is finished. A dropped connection can be retried.
        if (error.code !== "otp_expired")
          throw new Error(
            "We couldn’t check that link. Check your connection and try again.",
          );
        setLinkExpired(true);
        throw new Error(
          invitation.type === "invite"
            ? "That link has expired or was already used. If you have a newer invitation email, open that one. Otherwise, ask whoever invited you to send another."
            : "That link is invalid or expired. Go back to sign in to request a new one.",
        );
      }
      setInvitation(null);
    } catch (e) {
      auth.finishPasswordSetup();
      setError(e instanceof Error ? e.message : "Could not open that link.");
    } finally {
      setBusy(false);
    }
  }
  async function finishSetup() {
    await openWorkspace();
    auth.finishPasswordSetup();
  }
  function showPasswordForm(open: boolean) {
    setChangingPassword(open);
    setPasswordSaved(false);
    setError("");
    window.history.replaceState({}, "", window.location.pathname);
  }
  function changeMode(next: "password" | "link" | "reset") {
    setMode(next);
    setSent(false);
    setCodeMode(false);
    setCode("");
    setError("");
  }
  function startCooldown() {
    setSent(true);
    setCooldown(true);
    setTimeout(() => setCooldown(false), 60000);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!auth.configured || busy) return;
    setBusy(true);
    setError("");
    try {
      const client = getBrowserClient();
      if (mode === "password") {
        const { error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error)
          throw new Error(
            "That email and password could not be verified. Check them, or choose “Forgot password?” to set a new one.",
          );
        setPassword("");
        await openWorkspace();
      } else if (mode === "reset") {
        // Supabase reports success for unknown emails too, so accounts stay private.
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin + "/login/",
        });
        if (error)
          throw new Error(
            "We couldn’t send the reset email. Wait a minute and try again.",
          );
        startCooldown();
      } else if (!sent) {
        const { error } = await client.auth.signInWithOtp({
          email: email.trim(),
          options: {
            shouldCreateUser: false,
            emailRedirectTo: window.location.origin + "/login/",
          },
        });
        if (error)
          throw new Error(
            "We couldn’t send the sign-in email. Check your invited email and try again.",
          );
        startCooldown();
      } else {
        const { error } = await client.auth.verifyOtp({
          email: email.trim(),
          token: code.trim(),
          type: "email",
        });
        if (error)
          throw new Error(
            "That code is invalid or expired. Please check it or request a new one.",
          );
        await openWorkspace();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  const openSlug = clubToOpen(auth.clubs);
  if (emailSignIn)
    return (
      <div className="section page-section login-page">
        <section className="access-panel" role="status">
          <ShieldCheck size={30} />
          <h1>Signing you in…</h1>
        </section>
      </div>
    );
  return (
    <div className="section page-section login-page">
      <section className="access-panel">
        <ShieldCheck size={30} />
        <h1>
          {invitation
            ? linkExpired
              ? "This link has expired"
              : invitation.type === "invite"
                ? "Welcome to Sunday Club"
                : "Choose a new password"
            : auth.passwordSetup && auth.user
              ? "Set your password."
              : auth.user
                ? changingPassword
                  ? "Your password."
                  : "You’re signed in."
                : mode === "reset"
                  ? "Reset your password"
                  : "Sign in"}
        </h1>
        {!invitation && !auth.user && mode !== "reset" && (
          <p className="page-slogan">Welcome to the club.</p>
        )}
        {!linkExpired && <p>
          {invitation
            ? invitation.type === "invite"
              ? "Continue to choose a password. Then you can accept your invitation."
              : "Continue to choose the password for your account."
            : auth.passwordSetup && auth.user
              ? "Choose a password for future team sign-ins."
              : auth.user
                ? changingPassword
                  ? "Set or change the password you use with your email."
                  : `Signed in as ${auth.user.email}`
                : mode === "reset"
                  ? "Enter your email and we’ll send you a link to choose a new password."
                  : "Sign in to see the private roster, match availability and shared lineups."}
        </p>}
        {!auth.configured ? (
          <div className="connection-note">
            <strong>Live sign-in is being connected.</strong>
            <p>
              {auth.live
                ? "Please check back shortly."
                : "The club preview currently uses sample data. You can explore the sample captain tools while live sign-in is set up."}
            </p>
            {!auth.live && (
              <Link className="button" href="/captain/">
                Explore sample workspace <ArrowRight size={15} />
              </Link>
            )}
          </div>
        ) : invitation ? (
          <div>
            {!linkExpired && (
              <p className="help-text">
                This link signs in its intended player. Keep it private.
              </p>
            )}
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            {!linkExpired && (
              <button
                className="button"
                disabled={busy}
                onClick={() => void openEmailLink()}
              >
                {busy ? "Please wait…" : "Continue"}
                <ArrowRight size={15} />
              </button>
            )}
            {error && (
              <button
                className="text-link"
                type="button"
                onClick={() => {
                  setInvitation(null);
                  setLinkExpired(false);
                  setError("");
                }}
              >
                Back to sign in
              </button>
            )}
          </div>
        ) : auth.passwordSetup && auth.user ? (
          <PasswordForm
            email={auth.user.email}
            submitLabel="Save password & open team"
            onSaved={finishSetup}
          />
        ) : auth.user && changingPassword ? (
          <PasswordForm
            email={auth.user.email}
            submitLabel="Save password"
            onSaved={() => {
              showPasswordForm(false);
              setPasswordSaved(true);
            }}
            onCancel={() => showPasswordForm(false)}
          />
        ) : auth.user ? (
          <>
            {passwordSaved && (
              <p className="help-text" role="status">
                Password saved. Next time, sign in with your email and password.
              </p>
            )}
            <a
              className="button"
              href={openSlug ? clubHref(matchdayPath ?? "/team/", openSlug) : "/"}
            >
              {!openSlug
                ? "See your clubs"
                : matchdayPath
                  ? "Open matchday hub"
                  : "Open team area"}{" "}
              <ArrowRight size={15} />
            </a>
            {auth.clubs.some((club) => club.slug === openSlug && club.owner) && (
              <a className="text-link" href={clubHref("/captain/", openSlug)}>
                Open captain’s area <ArrowRight size={15} />
              </a>
            )}
            <button className="text-link" onClick={() => showPasswordForm(true)}>
              Set or change password <KeyRound size={14} />
            </button>
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="text-link"
              onClick={() =>
                void auth.signOut().catch((e) => setError(e.message))
              }
            >
              Sign out
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            <label className="form-field">
              <span>Email</span>
              <input
                required
                type="email"
                autoComplete="username"
                value={email}
                readOnly={sent}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            {mode === "password" && (
              <label className="form-field">
                <span>Password</span>
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            {mode === "password" && (
              <button
                className="text-link"
                type="button"
                disabled={busy}
                onClick={() => changeMode("reset")}
              >
                Forgot password?
              </button>
            )}
            {mode === "password" && (
              <p className="help-text">
                New player? Open your invitation email first.
              </p>
            )}
            {mode === "link" && !sent && (
              <p className="help-text">
                We’ll email a one-time link to an existing account.
              </p>
            )}
            {sent && (
              <>
                <p className="help-text" role="status">
                  {mode === "reset"
                    ? "If this email has an account, a password reset email is on its way. Open its link to choose a new password."
                    : "If this email has an account, a sign-in email is on its way. Open the link in your inbox to continue."}{" "}
                  If it doesn’t arrive, check your spam folder or ask your
                  captain for a recovery link.
                </p>
                {mode === "reset" ? null : codeMode ? (
                  <label className="form-field">
                    <span>Email code</span>
                    <input
                      required
                      autoFocus
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6,10}"
                      minLength={6}
                      maxLength={10}
                      value={code}
                      onChange={(e) =>
                        setCode(e.target.value.replace(/\D/g, ""))
                      }
                    />
                  </label>
                ) : (
                  <button
                    className="text-link"
                    type="button"
                    onClick={() => setCodeMode(true)}
                  >
                    Use a sign-in code instead
                  </button>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="auth-error">
                {error}
              </p>
            )}
            {(mode === "password" || !sent || codeMode) && (
              <button className="button" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : mode === "password"
                    ? "Sign in"
                    : sent
                      ? "Verify & sign in"
                      : mode === "reset"
                        ? "Send reset link"
                        : "Send sign-in link"}
                <ArrowRight size={15} />
              </button>
            )}
            {sent && (
              <button
                disabled={busy || cooldown}
                className="text-link"
                type="button"
                onClick={() => {
                  setSent(false);
                  setCodeMode(false);
                  setCode("");
                  setError("");
                }}
              >
                Use another email or request another link
                {cooldown ? " (available in one minute)" : ""}
              </button>
            )}
            {mode === "password" ? (
              <details className="auth-alternatives">
                <summary>Other ways to sign in</summary>
                <button
                  className="text-link"
                  type="button"
                  disabled={busy}
                  onClick={() => changeMode("link")}
                >
                  Email me a sign-in link
                </button>
              </details>
            ) : (
              <button
                className="text-link"
                type="button"
                disabled={busy}
                onClick={() => changeMode("password")}
              >
                Use my password instead
              </button>
            )}
          </form>
        )}
        <Link className="text-link" href="/">
          Back to the club <ArrowRight size={14} />
        </Link>
      </section>
    </div>
  );
}
