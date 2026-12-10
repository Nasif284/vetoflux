import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

export interface CopyButtonProps {
  readonly value: string;
  readonly label?: string;
  readonly size?: "sm" | "md";
  readonly variant?: "ghost" | "secondary";
  readonly className?: string;
}

export function CopyButton({
  value,
  label = "Copy",
  size = "sm",
  variant = "ghost",
  className = "",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 2000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const sizeClass = size === "sm" ? "size-7" : "size-9";
  const variantClass =
    variant === "secondary"
      ? "bg-bg-raised border border-border-strong hover:bg-bg-muted"
      : "hover:bg-bg-muted";

  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      onClick={() => {
        void handleCopy();
      }}
      className={`inline-flex items-center justify-center rounded-md text-text-secondary hover:text-text-primary transition-colors cursor-pointer ${sizeClass} ${variantClass} ${className}`.trim()}
    >
      {copied ? (
        <Check size={16} strokeWidth={1.5} className="text-status-approved" aria-hidden="true" />
      ) : (
        <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
      )}
    </button>
  );
}
