import type { positionCodes } from "./types";

type PositionCode = (typeof positionCodes)[keyof typeof positionCodes];
const pairedRoles = {
  LCB: "CB", RCB: "CB",
  LCM: "CM", RCM: "CM",
  LDM: "DM", RDM: "DM",
} as const;
type PairedSlot = keyof typeof pairedRoles;
type SlotLabel = PositionCode | PairedSlot;

// Rows run from defense to attack. The goalkeeper is added at index zero.
// Keep these in sync with private.lineup_formation_positions in Supabase.
const layouts = {
  "1-1": [["CB"], ["ST"]],
  "2-1": [["LB", "RB"], ["ST"]],
  "1-1-1": [["CB"], ["CM"], ["ST"]],
  "2-2": [["LB", "RB"], ["LS", "RS"]],
  "2-1-1": [["LB", "RB"], ["CM"], ["ST"]],
  "1-2-1": [["CB"], ["LM", "RM"], ["ST"]],
  "2-2-1": [["LB", "RB"], ["LM", "RM"], ["ST"]],
  "2-1-2": [["LB", "RB"], ["CM"], ["LS", "RS"]],
  "3-1-1": [["LB", "CB", "RB"], ["CM"], ["ST"]],
  "2-3-1": [["LB", "RB"], ["LM", "CM", "RM"], ["ST"]],
  "3-2-1": [["LB", "CB", "RB"], ["LM", "RM"], ["ST"]],
  "2-2-2": [["LB", "RB"], ["LM", "RM"], ["LS", "RS"]],
  "3-3-1": [["LB", "CB", "RB"], ["LM", "CM", "RM"], ["ST"]],
  "3-2-2": [["LB", "CB", "RB"], ["LM", "RM"], ["LS", "RS"]],
  "2-3-2": [["LB", "RB"], ["LM", "CM", "RM"], ["LS", "RS"]],
  "3-3-2": [["LB", "CB", "RB"], ["LM", "CM", "RM"], ["LS", "RS"]],
  "3-4-1": [["LB", "CB", "RB"], ["LM", "LCM", "RCM", "RM"], ["ST"]],
  "4-3-1": [["LB", "LCB", "RCB", "RB"], ["LM", "CM", "RM"], ["ST"]],
  "4-3-2": [["LB", "LCB", "RCB", "RB"], ["LM", "CM", "RM"], ["LS", "RS"]],
  "4-4-1": [["LB", "LCB", "RCB", "RB"], ["LM", "LCM", "RCM", "RM"], ["ST"]],
  "3-4-2": [["LB", "CB", "RB"], ["LM", "LCM", "RCM", "RM"], ["LS", "RS"]],
  "4-4-2": [["LB", "LCB", "RCB", "RB"], ["LM", "LCM", "RCM", "RM"], ["LS", "RS"]],
  "4-3-3": [["LB", "LCB", "RCB", "RB"], ["LCM", "CM", "RCM"], ["LW", "ST", "RW"]],
  "3-5-2": [["LB", "CB", "RB"], ["LM", "LCM", "CM", "RCM", "RM"], ["LS", "RS"]],
  "4-2-3-1": [["LB", "LCB", "RCB", "RB"], ["LDM", "RDM"], ["LW", "AM", "RW"], ["ST"]],
} as const satisfies Record<string, readonly (readonly SlotLabel[])[]>;

export type Formation = keyof typeof layouts;
type Slot = { label: SlotLabel; code: PositionCode; x: number; row: number };

export const formations = Object.fromEntries(
  Object.entries(layouts).map(([formation, layout]) => [
    formation,
    ([["GK"], ...layout] as readonly (readonly SlotLabel[])[]).flatMap((line, row) =>
      line.map((label, index): Slot => ({
        label,
        code: pairedRoles[label as PairedSlot] ?? (label as PositionCode),
        x: ((index + 0.5) * 100) / line.length,
        row,
      })),
    ),
  ]),
) as Record<Formation, Slot[]>;

const shapes = Object.keys(formations) as Formation[];
export function formationsForCount(count: number) {
  return shapes.filter((formation) => formations[formation].length === count);
}

export const lineupPlayerCounts = [...new Set(shapes.map((shape) => formations[shape].length))]
  .sort((a, b) => a - b);

export function seasonPlayerCount(format?: string) {
  const sides = format?.match(/\b(\d{1,2})\s*(?:vs?\.?|x|×|on)\s*(\d{1,2})\b/i);
  const aSide = format?.match(/\b(\d{1,2})[\s-]*a[\s-]*side\b/i);
  const count = sides && sides[1] === sides[2] ? Number(sides[1]) : Number(aSide?.[1]);
  return lineupPlayerCounts.includes(count) ? count : 7;
}

export function defaultFormation(count: number): Formation {
  return formationsForCount(count)[0] ?? "2-3-1";
}
