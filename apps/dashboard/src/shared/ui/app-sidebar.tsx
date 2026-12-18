import type { ReactNode } from "react";

export interface AppSidebarProps {
  readonly header?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

export interface SidebarSectionProps {
  readonly label: string;
}

export interface SidebarItemProps {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly active?: boolean;
  readonly count?: number;
  readonly onClick?: () => void;
}

export function SidebarSection({ label }: SidebarSectionProps) {
  return (
    <div className="flex w-full items-center px-8 pt-16 pb-4">
      <span className="font-mono text-label uppercase text-text-tertiary">{label}</span>
    </div>
  );
}

export function SidebarItem({
  label,
  icon,
  active = false,
  count,
  onClick,
}: SidebarItemProps) {
  const stateClasses = active
    ? "border border-border-default bg-bg-raised shadow-small text-body-medium text-text-primary"
    : "text-body text-text-secondary hover:bg-bg-muted hover:text-text-primary";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-[32px] w-full items-center gap-8 rounded-md px-8 py-6 text-left transition-colors cursor-pointer ${stateClasses}`}
    >
      {icon !== undefined ? <span className="shrink-0">{icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined ? (
        <span className="flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-bg-muted px-6 text-small-medium text-text-secondary">
          {count}
        </span>
      ) : null}
    </button>
  );
}

export function AppSidebar({ header, children, className = "" }: AppSidebarProps) {
  return (
    <aside
      className={`flex w-sidebar shrink-0 flex-col gap-2 border-r border-border-default bg-bg-subtle p-12 ${className}`.trim()}
    >
      {header}
      {children}
    </aside>
  );
}
