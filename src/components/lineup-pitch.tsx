"use client";
import { useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { GripVertical } from "lucide-react";
import {
  movePitchBox,
  positionPitchBoxes,
  touchesOtherSlot,
  type PitchBox,
  type PitchSize,
} from "@/lib/lineup-layout";
import {
  formationRows,
  positionSubstitutes,
  sheetName,
  slotPosition,
  withoutBenchPosition,
} from "@/lib/lineup-sheet";
import type { LineupPayload, Player } from "@/lib/types";

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function LineupPitch({
  payload,
  players,
  firstNames,
  hideNumbers,
  busy,
  onChange,
}: {
  payload: LineupPayload;
  players: Player[];
  firstNames: boolean;
  hideNumbers: boolean;
  busy: boolean;
  onChange?: (payload: LineupPayload) => void;
}) {
  const pitchRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; start: PitchBox } | null>(null);
  const [geometry, setGeometry] = useState<{ pitch: PitchSize; boxes: PitchBox[] }>();
  const [preview, setPreview] = useState<PitchBox>();
  const editing = Boolean(onChange);

  useLayoutEffect(() => {
    const pitch = pitchRef.current;
    if (!pitch) return;
    const slots = [...pitch.querySelectorAll<HTMLElement>("[data-lineup-slot]")];
    function measure() {
      if (!pitch) return;
      setGeometry({
        pitch: { width: pitch.clientWidth, height: pitch.clientHeight },
        boxes: slots.map((slot) => {
          const row = slot.offsetParent as HTMLElement;
          return {
            index: Number(slot.dataset.lineupSlot),
            x: row.offsetLeft + slot.offsetLeft,
            y: row.offsetTop + slot.offsetTop,
            width: slot.offsetWidth,
            height: slot.offsetHeight,
          };
        }),
      });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pitch);
    slots.forEach((slot) => observer.observe(slot));
    return () => observer.disconnect();
  }, [payload.formation]);

  const placed = geometry ? positionPitchBoxes(geometry.boxes, geometry.pitch, payload.pitchOffsets) : [];
  const blocked = preview && touchesOtherSlot(preview, placed);

  function startDrag(e: PointerEvent<HTMLButtonElement>, index: number) {
    if (e.button !== 0 || dragRef.current) return;
    const start = placed.find((box) => box.index === index);
    if (!start) return;
    dragRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, start };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function dragPosition(e: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!geometry || !drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) < 3) return;
    return movePitchBox(drag.start, dx, dy, geometry.pitch);
  }
  function cancelDrag() {
    dragRef.current = null;
    setPreview(undefined);
  }
  function applyPosition(box: PitchBox, start: PitchBox) {
    if (!geometry || touchesOtherSlot(box, placed) || (box.x === start.x && box.y === start.y)) return;
    const origin = geometry.boxes.find((item) => item.index === box.index);
    if (!origin) return;
    const x = (box.x - origin.x) * 100 / geometry.pitch.width;
    const y = (box.y - origin.y) * 100 / geometry.pitch.height;
    const pitchOffsets = { ...payload.pitchOffsets, [box.index]: { x, y } };
    onChange?.({ ...payload, pitchOffsets });
  }
  function finishDrag(e: PointerEvent<HTMLButtonElement>) {
    const box = dragPosition(e);
    if (box && dragRef.current) applyPosition(box, dragRef.current.start);
    cancelDrag();
  }
  function moveWithKeys(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = arrows[e.key];
    if (!direction) return;
    e.preventDefault();
    const box = placed.find((item) => item.index === index);
    if (!box || !geometry) return;
    const [x, y] = direction;
    applyPosition(movePitchBox(box, x * 8, y * 8, geometry.pitch), box);
  }

  return (
    <>
      {editing && (
        <div className="formation-layout-controls">
          <p className="help-text" id="formation-move-help">Drag a position handle or use the arrow keys to move it.</p>
          {payload.pitchOffsets && (
            <button
              type="button"
              className="text-link"
              disabled={busy}
              onClick={() => onChange?.({ ...payload, pitchOffsets: undefined })}
            >
              Reset positions
            </button>
          )}
        </div>
      )}
      <div
        ref={pitchRef}
        className={`formation-pitch formation-team-sheet${hideNumbers ? " formation-no-numbers" : ""}`}
        aria-label={`${payload.formation} formation`}
      >
        <div className="pitch-boundary" />
        <div className="pitch-halfway" />
        <div className="pitch-circle" />
        <div className="pitch-goal-area top" />
        <div className="pitch-goal-area bottom" />
        {formationRows(payload.formation).map((row, rowIndex) => (
          <div className="formation-row" key={rowIndex} data-slots={row.length}>
            {row.map((slot) => {
              const i = slot.index,
                player = players.find((p) => p.id === payload.starters[i]);
              const subs = positionSubstitutes(payload, i, players);
              const role = slotPosition(payload, i);
              const origin = geometry?.boxes.find((box) => box.index === i);
              const moving = preview?.index === i;
              const position = moving ? preview : placed.find((box) => box.index === i);
              const transform = position && origin
                ? `translate(${position.x - origin.x}px, ${position.y - origin.y}px)`
                : undefined;
              return (
                <div
                  className={`formation-slot${moving ? " is-moving" : ""}${moving && blocked ? " is-blocked" : ""}`}
                  key={i}
                  data-slot={slot.label}
                  data-lineup-slot={i}
                  style={{ transform }}
                >
                  {editing ? (
                    <button
                      type="button"
                      className="formation-position formation-move-handle"
                      title={role.name}
                      aria-label={`Move ${slot.label}`}
                      aria-describedby="formation-move-help"
                      disabled={busy}
                      onPointerDown={(e) => startDrag(e, i)}
                      onPointerMove={(e) => setPreview(dragPosition(e))}
                      onPointerUp={finishDrag}
                      onPointerCancel={cancelDrag}
                      onLostPointerCapture={cancelDrag}
                      onKeyDown={(e) => moveWithKeys(e, i)}
                    >
                      <GripVertical size={13} aria-hidden="true" />
                      {role.code}
                    </button>
                  ) : (
                    <span className="formation-position" title={role.name}>{role.code}</span>
                  )}
                  {!hideNumbers && (
                    <span className="formation-player-number">
                      {player?.number ?? "—"}
                    </span>
                  )}
                  {editing ? (
                    <select
                      aria-label={`Starter ${slot.label}`}
                      disabled={busy}
                      value={payload.starters[i] || ""}
                      onChange={(e) => {
                        const starters = [...payload.starters];
                        starters[i] = e.target.value || null;
                        onChange?.({
                          ...payload,
                          starters,
                          bench: payload.bench.filter(
                            (id) => id !== e.target.value,
                          ),
                          benchPositions: withoutBenchPosition(
                            payload,
                            e.target.value,
                          ),
                        });
                      }}
                    >
                      <option value="">Choose player</option>
                      {players
                        .filter(
                          (p) =>
                            p.id === payload.starters[i] ||
                            !payload.starters.includes(p.id),
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {hideNumbers ? "" : `#${p.number} `}
                            {sheetName(p, firstNames)}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <strong className="formation-starter-name">
                      {player ? sheetName(player, firstNames) : "Unassigned"}
                    </strong>
                  )}
                  {subs.length > 0 && (
                    <ul
                      className="formation-position-subs"
                      aria-label={`Substitutes for ${slot.label}`}
                    >
                      {subs.map((sub) => (
                        <li key={sub.id}>
                          {!hideNumbers && (
                            <span className="position-sub-number">#{sub.number} </span>
                          )}
                          {sheetName(sub, firstNames)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
