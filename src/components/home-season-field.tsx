"use client";
import { clubName } from "@/lib/club-path";

import { useRef, useState } from "react";
import { CalendarDays, Copy, MapPin, X } from "lucide-react";
import { seasonFieldLocation } from "@/features/seasons/field-location";
import { clubId, configured, supabaseUrl } from "@/lib/supabase/config";
import type { Match, Season } from "@/lib/types";
import { Modal } from "./modal";

export function HomeSeasonField({
  season,
  fixtures,
  next,
  scheduleUrl,
}: {
  season: Season;
  fixtures: Match[];
  next?: Match;
  scheduleUrl?: string;
}) {
  const [subscribing, setSubscribing] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const feedInput = useRef<HTMLInputElement>(null);
  const field = seasonFieldLocation(season.location, fixtures, next, scheduleUrl);
  const map = field
    ? `https://www.google.com/maps?${new URLSearchParams({ q: field.query, output: "embed" })}`
    : "";
  const directions = field
    ? `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination: field.query })}`
    : "";
  const feed = configured
    ? `${new URL("/functions/v1/season-calendar", supabaseUrl)}?${new URLSearchParams({ club: clubId, season: season.id })}`
    : "";
  if (!field && !feed) return null;

  async function copyFeed() {
    try {
      await navigator.clipboard.writeText(feed);
      setCopyStatus("Calendar link copied.");
    } catch {
      feedInput.current?.focus();
      feedInput.current?.select();
      setCopyStatus("Calendar link selected. Copy it to subscribe.");
    }
  }

  return (
    <section className="home-season-field" aria-labelledby="season-field-heading">
      <div className="season-field-info">
        <h2 id="season-field-heading">{field ? "Season field" : "Season calendar"}</h2>
        {field && (
          <>
            <h3>{field.name}</h3>
            {field.detail && <p>{field.detail}</p>}
            <a className="text-link season-map-link" href={directions} target="_blank" rel="noreferrer">
              <MapPin size={17} aria-hidden="true" /> Directions in Google Maps
            </a>
          </>
        )}
        {feed && (
          <div className="season-calendar-action">
            <button
              className="button"
              type="button"
              onClick={() => {
                setCopyStatus("");
                setSubscribing(true);
              }}
            >
              <CalendarDays size={17} aria-hidden="true" /> Subscribe to season calendar
            </button>
            <p>Get this season’s fixture dates, venues, and schedule changes in your calendar.</p>
          </div>
        )}
      </div>
      {field && (
        <iframe
          className="season-field-map"
          title={`Google Maps: ${field.name}`}
          src={map}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
      {subscribing && (
        <Modal onClose={() => setSubscribing(false)}>
          <section
            className="dialog season-calendar-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="season-calendar-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              autoFocus
              className="dialog-close icon-button"
              type="button"
              aria-label="Close calendar subscription"
              onClick={() => setSubscribing(false)}
            >
              <X size={20} />
            </button>
            <h2 id="season-calendar-title">Subscribe to the season calendar</h2>
            <p>{season.teamName || clubName()} · {season.name}</p>
            <div className="season-calendar-options">
              <a className="button" href={feed.replace(/^https?:/, "webcal:")}>
                <CalendarDays size={17} aria-hidden="true" /> Open calendar app
              </a>
              <button className="button secondary" type="button" onClick={() => void copyFeed()}>
                <Copy size={16} aria-hidden="true" /> Copy feed link
              </button>
            </div>
            <label className="form-field">
              <span>Calendar feed URL</span>
              <input ref={feedInput} type="url" value={feed} readOnly onFocus={(e) => e.target.select()} />
            </label>
            <p>In Google Calendar on the web, use <strong>Other calendars → From URL</strong> and paste the feed link.</p>
            {copyStatus && <p role="status">{copyStatus}</p>}
          </section>
        </Modal>
      )}
    </section>
  );
}
