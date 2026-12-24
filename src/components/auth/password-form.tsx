"use client";
import { useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { getBrowserClient } from "@/lib/supabase/client";

function passwordError(code?: string) {
  switch (code) {
    case "same_password":
      return "That’s already your password. Choose a different one.";
    case "weak_password":
      return "Choose a stronger password.";
    case "reauthentication_needed":
      return "For your security, sign out and sign in again before changing your password.";
    default:
      return "Your password could not be saved. Try again, or sign out and sign in first.";
  }
}

export function PasswordForm({
  email,
  submitLabel,
  onSaved,
  onCancel,
}: {
  email?: string;
  submitLabel: string;
  onSaved: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const [password, setPassword] = useState(""),
    [confirmPassword, setConfirmPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    if (password.length < 10) {
      setError("Use at least 10 characters.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await getBrowserClient().auth.updateUser({ password });
      if (error) throw new Error(passwordError(error.code));
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save password.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save}>
      <p className="help-text">Signed in as {email}</p>
      {/* Lets password managers save the new password against this account. */}
      <input
        className="sr-only"
        type="text"
        autoComplete="username"
        value={email ?? ""}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
      />
      <label className="form-field">
        <span>New password</span>
        <input
          required
          type="password"
          minLength={10}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <p className="help-text">Use at least 10 characters.</p>
      <label className="form-field">
        <span>Confirm password</span>
        <input
          required
          type="password"
          minLength={10}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
      </label>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={busy}>
        {busy ? "Saving…" : submitLabel}
        <ArrowRight size={15} />
      </button>
      {onCancel && (
        <button
          className="text-link"
          type="button"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      )}
    </form>
  );
}
