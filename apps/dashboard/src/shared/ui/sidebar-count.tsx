export interface ISidebarCountProps {
  /** `undefined` while the number is unknown; unknown and 0 both show nothing. */
  readonly value: number | undefined;
}

export function SidebarCount({ value }: ISidebarCountProps) {
  if (value === undefined || value === 0) {
    return null;
  }
  return (
    <span className="flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-bg-muted px-6 text-small-medium text-text-secondary">
      {value}
    </span>
  );
}
