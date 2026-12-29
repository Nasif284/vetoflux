export type BadgeTone = "neutral" | "blocked" | "held" | "approved" | "info";

export interface IBadgeProps {
  readonly tone?: BadgeTone;
  readonly label: string;
  readonly showDot?: boolean;
  readonly className?: string;
}

const TONE_BG: Record<BadgeTone, string> = {
  neutral: "bg-bg-muted",
  blocked: "bg-status-blocked-bg",
  held: "bg-status-held-bg",
  approved: "bg-status-approved-bg",
  info: "bg-status-info-bg",
};

const TONE_DOT: Record<BadgeTone, string> = {
  neutral: "bg-text-secondary",
  blocked: "bg-status-blocked",
  held: "bg-status-held",
  approved: "bg-status-approved",
  info: "bg-status-info",
};

const TONE_TEXT: Record<BadgeTone, string> = {
  neutral: "text-text-secondary",
  blocked: "text-status-blocked",
  held: "text-status-held",
  approved: "text-status-approved",
  info: "text-status-info",
};

export function Badge({
  tone = "neutral",
  label,
  showDot = true,
  className = "",
}: IBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-6 rounded-sm px-8 py-2 ${TONE_BG[tone]} ${className}`.trim()}
    >
      {showDot ? (
        <span
          className={`h-[6px] w-[6px] shrink-0 rounded-full ${TONE_DOT[tone]}`}
          aria-hidden="true"
        />
      ) : null}
      <span className={`text-small-medium whitespace-nowrap ${TONE_TEXT[tone]}`}>{label}</span>
    </span>
  );
}
