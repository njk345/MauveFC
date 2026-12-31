import {
  formationRows,
  positionSubstitutes,
  sheetName,
  slotPosition,
} from "./lineup-sheet";
import type { LineupPayload, Match, Player } from "./types";
import { date, time } from "./format";
import { clubPalette } from "./club-colors";
import { positionPitchBoxes } from "./lineup-layout";

// Render in the signed-in browser only. Row heights include every position sub.
export async function createLineupImage(
  match: Match,
  teamName: string,
  payload: LineupPayload,
  players: Player[],
  label: string,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image export is unavailable in this browser.");
  const colors = clubPalette();
  const firstNames = payload.firstNamesOnly ?? false;
  const hideNumbers = payload.hideNumbers ?? false;
  const nameTop = hideNumbers ? 36 : 110;
  const pitchWidth = 1080;
  function wrap(value: string, size: number, width: number) {
    ctx!.font = `600 ${size}px Arial, sans-serif`;
    const lines: string[] = [];
    let line = "";
    for (const word of value.split(/\s+/)) {
      if (ctx!.measureText(line ? `${line} ${word}` : word).width <= width) {
        line = line ? `${line} ${word}` : word;
        continue;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      for (const char of word) {
        if (ctx!.measureText(line + char).width > width && line) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }
  const rows = formationRows(payload.formation).map((row) => {
    const width = Math.min(280, pitchWidth / row.length - 24);
    const cells = row.map((slot) => {
      const player = players.find((p) => p.id === payload.starters[slot.index]);
      const nameLines = wrap(
        player ? sheetName(player, firstNames) : "Unassigned",
        24,
        width - 28,
      );
      const nameHeight = Math.max(54, nameLines.length * 30 + 18);
      const subs = positionSubstitutes(payload, slot.index, players).map(
        (sub) => {
          const name = sheetName(sub, firstNames);
          const lines = wrap(hideNumbers ? name : `#${sub.number} ${name}`, 20, width - 32);
          return { lines, height: 16 + lines.length * 26 };
        },
      );
      const height =
        nameTop +
        nameHeight +
        subs.reduce((sum, sub) => sum + sub.height + 8, 0);
      return { slot, player, nameLines, nameHeight, subs, height };
    });
    return { cells, width, height: Math.max(...cells.map((cell) => cell.height)) };
  });
  const px = 60,
    py = 260,
    pw = pitchWidth;
  const ph = Math.max(
    hideNumbers ? 780 : 1050,
    rows.reduce((sum, row) => sum + row.height, 0) +
      72 +
      (rows.length - 1) * 40,
  );
  const bench = payload.bench
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));
  const benchText =
    bench
      .map((p) => {
        const index = payload.benchPositions?.[p.id];
        return `${hideNumbers ? "" : `#${p.number} `}${sheetName(p, firstNames)}${index !== undefined ? ` (${slotPosition(payload, index).code})` : ""}`;
      })
      .join("  ·  ") || "No substitutes named.";
  const benchLines = wrap(benchText, 24, 1080);
  canvas.height = Math.max(
    hideNumbers ? 1450 : 1720,
    py + ph + 195 + benchLines.length * 36 + 100,
  );
  const text = (
    value: string,
    x: number,
    y: number,
    size: number,
    color: string,
    align: CanvasTextAlign = "left",
  ) => {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.font = `600 ${size}px Arial, sans-serif`;
    ctx.fillText(value, x, y);
  };
  const fitText = (value: string, y: number, size: number, color: string) => {
    ctx.font = `600 ${size}px Arial, sans-serif`;
    const width = ctx.measureText(value).width;
    text(value, px, y, width > pw ? (size * pw) / width : size, color);
  };
  const box = (
    x: number,
    y: number,
    width: number,
    height: number,
    fill: string,
    radius = 10,
  ) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fill();
  };
  ctx.fillStyle = "#faf8f2";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  fitText(teamName, 75, 40, colors.ink);
  text(label.toUpperCase(), 60, 118, 19, colors.label);
  fitText(`vs ${match.opponent}`, 180, 36, colors.ink);
  text(
    `MD ${match.round} · ${date(match.kickoff, "long")} · ${time(match.kickoff)}`,
    60,
    222,
    22,
    colors.detail,
  );
  box(px, py, pw, ph, colors.pitch, 20);
  ctx.strokeStyle = colors.pitchLine;
  ctx.lineWidth = 2;
  ctx.strokeRect(px + 24, py + 24, pw - 48, ph - 48);
  ctx.beginPath();
  ctx.moveTo(px + 24, py + ph / 2);
  ctx.lineTo(px + pw - 24, py + ph / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px + pw / 2, py + ph / 2, 115, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(px + pw * 0.25, py + 24, pw * 0.5, 120);
  ctx.strokeRect(px + pw * 0.25, py + ph - 144, pw * 0.5, 120);
  const rowGap =
    (ph - 72 - rows.reduce((sum, row) => sum + row.height, 0)) /
    (rows.length - 1);
  let rowTop = 36;
  const defaults = rows.flatMap((row) => {
    const slots = row.cells.map((cell) => ({
      index: cell.slot.index,
      x: (pw * cell.slot.x) / 100 - row.width / 2,
      y: rowTop,
      width: row.width,
      height: cell.height,
    }));
    rowTop += row.height + rowGap;
    return slots;
  });
  const positions = positionPitchBoxes(defaults, { width: pw, height: ph }, payload.pitchOffsets);
  for (const row of rows) {
    for (const cell of row.cells) {
      const position = positions.find((box) => box.index === cell.slot.index)!;
      const x = px + position.x + row.width / 2;
      const top = py + position.y;
      text(
        slotPosition(payload, cell.slot.index).code,
        x,
        top + 20,
        20,
        colors.pitchLabel,
        "center",
      );
      if (!hideNumbers) {
        box(x - 31, top + 36, 62, 58, colors.shirt, 12);
        text(
          String(cell.player?.number ?? "—"),
          x,
          top + 76,
          31,
          colors.ink,
          "center",
        );
      }
      box(
        x - row.width / 2,
        top + nameTop,
        row.width,
        cell.nameHeight,
        hideNumbers ? colors.shirt : "#faf8f2",
      );
      cell.nameLines.forEach((line, i) =>
        text(line, x, top + nameTop + 34 + i * 30, 24, colors.ink, "center"),
      );
      let subTop = top + nameTop + cell.nameHeight + 8;
      for (const sub of cell.subs) {
        box(x - row.width / 2, subTop, row.width, sub.height, colors.substitute, 9);
        sub.lines.forEach((line, i) =>
          text(line, x, subTop + 28 + i * 26, 20, "#fff8ff", "center"),
        );
        subTop += sub.height + 8;
      }
    }
  }
  const count = payload.starters.length;
  text(`${count}V${count} · FORMATION ${payload.formation}`, 60, py + ph + 50, 22, colors.label);
  text("SUBSTITUTES", 60, py + ph + 100, 20, colors.label);
  benchLines.forEach((line, i) =>
    text(line, 60, py + ph + 144 + i * 36, 24, colors.ink),
  );
  fitText(`TEAM LINEUP · ${teamName}`, canvas.height - 40, 17, colors.label);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("The formation image could not be created.")),
      "image/png",
    ),
  );
}
