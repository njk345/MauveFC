import { clubPalette } from "./club-colors";

export type ResultCard = {
  team: string;
  opponent: string;
  home: number;
  away: number;
  date: string;
  round: string;
  decision: string;
  mvp?: string;
};

export async function createResultImage(card: ResultCard): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1080;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare the result image.");

  const colors = clubPalette();
  const background = ctx.createLinearGradient(0, 0, 1080, 1080);
  background.addColorStop(0, colors.ink);
  background.addColorStop(1, colors.resultEnd);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.strokeStyle = colors.resultLine;
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, 984, 984);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = (value: string, y: number, size: number, color: string, maxWidth = 880) => {
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    const scale = Math.min(1, maxWidth / ctx.measureText(value).width);
    ctx.font = `700 ${Math.floor(size * scale)}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(value, 540, y);
  };

  label(card.round.toUpperCase(), 148, 33, colors.resultLabel);
  label(card.team, 290, 67, "#fff3f4");
  label(`${card.home} – ${card.away}`, 490, 238, "#fff3f4");
  label(card.opponent, 681, 67, "#fff3f4");
  ctx.beginPath();
  ctx.moveTo(178, 785);
  ctx.lineTo(902, 785);
  ctx.stroke();
  if (card.mvp) {
    label("MATCH MVP", 830, 25, colors.resultLabel);
    label(card.mvp, 885, 52, "#fff3f4");
    const matchDetails = [card.decision, card.date].filter(Boolean).join(" · ");
    if (matchDetails) label(matchDetails, 964, 31, colors.resultLabel);
  } else {
    if (card.decision) label(card.decision, 853, 36, "#fff3f4");
    if (card.date) label(card.date, card.decision ? 938 : 898, 37, colors.resultLabel);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error("Could not prepare the result image.")),
      "image/png",
    );
  });
  return new File([blob], "match-result.png", { type: "image/png" });
}
