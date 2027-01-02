import type { CareerNumbers } from "@/lib/types";

/** Adds seasons together. A total is known once any season recorded it. */
export function careerTotals(seasons: CareerNumbers[]): CareerNumbers {
  const sum = (key: "appearances" | "goals" | "assists" | "wins" | "draws" | "losses") =>
    seasons.reduce((total, season) => total + season[key], 0);
  return {
    appearances: sum("appearances"),
    goals: sum("goals"),
    assists: sum("assists"),
    appearancesKnown: seasons.some((season) => season.appearancesKnown),
    goalsKnown: seasons.some((season) => season.goalsKnown),
    assistsKnown: seasons.some((season) => season.assistsKnown),
    wins: sum("wins"),
    draws: sum("draws"),
    losses: sum("losses"),
  };
}
