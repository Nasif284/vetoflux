import type { ReactNode } from "react";

export interface IEmptyStateProps {
  readonly icon: ReactNode;
  readonly title: string;
  readonly message: string;
  readonly action?: ReactNode;
}

export function EmptyState({ icon, title, message, action }: IEmptyStateProps) {
  return (
    <div className="flex w-full flex-col items-center">
      <div className="flex w-full max-w-[560px] flex-col items-center gap-12 rounded-lg border border-dashed border-border-strong px-40 py-48">
        <span className="flex h-[40px] w-[40px] items-center justify-center rounded-lg bg-bg-muted text-text-primary">
          {icon}
        </span>
        <h2 className="text-heading-3 text-text-primary">{title}</h2>
        <p className="w-full max-w-[440px] text-center text-body text-text-secondary">{message}</p>
        {action}
      </div>
    </div>
  );
}
