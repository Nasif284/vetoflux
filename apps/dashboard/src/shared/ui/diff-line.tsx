import type { ReactNode } from "react";

export type DiffLineKind = "same" | "removed" | "added";

export interface IDiffLineProps {
  readonly kind: DiffLineKind;
  readonly children: ReactNode;
}

const LINE_CLASSES: Record<DiffLineKind, string> = {
  same: "text-text-secondary",
  removed: "bg-status-blocked-bg text-text-primary",
  added: "bg-status-approved-bg text-text-primary",
};

const MARK_CLASSES: Record<DiffLineKind, string> = {
  same: "",
  removed: "text-status-blocked",
  added: "text-status-approved",
};

const MARKS: Record<DiffLineKind, string> = { same: " ", removed: "−", added: "+" };

export function DiffLine({ kind, children }: IDiffLineProps) {
  return (
    <div
      data-diff={kind}
      className={`flex w-full gap-12 px-12 py-4 font-mono text-mono-small ${LINE_CLASSES[kind]}`}
    >
      <span className={`w-[8px] shrink-0 whitespace-pre ${MARK_CLASSES[kind]}`}>{MARKS[kind]}</span>
      <pre className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">{children}</pre>
    </div>
  );
}
