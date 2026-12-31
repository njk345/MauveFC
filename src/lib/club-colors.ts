/** Reads colors such as "--plum" for the open club, for drawing on a canvas. */
export function clubPalette() {
  const probe = document.createElement("span");
  probe.hidden = true;
  document.body.append(probe);
  const read = (token: string) => {
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  };
  const palette = {
    ink: read("--plum"),
    label: read("--tint-55"),
    detail: read("--tint-49"),
    pitch: read("--pitch"),
    pitchLine: read("--tint-74"),
    pitchLabel: read("--tint-89"),
    substitute: read("--tint-46"),
    shirt: read("--shirt"),
    resultEnd: read("--tint-39"),
    resultLine: read("--tint-63"),
    resultLabel: read("--tint-85"),
  };
  probe.remove();
  return palette;
}
