"use client";

import Link from "@/components/club-link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Camera, Check, LockKeyhole, MapPin, UserRound } from "lucide-react";
import { playerHref } from "@/lib/player-link";
import { playerPhotoSrc, preparePlayerPhoto } from "@/lib/player-photo";
import { positionGroupLabel } from "@/lib/player-positions";
import { readMyPlayerProfile, writeMyPlayerProfile } from "@/lib/supabase/repository";
import { preferredPositions, type MyPlayerProfile, type PlayerProfileInput } from "@/lib/types";
import { useAuth } from "./auth/auth-provider";
import { forgetPhotos } from "./player-list";
import { usePrototype } from "./prototype-provider";

function profileFields(profile: MyPlayerProfile): PlayerProfileInput {
  return {
    isPublic: profile.isPublic,
    bio: profile.bio,
    hometown: profile.hometown,
    preferredPositions: preferredPositions.filter((position) => profile.preferredPositions.includes(position)),
    email: profile.email,
    phone: profile.phone,
    shareEmail: profile.shareEmail,
    sharePhone: profile.sharePhone,
  };
}

export function MyProfilePage() {
  const auth = useAuth();
  return (
    <div className="section page-section my-profile-page">
      <Link className="text-link" href="/players/"><ArrowLeft size={15} /> Players</Link>
      <h1>My profile</h1>
      {auth.loading ? (
        <p role="status">Loading your account…</p>
      ) : !auth.user || !auth.member ? (
        <div className="my-profile-empty">
          <p>Sign in with your team account to edit your profile.</p>
          <Link className="button small" href="/login/">Team sign-in</Link>
        </div>
      ) : !auth.playerId ? (
        <div className="my-profile-empty">
          <p>Link a roster profile to your account to edit it here.</p>
          {auth.owner ? (
            <Link className="button small" href="/captain/access/">Link my profile</Link>
          ) : (
            <Link className="text-link" href="/team/">Back to Team</Link>
          )}
        </div>
      ) : (
        <MyProfileWorkspace key={`${auth.user.id}:${auth.playerId}`} />
      )}
    </div>
  );
}

function MyProfileWorkspace() {
  const [attempt, setAttempt] = useState(0);
  const [profile, setProfile] = useState<MyPlayerProfile>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    void readMyPlayerProfile().then(
      (value) => { if (active) setProfile(value); },
      (failure) => { if (active) setError(failure.message); },
    );
    return () => { active = false; };
  }, [attempt]);
  if (error) return (
    <div className="my-profile-empty">
      <p className="auth-error" role="alert">{error}</p>
      <button type="button" className="button secondary small" onClick={() => setAttempt(attempt + 1)}>Retry</button>
    </div>
  );
  return profile ? <MyProfileForm initial={profile} /> : <p role="status">Loading your profile…</p>;
}

