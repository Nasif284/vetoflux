import type { ReactNode } from "react";

export interface IDetailRowProps {
  readonly label: string;
  readonly children: ReactNode;
}

export function DetailRow({ label, children }: IDetailRowProps) {
  return (
    <div className="flex w-full items-start gap-12">
      <span className="min-w-0 flex-1 truncate text-small text-text-secondary">{label}</span>
      <span className="shrink-0 text-right text-small-medium text-text-primary">{children}</span>
    </div>
  );
}
