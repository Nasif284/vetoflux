export interface AvatarProps {
  readonly initials: string;
  readonly size?: "sm" | "md";
  readonly className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps["size"]>, string> = {
  sm: "h-[24px] w-[24px] text-small-medium",
  md: "h-[32px] w-[32px] text-body-medium",
};

export function Avatar({ initials, size = "sm", className = "" }: AvatarProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border border-border-default bg-bg-muted text-text-primary ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      {initials}
    </span>
  );
}
