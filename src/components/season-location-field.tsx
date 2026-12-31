"use client";
import { useEffect, useState } from "react";
import {
  fieldMapUrl,
  seasonFieldLocation,
} from "@/features/seasons/field-location";

/** The season's own location, with the map teammates would get from it. */
export function SeasonLocationField({
  label = "Where you play",
  imported,
  value,
  onChange,
}: {
  label?: string;
  imported: boolean;
  value: string;
  onChange: (location: string) => void;
}) {
  // Wait for a pause in typing, so each letter doesn't load another map.
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 800);
    return () => clearTimeout(timer);
  }, [value]);
  const field = value.trim() ? seasonFieldLocation(settled, []) : undefined;
  return (
    <div className="season-location-field">
      <label className="form-field">
        <span>{label} · optional</span>
        <input
          aria-label={label}
          maxLength={150}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. McCarren Park, Brooklyn"
        />
        <small>
          {imported
            ? "The map falls back on this when LeagueApps doesn’t give a game’s location."
            : "The map falls back on this when a game doesn’t name a place, like “Field 2”."}
        </small>
      </label>
      {field && (
        <div className="season-location-preview">
          <iframe
            title={`Map preview: ${field.name}`}
            src={fieldMapUrl(field.query)}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
          />
          <small>Wrong spot? Add the full name and city.</small>
        </div>
      )}
    </div>
  );
}
