import type { ReactNode } from "react";

export interface IAppTopBarProps {
  readonly left?: ReactNode;
  readonly right?: ReactNode;
  readonly className?: string;
}

export function AppTopBar({ left, right, className = "" }: IAppTopBarProps) {
  return (
    <header
      className={`flex h-topbar w-full items-center justify-between gap-12 border-b border-border-default bg-bg-page px-24 ${className}`.trim()}
    >
      <div className="flex min-w-0 items-center gap-12">{left}</div>
      <div className="flex shrink-0 items-center gap-12">{right}</div>
    </header>
  );
}
