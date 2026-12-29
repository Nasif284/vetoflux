import type { MouseEventHandler, ReactNode } from "react";
import { Spinner } from "./spinner.tsx";

export interface IButtonProps {
  readonly variant?: "primary" | "secondary" | "ghost" | "danger";
  readonly size?: "md" | "sm";
  readonly type?: "button" | "submit" | "reset";
  /** The id of the form a submit button belongs to, when it is outside that form. */
  readonly form?: string;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly icon?: ReactNode;
  readonly onClick?: MouseEventHandler<HTMLButtonElement>;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<IButtonProps["variant"]>, string> = {
  primary: "bg-action-primary text-action-on-primary hover:bg-action-primary-hover",
  secondary: "bg-bg-raised text-text-primary border border-border-strong hover:bg-bg-muted",
  ghost: "bg-transparent text-text-primary hover:bg-bg-muted",
  danger: "bg-status-blocked text-text-inverse hover:opacity-90",
};

const SIZE_CLASSES: Record<NonNullable<IButtonProps["size"]>, string> = {
  md: "h-control px-12 py-8 text-body-medium",
  sm: "h-control-sm px-8 py-4 text-small-medium",
};

export function Button({
  variant = "primary",
  size = "md",
  type = "button",
  form,
  disabled = false,
  loading = false,
  icon,
  onClick,
  ariaLabel,
  className = "",
  children,
}: IButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      form={form}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-6 rounded-md whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      {loading ? <Spinner size="sm" /> : icon}
      <span>{children}</span>
    </button>
  );
}
