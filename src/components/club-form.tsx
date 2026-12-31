"use client";
import { useState, type ReactNode } from "react";
import { clubSlugFrom } from "@/lib/club-path";
import { clubColors, type ClubDetails } from "@/lib/types";
import { Crest } from "./brand";

export function ClubForm({
  initial,
  submitLabel,
  colorOnly,
  onSave,
  children,
}: {
  initial?: ClubDetails;
  submitLabel: string;
  /** This club's name and address are part of the published site. */
  colorOnly?: boolean;
  onSave: (details: ClubDetails) => Promise<void>;
  children?: ReactNode;
}) {
  const [details, setDetails] = useState<ClubDetails>(
      initial ?? { name: "", slug: "", color: "navy" },
    ),
    // Follow the name until the address is edited by hand.
    [followName, setFollowName] = useState(!initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  function change(next: Partial<ClubDetails>) {
    setDetails({ ...details, ...next });
    setError("");
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ ...details, name: details.name.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="club-form" onSubmit={submit}>
      {!colorOnly && <label className="form-field">
        <span>Club name</span>
        <input
          required
          minLength={2}
          maxLength={60}
          value={details.name}
          onChange={(e) =>
            change({
              name: e.target.value,
              slug: followName ? clubSlugFrom(e.target.value) : details.slug,
            })
          }
        />
      </label>}
      {!colorOnly && (
        <label className="form-field">
          <span>Club link</span>
          <span className="club-address">
            <span>sundayclub.app/</span>
            <input
              aria-label="Club link"
              required
              minLength={3}
              maxLength={40}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              title="Lowercase letters, numbers and single hyphens"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={details.slug}
              onChange={(e) => {
                setFollowName(false);
                change({ slug: e.target.value.toLowerCase() });
              }}
            />
          </span>
          {initial && details.slug !== initial.slug && (
            <small>Links to sundayclub.app/{initial.slug} will still work.</small>
          )}
        </label>
      )}
      <fieldset className="club-colors">
        <legend>Club color</legend>
        {clubColors.map((color) => (
          <label key={color} data-club={color}>
            <input
              type="radio"
              name="color"
              value={color}
              checked={details.color === color}
              onChange={() => change({ color })}
            />
            <Crest small club={{ name: details.name || "Club", slug: colorOnly ? details.slug : "" }} />
            <span>{color[0].toUpperCase() + color.slice(1)}</span>
          </label>
        ))}
      </fieldset>
      {children}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={busy}>
        {busy ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
