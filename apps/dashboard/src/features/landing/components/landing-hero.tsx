import { useState } from "react";
import { Link } from "react-router";
import { IconCheck } from "../../../shared/ui/icons/check.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { IconCopy } from "../../../shared/ui/icons/copy.tsx";
import { LANDING_HERO } from "../constants/landing.content.ts";

export interface ILandingHeroProps {
  readonly signUpPath: string;
}

export function LandingHero({ signUpPath }: ILandingHeroProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopyCommand(): Promise<void> {
    if (typeof navigator === "undefined") {
      return;
    }
    try {
      await navigator.clipboard.writeText(LANDING_HERO.installCommand);
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      // Clipboard access denied; nothing to show.
    }
  }

  return (
    <section className="flex w-full flex-col items-center gap-24 px-24 pb-64 pt-64 lg:px-64 lg:pt-112">
      <div className="inline-flex max-w-full items-center gap-8 rounded-full border border-border-strong py-4 pl-4 pr-12">
        <span className="inline-flex items-center rounded-sm bg-bg-muted px-8 py-2 text-small-medium text-text-primary">
          {LANDING_HERO.badge}
        </span>
        <span className="truncate text-small-medium text-text-primary">
          {LANDING_HERO.announcement}
        </span>
        <span className="shrink-0 text-text-secondary">
          <IconChevronRight size={14} />
        </span>
      </div>

      <h1 className="w-full max-w-[900px] text-center text-hero text-text-primary">
        <span className="block">{LANDING_HERO.titleLine1}</span>
        <span className="block">{LANDING_HERO.titleLine2}</span>
      </h1>

      <p className="w-full max-w-[680px] text-center text-subhead text-text-secondary">
        {LANDING_HERO.lead}
      </p>

      <div className="flex items-center gap-12">
        <Link
          to={signUpPath}
          className="inline-flex h-control items-center justify-center gap-6 rounded-md bg-action-primary px-12 py-8 text-body-medium text-action-on-primary transition-colors hover:bg-action-primary-hover"
        >
          <IconChevronRight size={16} />
          <span>{LANDING_HERO.startFreeLabel}</span>
        </Link>
      </div>

      <div className="flex max-w-full items-center gap-8 rounded-md border border-border-default bg-bg-subtle px-12 py-6">
        <span className="font-mono text-mono-small text-text-tertiary">$</span>
        <code className="overflow-x-auto whitespace-nowrap font-mono text-mono-small text-text-primary">
          {LANDING_HERO.installCommand}
        </code>
        <button
          type="button"
          onClick={() => {
            void handleCopyCommand();
          }}
          aria-label={LANDING_HERO.installAriaLabel}
          className="inline-flex shrink-0 cursor-pointer items-center justify-center text-text-secondary transition-colors hover:text-text-primary"
        >
          {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
        </button>
      </div>

      <p className="text-center text-small text-text-tertiary">{LANDING_HERO.footnote}</p>
    </section>
  );
}
