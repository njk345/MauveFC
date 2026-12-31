"use client";

import { useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import { canShareImage, shareCancelled } from "@/lib/image-sharing";
import { useClub } from "./club-provider";
import { createResultImage, type ResultCard } from "@/lib/result-image";

export function ResultShare({ card, disabled = false }: { card: ResultCard; disabled?: boolean }) {
  // The image is drawn in the club's color, so a new color needs a new image.
  const color = useClub()?.color;
  const input = JSON.stringify({ ...card, color });
  const [prepared, setPrepared] = useState<{ input: string; file?: File }>();
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const current = prepared?.input === input ? prepared : undefined;
  const file = current?.file;

  useEffect(() => {
    if (disabled) return;
    let active = true;
    // Prepare ahead of the click so the native share sheet retains activation.
    createResultImage(JSON.parse(input) as ResultCard).then(
      (image) => { if (active) setPrepared({ input, file: image }); },
      () => { if (active) setPrepared({ input }); },
    );
    return () => { active = false; };
  }, [input, attempt, disabled]);

  async function share() {
    if (!file) return;
    if (canShareImage(file)) {
      setSharing(true);
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (error) {
        if (shareCancelled(error)) return;
      } finally {
        setSharing(false);
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.download = file.name;
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="match-story-actions">
      {current && !file && !disabled ? (
        <>
          <span role="status">Could not prepare the result image.</span>
          <button className="text-link" onClick={() => setAttempt(attempt + 1)}>Retry</button>
        </>
      ) : (
        <button type="button" className="button secondary small" disabled={disabled || !file || sharing} onClick={share}>
          <Share2 size={16} /> {file && !canShareImage(file) ? "Download result image" : "Share result image"}
        </button>
      )}
    </div>
  );
}
