const EVENT = "km:palette";

export const openPalette = () => window.dispatchEvent(new Event(EVENT));

export function onPaletteOpen(run: () => void): () => void {
  window.addEventListener(EVENT, run);
  return () => window.removeEventListener(EVENT, run);
}
