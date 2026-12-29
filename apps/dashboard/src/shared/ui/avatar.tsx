export interface IAvatarProps {
  readonly initials: string;
  readonly size?: "sm" | "md";
  readonly className?: string;
}

const SIZE_CLASSES: Record<NonNullable<IAvatarProps["size"]>, string> = {
  sm: "h-[24px] w-[24px] text-small-medium",
  md: "h-[32px] w-[32px] text-small-medium",
};

export function Avatar({ initials, size = "sm", className = "" }: IAvatarProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-bg-muted text-text-secondary ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      {initials}
    </span>
  );
}
