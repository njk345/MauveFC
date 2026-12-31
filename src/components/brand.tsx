"use client";
import type { CSSProperties } from "react";
import { mauveSlug } from "@/lib/club-path";
import { useClub } from "./club-provider";

/** Up to three initials for a club without its own crest. */
export function clubInitials(name: string) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  return (words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 2)).toUpperCase();
}
export function SundayMark() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <circle cx="18" cy="18" r="17" fill="var(--plum)" />
      <path d="M8 21a10 10 0 0 1 20 0Z" fill="var(--lime)" />
      <path d="M7 24.5h22M18 6v3M8.8 9.8l2.1 2.1M27.2 9.8l-2.1 2.1" stroke="var(--lime)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
export function Crest({
  small = false,
  className = "",
  club,
}: {
  small?: boolean;
  className?: string;
  /** Defaults to the open club. */
  club?: { name: string; slug: string };
}) {
  const open = useClub(),
    shown = club ?? open,
    name = shown?.name ?? "Mauve FC",
    initials = shown && shown.slug !== mauveSlug ? clubInitials(name) : "";
  return (
    <svg
      className={`crest ${className}`}
      width={small ? 36 : 60}
      height={small ? 42 : 70}
      viewBox="0 0 60 70"
      fill="none"
      aria-label={`${name} crest`}
      role="img"
    >
      <path
        d="M4 4h52v34c0 14-14 23-26 29C18 61 4 52 4 38V4Z"
        fill="currentColor"
      />
      <path
        d="M9 9h42v28c0 11-11 19-21 24C20 56 9 48 9 37V9Z"
        stroke="var(--crest-line)"
      />
      {initials ? (
        <text
          x="30"
          y="41"
          textAnchor="middle"
          fill="var(--crest-line)"
          fontFamily="var(--display)"
          fontWeight="700"
          fontSize={initials.length > 2 ? 19 : 25}
        >
          {initials}
        </text>
      ) : (
        <path
          d="M17 43V23l13 11 13-11v20h-7v-7l-6 5-6-5v7h-7Z"
          fill="var(--crest-line)"
        />
      )}
      <path
        d="M19 17h22M25 49h10"
        stroke="var(--crest-line)"
        strokeWidth="2"
      />
    </svg>
  );
}
export function OpponentBadge({
  code,
  color,
  small = false,
}: {
  code: string;
  color: string;
  small?: boolean;
}) {
  return (
    <span
      className={`opponent-badge ${small ? "small" : ""}`}
      style={{ "--opponent": color } as CSSProperties}
    >
      {code}
    </span>
  );
}
export function Jersey({
  number,
  className = "",
}: {
  number: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 220 220"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`shirt-${number}`}
          x1="30"
          y1="20"
          x2="190"
          y2="210"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="var(--tint-68)" />
          <stop offset="1" stopColor="var(--tint-50)" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="204" rx="65" ry="7" fill="var(--plum)" opacity=".08" />
      <path
        d="m67 30-40 24-16 44 38 14 15-27v112h92V85l15 27 38-14-16-44-40-24-21 10h-44L67 30Z"
        fill={`url(#shirt-${number})`}
      />
      <path d="m88 30 22 13 22-13-7 20H95l-7-20Z" fill="var(--plum)" />
      <path
        d="M67 30 52 71M153 30l15 41M64 185h92"
        stroke="var(--tint-85)"
        strokeWidth="3"
        opacity=".5"
      />
      <text
        x="110"
        y="139"
        textAnchor="middle"
        fill="#f7f3eb"
        fontSize="63"
        fontWeight="700"
        fontFamily="Barlow Condensed,sans-serif"
      >
        {number}
      </text>
      <path d="M137 61h11v9l-5.5 5-5.5-5v-9Z" fill="var(--tint-92)" />
    </svg>
  );
}
