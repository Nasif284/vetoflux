import type { ReactNode } from "react";

export type AuthIconTone = "neutral" | "approved" | "held";

const TILE_CLASSES: Record<AuthIconTone, string> = {
  neutral: "bg-bg-muted text-text-primary",
  approved: "bg-status-approved-bg text-status-approved",
  held: "bg-status-held-bg text-status-held",
};

export interface IAuthIconHeadingProps {
  readonly icon: ReactNode;
  readonly tone?: AuthIconTone;
  readonly title: string;
  readonly subtitle: string;
}

export function AuthIconHeading({
  icon,
  tone = "neutral",
  title,
  subtitle,
}: IAuthIconHeadingProps) {
  return (
    <>
      <div
        className={`flex h-[48px] w-[48px] items-center justify-center rounded-lg ${TILE_CLASSES[tone]}`}
      >
        {icon}
      </div>
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">{title}</h1>
        <p className="text-body text-text-secondary">{subtitle}</p>
      </div>
    </>
  );
}
