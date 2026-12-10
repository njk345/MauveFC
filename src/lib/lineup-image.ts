import {
  formationRows,
  positionSubstitutes,
  sheetName,
  slotPosition,
} from "./lineup-sheet";
import type { LineupPayload, Player } from "./types";

// Render in the signed-in browser only. Row heights include every position sub.
export async function createLineupImage(
  payload: LineupPayload,
  players: Player[],
  heightRatio: number,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image export is unavailable in this browser.");
  const firstNames = payload.firstNamesOnly ?? false;
  const hideNumbers = payload.hideNumbers ?? false;
  const narrowScreen = heightRatio >= 1.6;
  const starterFont = narrowScreen ? 38 : 24;
  const subFont = narrowScreen ? 32 : 20;
  const starterLineHeight = starterFont + 6;
  const subLineHeight = subFont + 6;
  const nameTop = hideNumbers ? (narrowScreen ? 42 : 36) : 110;
  const inset = 24;
  const fieldWidth = canvas.width - inset * 2;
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
    const width = Math.min(narrowScreen ? 400 : 280, fieldWidth / row.length - 24);
    const cells = row.map((slot) => {
      const player = players.find((p) => p.id === payload.starters[slot.index]);
      const nameLines = wrap(
        player ? sheetName(player, firstNames) : "Unassigned",
        starterFont,
        width - 28,
      );
      const nameHeight = Math.max(54, nameLines.length * starterLineHeight + 18);
      const subs = positionSubstitutes(payload, slot.index, players).map(
        (sub) => {
          const name = sheetName(sub, firstNames);
          const lines = wrap(hideNumbers ? name : `#${sub.number} ${name}`, subFont, width - 28);
          return { lines, height: 16 + lines.length * subLineHeight };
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
  const rowsHeight = rows.reduce((sum, row) => sum + row.height, 0);
  const pitchHeight = Math.max(
    Math.round(canvas.width * heightRatio),
    rowsHeight + 72 + (rows.length - 1) * 40,
  );
  canvas.height = pitchHeight;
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
  ctx.fillStyle = "#44344f";
  ctx.fillRect(0, 0, canvas.width, pitchHeight);
  const centerX = canvas.width / 2;
  const fieldRight = canvas.width - inset;
  const goalAreaWidth = fieldWidth / 2;
  ctx.strokeStyle = "#b8a9bc";
  ctx.lineWidth = 2;
  ctx.strokeRect(inset, inset, fieldWidth, pitchHeight - inset * 2);
  ctx.beginPath();
  ctx.moveTo(inset, pitchHeight / 2);
  ctx.lineTo(fieldRight, pitchHeight / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, pitchHeight / 2, 115, 0, Math.PI * 2);
  ctx.stroke();
  const goalAreaLeft = centerX - goalAreaWidth / 2;
  const goalAreaHeight = Math.min(250, pitchHeight * 0.115);
  ctx.strokeRect(goalAreaLeft, inset, goalAreaWidth, goalAreaHeight);
  ctx.strokeRect(goalAreaLeft, pitchHeight - inset - goalAreaHeight, goalAreaWidth, goalAreaHeight);
  const rowGap = (pitchHeight - 72 - rowsHeight) / (rows.length - 1);
  let top = 36;
  for (const row of rows) {
    for (const cell of row.cells) {
      const x = inset + (fieldWidth * cell.slot.x) / 100;
      text(
        slotPosition(payload, cell.slot.index).code,
        x,
        top + (narrowScreen ? 28 : 20),
        narrowScreen ? 28 : 20,
        "#ded5e1",
        "center",
      );
      if (!hideNumbers) {
        box(x - 31, top + 36, 62, 58, "#e3edb8", 12);
        text(
          String(cell.player?.number ?? "—"),
          x,
          top + 76,
          narrowScreen ? 38 : 31,
          "#38273f",
          "center",
        );
      }
      box(
        x - row.width / 2,
        top + nameTop,
        row.width,
        cell.nameHeight,
        hideNumbers ? "#e3edb8" : "#faf8f2",
      );
      cell.nameLines.forEach((line, i) =>
        text(
          line, x, top + nameTop + starterFont + 10 + i * starterLineHeight,
          starterFont, "#38273f", "center",
        ),
      );
      let subTop = top + nameTop + cell.nameHeight + 8;
      for (const sub of cell.subs) {
        box(x - row.width / 2, subTop, row.width, sub.height, "#65516c", 9);
        sub.lines.forEach((line, i) =>
          text(
            line, x, subTop + subFont + 8 + i * subLineHeight,
            subFont, "#fff8ff", "center",
          ),
        );
        subTop += sub.height + 8;
      }
    }
    top += row.height + rowGap;
  }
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
