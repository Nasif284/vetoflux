import { AlertCircle, CheckCircle2, Clock, Info } from "lucide-react";
import type { ReactNode } from "react";

export interface BannerProps {
  readonly tone?: "info" | "blocked" | "held" | "approved" | "neutral";
  readonly title: string;
  readonly message?: string;
  readonly action?: ReactNode;
  readonly role?: "alert" | "status";
  readonly className?: string;
}

const TONE_BG: Record<NonNullable<BannerProps["tone"]>, string> = {
  info: "bg-status-info-bg",
  blocked: "bg-status-blocked-bg",
  held: "bg-status-held-bg",
  approved: "bg-status-approved-bg",
  neutral: "bg-bg-muted",
};

const TONE_ICON_COLOR: Record<NonNullable<BannerProps["tone"]>, string> = {
  info: "text-status-info",
  blocked: "text-status-blocked",
  held: "text-status-held",
  approved: "text-status-approved",
  neutral: "text-text-secondary",
};

function BannerIcon({ tone }: { readonly tone: NonNullable<BannerProps["tone"]> }) {
  switch (tone) {
    case "blocked":
      return <AlertCircle size={18} strokeWidth={1.5} aria-hidden="true" />;
    case "held":
      return <Clock size={18} strokeWidth={1.5} aria-hidden="true" />;
    case "approved":
      return <CheckCircle2 size={18} strokeWidth={1.5} aria-hidden="true" />;
    case "info":
    case "neutral":
      return <Info size={18} strokeWidth={1.5} aria-hidden="true" />;
  }
}

export function Banner({
  tone = "info",
  title,
  message,
  action,
  role = tone === "blocked" || tone === "held" ? "alert" : "status",
  className = "",
}: BannerProps) {
  return (
    <div
      role={role}
      className={`flex w-full items-start gap-3 rounded-lg px-4 py-3 ${TONE_BG[tone]} ${className}`.trim()}
    >
      <span className={`mt-0.5 shrink-0 ${TONE_ICON_COLOR[tone]}`}>
        <BannerIcon tone={tone} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm leading-5 font-medium text-text-primary">{title}</p>
        {message !== undefined ? (
          <p className="text-xs leading-4 text-text-secondary">{message}</p>
        ) : null}
      </div>
      {action !== undefined ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
