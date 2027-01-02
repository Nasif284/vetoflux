import type { ReactNode } from "react";
import { IconBan } from "./icons/ban.tsx";
import { IconCheckCircle } from "./icons/check-circle.tsx";
import { IconClock } from "./icons/clock.tsx";
import { IconInfo } from "./icons/info.tsx";

export type BannerTone = "info" | "blocked" | "held" | "approved" | "neutral";

export interface IBannerProps {
  readonly tone?: BannerTone;
  readonly title: string;
  readonly message?: string;
  readonly action?: ReactNode;
  readonly role?: "alert" | "status";
  readonly className?: string;
}

const TONE_BG: Record<NonNullable<IBannerProps["tone"]>, string> = {
  info: "bg-status-info-bg",
  blocked: "bg-status-blocked-bg",
  held: "bg-status-held-bg",
  approved: "bg-status-approved-bg",
  neutral: "bg-bg-muted",
};

const TONE_ICON_COLOR: Record<NonNullable<IBannerProps["tone"]>, string> = {
  info: "text-status-info",
  blocked: "text-status-blocked",
  held: "text-status-held",
  approved: "text-status-approved",
  neutral: "text-text-secondary",
};

function BannerIcon({ tone }: { readonly tone: NonNullable<IBannerProps["tone"]> }) {
  switch (tone) {
    case "blocked":
      return <IconBan size={18} />;
    case "held":
      return <IconClock size={18} />;
    case "approved":
      return <IconCheckCircle size={18} />;
    case "info":
    case "neutral":
      return <IconInfo size={18} />;
  }
}

export function Banner({
  tone = "info",
  title,
  message,
  action,
  role = tone === "blocked" || tone === "held" ? "alert" : "status",
  className = "",
}: IBannerProps) {
  return (
    <div
      role={role}
      className={`flex w-full items-start gap-12 rounded-lg px-16 py-12 ${TONE_BG[tone]} ${className}`.trim()}
    >
      <span className={`mt-2 shrink-0 ${TONE_ICON_COLOR[tone]}`}>
        <BannerIcon tone={tone} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-body-medium text-text-primary">{title}</p>
        {message !== undefined ? <p className="text-small whitespace-pre-line text-text-secondary">{message}</p> : null}
      </div>
      {action !== undefined ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
