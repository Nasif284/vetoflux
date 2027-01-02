import { type ReactNode, useEffect, useId, useRef } from "react";
import { IconX } from "./icons/x.tsx";
import { useFocusTrap } from "./use-focus-trap.ts";

export interface IDrawerProps {
  readonly onClose: () => void;
  readonly title: string;
  readonly description: string;
  /** Nothing closes the drawer while its request runs, or a failure would go unseen. */
  readonly isBusy?: boolean;
  /** 500 px instead of 480 px. */
  readonly isWide?: boolean;
  readonly children: ReactNode;
  readonly footer: ReactNode;
}

export function Drawer({
  onClose,
  title,
  description,
  isBusy = false,
  isWide = false,
  children,
  footer,
}: IDrawerProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef);

  useEffect(() => {
    if (isBusy) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isBusy, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close drawer"
        tabIndex={-1}
        disabled={isBusy}
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-bg-inverse/32"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className={`relative z-10 flex h-full w-full ${isWide ? "max-w-[500px]" : "max-w-[480px]"} flex-col border border-border-default bg-bg-page shadow-overlay focus:outline-none`}
      >
        <div className="flex shrink-0 items-start gap-12 border-b border-border-default px-24 py-20">
          <div className="flex min-w-0 flex-1 flex-col gap-4 wrap-anywhere">
            <h2 id={titleId} className="text-heading-2 text-text-primary">
              {title}
            </h2>
            <p id={descriptionId} className="text-small text-text-secondary">
              {description}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={isBusy}
            onClick={onClose}
            className="flex h-[28px] w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-md text-text-primary transition-colors hover:bg-bg-muted"
          >
            <IconX size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-24 py-20">{children}</div>
        <div className="flex shrink-0 items-center gap-8 border-t border-border-default px-24 py-16">
          {footer}
        </div>
      </div>
    </div>
  );
}
