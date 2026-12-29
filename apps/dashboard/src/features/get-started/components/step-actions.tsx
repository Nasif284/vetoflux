import type { ReactNode } from "react";

export interface StepActionsProps {
  /** Why the button can't be used yet. */
  readonly reason?: string;
  readonly children: ReactNode;
}

export function StepActions({ reason, children }: StepActionsProps) {
  return (
    <div className="flex w-full items-center justify-end gap-12 border-t border-border-default py-16">
      {reason !== undefined ? <p className="text-small text-text-secondary">{reason}</p> : null}
      {children}
    </div>
  );
}
