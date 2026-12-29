import type { ReactNode } from "react";

export interface IAppSidebarProps {
  readonly header?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

export interface ISidebarSectionProps {
  readonly label: string;
}

export interface ISidebarItemProps {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly active?: boolean;
  readonly count?: ReactNode;
  readonly onClick?: () => void;
}

export function SidebarSection({ label }: ISidebarSectionProps) {
  return (
    <div className="flex w-full items-center px-8 pt-16 pb-4">
      <span className="font-mono text-label uppercase text-text-tertiary">{label}</span>
    </div>
  );
}

export function SidebarItem({ label, icon, active = false, count, onClick }: ISidebarItemProps) {
  const stateClasses = active
    ? "border border-border-default bg-bg-raised shadow-small text-body-medium text-text-primary"
    : "text-body text-text-secondary hover:bg-bg-muted hover:text-text-primary";

  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={`flex h-[32px] w-full items-center gap-8 rounded-md px-8 py-6 text-left transition-colors cursor-pointer ${stateClasses}`}
    >
      {icon !== undefined ? <span className="shrink-0">{icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count}
    </button>
  );
}

export function AppSidebar({ header, children, className = "" }: IAppSidebarProps) {
  return (
    <aside
      className={`flex w-sidebar shrink-0 flex-col gap-2 border-r border-border-default bg-bg-subtle p-12 ${className}`.trim()}
    >
      {header}
      {children}
    </aside>
  );
}
