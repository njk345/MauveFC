import { mauveSlug } from "./club-path";
import { clubColors, type Club } from "./types";

const key = "mauve-fc-color";

/** The color Mauve FC had when this browser last looked it up. */
export function savedMauveColor(): Club["color"] {
  try {
    const saved = localStorage.getItem(key);
    return clubColors.find((color) => color === saved) ?? "mauve";
  } catch {
    return "mauve";
  }
}
export function saveMauveColor(color: Club["color"]) {
  try {
    localStorage.setItem(key, color);
  } catch {
    /* Storage is off, so the color is looked up on each visit. */
  }
}
/** Runs before the page is drawn, so the built page doesn't flash mauve. */
export const mauveColorScript = `try{var c=localStorage.getItem("${key}");if(/^\\/${mauveSlug}(\\/|$)/.test(location.pathname)&&${JSON.stringify(clubColors)}.includes(c))document.documentElement.dataset.club=c}catch(e){}`;
