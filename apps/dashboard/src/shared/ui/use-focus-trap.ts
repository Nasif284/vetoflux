import { type RefObject, useEffect } from "react";

const FOCUSABLE = "a[href], button:enabled, input:enabled, select:enabled, textarea:enabled";

/** Moves the focus into the panel, keeps Tab inside it, and gives the focus back at the end. */
export function useFocusTrap(panelRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const panel = panelRef.current;
    if (panel === null) {
      return;
    }
    const opener = document.activeElement;
    panel.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") {
        return;
      }
      const stops = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const active = document.activeElement;
      const edge = event.shiftKey ? stops[0] : stops.at(-1);
      // The browser drops the focus from a button that gets disabled, so Tab may start outside.
      if (panel.contains(active) && active !== panel && active !== edge) {
        return;
      }
      event.preventDefault();
      const next = event.shiftKey ? stops.at(-1) : stops[0];
      (next ?? panel).focus();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    };
  }, [panelRef]);
}
