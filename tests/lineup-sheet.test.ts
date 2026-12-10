import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultFormation, formations, seasonPlayerCount } from "../src/lib/formations";
import {
  changeFormation,
  sheetName,
  withoutBenchPosition,
} from "../src/lib/lineup-sheet";
import type { LineupPayload, Player } from "../src/lib/types";

test("changing formation retains matching substitute roles and frees removed roles", () => {
  const sheet: LineupPayload = {
    formation: "3-2-1",
    starters: Array(7).fill(null),
    bench: ["a", "b", "c"],
    benchPositions: { a: 4, b: 2, c: 0 },
  };
  const next = changeFormation(sheet, "2-3-1");
  assert.deepEqual(next.benchPositions, { a: 3, c: 0 });
  assert.deepEqual(next.bench, ["a", "b", "c"]);
  assert.deepEqual(sheet.benchPositions, { a: 4, b: 2, c: 0 });
  assert.deepEqual(withoutBenchPosition(next, "a"), { c: 0 });
});
test("first-name display keeps compound given names and leaves roster names intact", () => {
  const player = { name: "  María-José de la Cruz " } as Player;
  assert.equal(sheetName(player, true), "María-José");
  assert.equal(sheetName(player), "María-José de la Cruz");
  assert.equal(player.name, "  María-José de la Cruz ");
  assert.equal(sheetName({ name: "Alex" } as Player, true), "Alex");
});

test("the season format supplies the count for a new sheet with a seven-a-side fallback", () => {
  for (const [format, count] of [
    [undefined, 7], ["coed", 7], ["7v5", 7], ["7v7 coed", 7],
    ["5v5", 5], ["5 v. 5 coed", 5], ["11-a-side", 11], ["8 × 8", 8],
  ] as const) {
    assert.equal(seasonPlayerCount(format), count);
    assert.equal(formations[defaultFormation(count)].length, count);
  }
});

test("changing player count preserves names and moves excess starters to the bench", () => {
  const sheet: LineupPayload = {
    formation: "2-3-1",
    starters: ["keeper", "left", "right", "wide", "middle", "wing", "striker"],
    bench: ["reserve"],
    benchPositions: { reserve: 2 },
    hideNumbers: true,
  };
  const smaller = changeFormation(sheet, "2-2");
  assert.deepEqual(smaller.starters, ["keeper", "left", "right", "wide", "middle"]);
  assert.deepEqual(smaller.bench, ["reserve", "wing", "striker"]);
  assert.deepEqual(smaller.benchPositions, { reserve: 2 });
  assert.equal(smaller.hideNumbers, true);
  const bigger = changeFormation(smaller, "4-4-2");
  assert.equal(bigger.starters.length, 11);
  assert.deepEqual(bigger.starters.filter(Boolean), smaller.starters);
  assert.deepEqual(bigger.bench, smaller.bench);
});
