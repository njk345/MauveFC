"use client";
import { clubName } from "@/lib/club-path";
import { usePrototype } from "./prototype-provider";

export function useSeasonTeamName(seasonId?: string) {
  const club = usePrototype();
  return club.seasons.find((season) => season.id === (seasonId || club.seasonId))?.teamName || clubName();
}
