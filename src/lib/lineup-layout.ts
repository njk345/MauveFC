import type { LineupPayload } from "./types";

export type PitchSize = { width: number; height: number };
export type PitchBox = PitchSize & { index: number; x: number; y: number };

const gap = 4;

function keepInside(value: number, size: number, limit: number) {
  return Math.max(gap, Math.min(value, limit - size - gap));
}

export function movePitchBox(box: PitchBox, dx: number, dy: number, pitch: PitchSize): PitchBox {
  return {
    ...box,
    x: keepInside(box.x + dx, box.width, pitch.width),
    y: keepInside(box.y + dy, box.height, pitch.height),
  };
}

export function touchesOtherSlot(box: PitchBox, others: PitchBox[]) {
  return others.some((other) =>
    box.index !== other.index &&
    box.x < other.x + other.width + gap &&
    box.x + box.width + gap > other.x &&
    box.y < other.y + other.height + gap &&
    box.y + box.height + gap > other.y,
  );
}

export function positionPitchBoxes(
  defaults: PitchBox[],
  pitch: PitchSize,
  offsets: LineupPayload["pitchOffsets"],
) {
  if (!offsets) return defaults;
  const boxes = defaults.map((box) => {
    const offset = offsets[box.index];
    return offset
      ? movePitchBox(box, offset.x * pitch.width / 100, offset.y * pitch.height / 100, pitch)
      : box;
  });

  // A narrower screen or a longer name can make previously separated boxes
  // touch. Find the closest open position without changing the saved offsets.
  for (const [index, box] of boxes.entries()) {
    if (!offsets[box.index] || !touchesOtherSlot(box, boxes)) continue;
    const x = [box.x, gap, pitch.width - box.width - gap];
    const y = [box.y, gap, pitch.height - box.height - gap];
    for (const other of boxes) {
      if (other.index === box.index) continue;
      x.push(other.x - box.width - gap, other.x + other.width + gap);
      y.push(other.y - box.height - gap, other.y + other.height + gap);
    }
    let closest: PitchBox | undefined;
    let distance = Infinity;
    for (const left of x) {
      for (const top of y) {
        const candidate = movePitchBox(box, left - box.x, top - box.y, pitch);
        const delta = Math.hypot(candidate.x - box.x, candidate.y - box.y);
        if (delta < distance && !touchesOtherSlot(candidate, boxes)) {
          closest = candidate;
          distance = delta;
        }
      }
    }
    if (!closest) return defaults;
    boxes[index] = closest;
  }
  return boxes;
}
