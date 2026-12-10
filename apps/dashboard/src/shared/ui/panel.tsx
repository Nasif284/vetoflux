import type { ReactNode } from "react";

export interface PanelProps {
  readonly className?: string;
  readonly children: ReactNode;
}

export function Panel({ className = "", children }: PanelProps) {
  return (
    <div
      className={`rounded-xl border border-border-default bg-bg-raised p-24 shadow-small ${className}`.trim()}
    >
      {children}
    </div>
  );
}
