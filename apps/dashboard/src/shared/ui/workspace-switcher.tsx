import { IconChevronsUpDown } from "./icons/chevrons-up-down.tsx";

export interface IWorkspaceSwitcherProps {
  readonly name: string;
  readonly subtitle: string;
  readonly expanded?: boolean;
  readonly onClick?: () => void;
  readonly className?: string;
}

export function WorkspaceSwitcher({
  name,
  subtitle,
  expanded,
  onClick,
  className = "",
}: IWorkspaceSwitcherProps) {
  const initial = name.trim().charAt(0).toUpperCase() || "W";

  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={expanded}
      onClick={onClick}
      className={`flex w-full items-center gap-8 rounded-md border border-border-default bg-bg-raised px-8 py-6 text-left transition-colors cursor-pointer hover:bg-bg-muted ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-sm bg-action-primary text-small-medium text-action-on-primary"
      >
        {initial}
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <span className="w-full truncate text-body-medium text-text-primary">{name}</span>
        <span className="w-full truncate text-small text-text-secondary">{subtitle}</span>
      </span>
      <IconChevronsUpDown size={16} className="shrink-0 text-text-secondary" />
    </button>
  );
}