function MyProfileForm({ initial }: { initial: MyPlayerProfile }) {
  const { refresh } = usePrototype();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => profileFields(initial));
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const portrait = draft.photo === undefined ? saved.photo : draft.photo;
  const dirty = JSON.stringify(draft) !== JSON.stringify(profileFields(saved));
  const busy = processingPhoto || saving;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function update(changes: Partial<PlayerProfileInput>) {
    setDraft((current) => ({ ...current, ...changes }));
    setNotice("");
    setError("");
  }

  async function choosePhoto(file: File) {
    setProcessingPhoto(true);
    setError("");
    try {
      update({ photo: await preparePlayerPhoto(file) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not open that photo.");
    } finally {
      setProcessingPhoto(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setSaving(true);
    setError("");
    try {
      const result = await writeMyPlayerProfile(saved.version, draft);
      forgetPhotos();
      setSaved(result);
      setDraft(profileFields(result));
      setNotice("Profile saved.");
      if (result.isPublic !== saved.isPublic) {
        await refresh().catch(() => {});
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save your profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="my-profile-layout" onSubmit={save}>
      <aside className="my-profile-preview" aria-label="Profile preview">
        <div className="my-profile-portrait">
          {portrait ? (
            <img src={playerPhotoSrc(portrait)} alt="" />
          ) : (
            <span aria-hidden="true">{saved.initials}</span>
          )}
        </div>
        <div className="my-profile-preview-details">
          <h2>{saved.name}</h2>
          <p className="my-profile-role">#{saved.number} · {positionGroupLabel(saved)}</p>
          {draft.hometown.trim() && <p className="my-profile-hometown"><MapPin size={15} /> {draft.hometown.trim()}</p>}
          {draft.bio.trim() && <p className="my-profile-preview-bio">{draft.bio.trim()}</p>}
          <div className="my-profile-photo-actions">
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void choosePhoto(file);
              }}
            />
            <button
              type="button"
              className="button secondary small"
              disabled={busy}
              onClick={() => photoInput.current?.click()}
            >
              <Camera size={16} /> {processingPhoto ? "Preparing photo…" : portrait ? "Change photo" : "Add photo"}
            </button>
            {portrait && (
              <button
                type="button"
                className="text-link"
                disabled={busy}
                onClick={() => update({ photo: saved.photo ? null : undefined })}
              >
                Remove photo
              </button>
            )}
          </div>
          <p className="my-profile-visibility"><LockKeyhole size={14} /> Photo visible to signed-in teammates</p>
        </div>
      </aside>
      <div className="my-profile-fields">
        <fieldset className="my-profile-section" disabled={busy}>
          <legend>Profile visibility</legend>
          <label className="my-profile-share">
            <input
              type="checkbox"
              checked={draft.isPublic}
              onChange={(e) => update({ isPublic: e.target.checked })}
            />
            Show my profile on the public site
          </label>
          <p className="my-profile-help">This applies to all seasons. A public profile can show your name, bio, hometown and individual stats.</p>
        </fieldset>
        <fieldset className="my-profile-section" disabled={busy}>
          <legend>About you</legend>
          <label className="form-field">
            <span>Bio</span>
            <textarea value={draft.bio} maxLength={600} rows={4} onChange={(e) => update({ bio: e.target.value })} />
          </label>
          <p className="my-profile-length">{draft.bio.length} / 600</p>
          <label className="form-field">
            <span>Hometown</span>
            <input value={draft.hometown} maxLength={100} onChange={(e) => update({ hometown: e.target.value })} />
          </label>
        </fieldset>
        <fieldset className="my-profile-section" disabled={busy}>
          <legend>Preferred positions</legend>
          <p className="my-profile-help">Choose the positions you like playing. Teammates can see these on your profile.</p>
          <div className="my-profile-positions">
            {preferredPositions.map((position) => (
              <label key={position}>
                <input
                  type="checkbox"
                  checked={draft.preferredPositions.includes(position)}
                  onChange={(e) =>
                    update({
                      preferredPositions: preferredPositions.filter((value) =>
                        value === position ? e.target.checked : draft.preferredPositions.includes(value),
                      ),
                    })
                  }
                />
                <span>{position}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="my-profile-section" disabled={busy}>
          <legend>Contact details</legend>
          <p className="my-profile-help">The captain can see these details. Choose which ones to share with signed-in teammates.</p>
          <label className="form-field">
            <span>Contact email</span>
            <input type="email" autoComplete="email" value={draft.email} maxLength={254}
              onChange={(e) => update({ email: e.target.value, shareEmail: Boolean(e.target.value.trim()) && draft.shareEmail })} />
          </label>
          <small className="my-profile-help">Your sign-in email is managed separately.</small>
          <label className="my-profile-share">
            <input type="checkbox" checked={draft.shareEmail} disabled={!draft.email.trim()}
              onChange={(e) => update({ shareEmail: e.target.checked })} />
            Share email with teammates
          </label>
          <label className="form-field">
            <span>Phone</span>
            <input type="tel" autoComplete="tel" value={draft.phone} maxLength={50}
              onChange={(e) => update({ phone: e.target.value, sharePhone: Boolean(e.target.value.trim()) && draft.sharePhone })} />
          </label>
          <label className="my-profile-share">
            <input type="checkbox" checked={draft.sharePhone} disabled={!draft.phone.trim()}
              onChange={(e) => update({ sharePhone: e.target.checked })} />
            Share phone with teammates
          </label>
        </fieldset>
        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p className="my-profile-saved" role="status"><Check size={16} /> {notice}</p>}
        <div className="my-profile-actions">
          <button type="submit" className="button" disabled={busy || !dirty}>{saving ? "Saving…" : "Save profile"}</button>
          <Link className="text-link" href={playerHref(saved.id)}><UserRound size={16} /> View profile</Link>
        </div>
      </div>
    </form>
  );
}
