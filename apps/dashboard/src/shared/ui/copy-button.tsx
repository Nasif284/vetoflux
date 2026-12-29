import { useEffect, useState } from "react";
import { IconCheck } from "./icons/check.tsx";
import { IconCopy } from "./icons/copy.tsx";

export interface ICopyButtonProps {
  readonly value: string;
  readonly label?: string;
  readonly size?: "sm" | "md";
  readonly variant?: "ghost" | "secondary";
  readonly className?: string;
  readonly onCopyResult?: (copied: boolean) => void;
}

export function CopyButton({
  value,
  label = "Copy",
  size = "sm",
  variant = "ghost",
  className = "",
  onCopyResult,
}: ICopyButtonProps) {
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
      onCopyResult?.(true);
    } catch {
      setCopied(false);
      onCopyResult?.(false);
    }
  }

  const sizeClass = size === "sm" ? "w-control-sm h-control-sm" : "w-control h-control";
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
        <span className="text-status-approved">
          <IconCheck size={16} />
        </span>
      ) : (
        <IconCopy size={16} />
      )}
    </button>
  );
}
