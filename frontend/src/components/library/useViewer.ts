import { type RefObject, useEffect, useRef } from "react";

/** Keyboard behaviour shared by the full-screen viewers: takes focus, closes on Escape, then gives
 *  focus back to the tile that opened it. */
export function useViewer(onClose: () => void): RefObject<HTMLButtonElement | null> {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return closeButton;
}
