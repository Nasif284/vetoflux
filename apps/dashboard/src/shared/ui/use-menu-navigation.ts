import { useEffect, type RefObject } from "react";

export function useMenuNavigation(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  onReturnFocus: () => void,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }

    const container = containerRef.current;
    const firstItem = container?.querySelector<HTMLElement>('[role="menuitem"]');
    firstItem?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        onReturnFocus();
        return;
      }

      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }

      const items = Array.from(
        container?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
      );
      if (items.length === 0) {
        return;
      }

      event.preventDefault();
      const activeElement = document.activeElement;
      const currentIndex =
        activeElement instanceof HTMLElement ? items.indexOf(activeElement) : -1;

      const delta = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        currentIndex === -1
          ? delta === 1
            ? 0
            : items.length - 1
          : (currentIndex + delta + items.length) % items.length;
      items[nextIndex]?.focus();
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (
        container !== null &&
        event.target instanceof Node &&
        !container.contains(event.target)
      ) {
        onClose();
      }
    };

    container?.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      container?.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [open, containerRef, onClose, onReturnFocus]);
}
