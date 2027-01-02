import { useEffect, useId, type ReactNode } from "react";
import { IconX } from "./icons/x.tsx";

export interface IDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly description?: string;
  readonly showCloseButton?: boolean;
  readonly headerDivider?: boolean;
  /** In the middle of the screen, instead of 140 px from the top. */
  readonly centered?: boolean;
  /** `false`: Esc and a click beside the dialog do nothing; only the footer closes it. */
  readonly dismissible?: boolean;
  /** Nothing closes the dialog while its request runs, or a failure would go unseen. */
  readonly isBusy?: boolean;
  /** 500 px instead of 480 px. */
  readonly isWide?: boolean;
  readonly children?: ReactNode;
  readonly footer: ReactNode;
  readonly className?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  showCloseButton = false,
  headerDivider = false,
  centered = false,
  dismissible = true,
  isBusy = false,
  isWide = false,
  children,
  footer,
  className = "",
}: IDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open || !dismissible || isBusy) {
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
  }, [open, dismissible, isBusy, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center overflow-y-auto px-16 ${centered ? "py-16" : "pb-16"}`}
    >
      {centered ? null : <div aria-hidden="true" className="h-[140px] w-full shrink-0" />}
      {dismissible ? (
        <button
          type="button"
          aria-label="Close dialog"
          tabIndex={-1}
          disabled={isBusy}
          onClick={onClose}
          className="fixed inset-0 bg-bg-inverse/32 cursor-default"
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-bg-inverse/32" />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description !== undefined ? descriptionId : undefined}
        className={`relative z-10 flex w-full ${isWide ? "max-w-[500px]" : "max-w-[480px]"} flex-col overflow-hidden rounded-xl border border-border-default bg-bg-raised shadow-overlay ${centered ? "my-auto shrink-0" : ""} ${className}`.trim()}
      >
        {headerDivider ? (
          <>
            <div className="flex items-start justify-between gap-12 border-b border-border-default px-24 py-20">
              <div className="flex min-w-0 flex-1 flex-col gap-4 wrap-anywhere">
                <h2 id={titleId} className="text-heading-2 text-text-primary">
                  {title}
                </h2>
                {description !== undefined ? (
                  <p id={descriptionId} className="text-small text-text-secondary">
                    {description}
                  </p>
                ) : null}
              </div>
              {showCloseButton ? (
                <button
                  type="button"
                  aria-label="Close"
                  disabled={isBusy}
                  onClick={onClose}
                  className={`flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer hover:bg-bg-muted hover:text-text-primary ${centered ? "text-text-primary" : "text-text-secondary"}`}
                >
                  <IconX size={16} />
                </button>
              ) : null}
            </div>
            <div className="flex flex-col gap-16 px-24 py-20">{children}</div>
          </>
        ) : (
          <div className="flex flex-col gap-8 p-24">
            <h2 id={titleId} className="text-heading-2 text-text-primary">
              {title}
            </h2>
            {description !== undefined ? (
              <p id={descriptionId} className="text-body text-text-secondary">
                {description}
              </p>
            ) : null}
            {children}
          </div>
        )}
        <div
          className={`flex items-center justify-end gap-8 border-t border-border-default px-24 py-16 ${centered ? "" : "bg-bg-subtle"}`}
        >
          {footer}
        </div>
      </div>
    </div>
  );
}
