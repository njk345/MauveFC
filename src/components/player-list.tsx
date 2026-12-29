"use client";
import Link from "@/components/club-link";
import { useEffect, useRef, useState } from "react";
import type { playerStats } from "@/features/stats/queries";
import { playerHref } from "@/lib/player-link";
import { playerPhotoSrc } from "@/lib/player-photo";
import { positionGroupLabel } from "@/lib/player-positions";
import { readPlayerProfileExtras } from "@/lib/supabase/repository";

type ListedPlayer = ReturnType<typeof playerStats>[number];

// Photos are private and served one at a time. Keep them in memory for the
// current account only, so the list can refresh without downloading them again.
let photoCache = { owner: "", photos: new Map<string, Promise<string | undefined>>() };

/** Call after a photo changes, so the list shows the new one. */
export function forgetPhotos() {
  photoCache = { owner: "", photos: new Map() };
}

function loadPhoto(owner: string, playerId: string) {
  if (photoCache.owner !== owner) photoCache = { owner, photos: new Map() };
  const { photos } = photoCache;
  let photo = photos.get(playerId);
  if (!photo) {
    photo = readPlayerProfileExtras(playerId).then(
      (extras) => extras.photo,
      () => {
        photos.delete(playerId);
        return undefined;
      },
    );
    photos.set(playerId, photo);
  }
  return photo;
}

/** The shirt number, replaced by the player's photo once it scrolls into view. */
function PlayerPicture({ player, owner }: { player: ListedPlayer; owner?: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const [loaded, setLoaded] = useState<{ owner: string; photo?: string }>();
  useEffect(() => {
    if (!owner || !element.current) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void loadPhoto(owner, player.id).then((photo) => {
          if (active) setLoaded({ owner, photo });
        });
      },
      { rootMargin: "200px" },
    );
    observer.observe(element.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [owner, player.id]);
  const photo = owner && loaded?.owner === owner ? loaded.photo : undefined;
  return (
    <span className="player-picture" ref={element} aria-hidden="true">
      {photo ? <img src={playerPhotoSrc(photo)} alt="" /> : player.number}
    </span>
  );
}

export function PlayerList({
  players,
  photoOwner,
}: {
  players: ListedPlayer[];
  photoOwner?: string;
}) {
  return (
    <div className="player-list">
      <div className="player-list-head" aria-hidden="true">
        <span>Player</span>
        <span>Apps</span>
        <span>Goals</span>
        <span>Assists</span>
      </div>
      <ul>
        {players.map((p) => (
          <li key={p.id}>
            <Link className="player-row" href={playerHref(p.id)}>
              <PlayerPicture player={p} owner={photoOwner} />
              <span className="player-row-name">
                <strong>{p.name}</strong>
                <small>
                  #{p.number} · {positionGroupLabel(p)}
                </small>
              </span>
              {(
                [
                  ["appearances", p.appearancesKnown, p.appearances],
                  ["goals", p.goalsKnown, p.goals],
                  ["assists", p.assistsKnown, p.assists],
                ] as const
              ).map(([label, known, value]) => (
                <span className="player-row-stat" key={label}>
                  {known ? value : "—"}
                  <span className="sr-only"> {label}</span>
                </span>
              ))}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
