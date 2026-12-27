const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** `"2026-11-01T09:30:00Z"` → `"1 Nov 2026"`, in the time zone of the browser. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DATE_FORMATTER.format(date);
}

const TIME_FORMATTER = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** `"13:40"`, in the time zone of the browser. */
export function formatTime(date: Date): string {
  return TIME_FORMATTER.format(date);
}

/** `"Today 13:40"`, `"Yesterday 09:15"`, and only the date for an older day. */
export function formatRecentDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) {
    return `Today ${formatTime(date)}`;
  }
  if (date.toDateString() === yesterday.toDateString()) {
    return `Yesterday ${formatTime(date)}`;
  }
  return formatDate(iso);
}
