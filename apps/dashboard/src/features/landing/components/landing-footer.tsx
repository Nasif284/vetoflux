import { Logo } from "../../../shared/ui/logo.tsx";
import { LANDING_FOOTER } from "../constants/landing.content.ts";

export function LandingFooter() {
  return (
    <footer className="flex w-full items-start border-t border-border-default px-24 py-48 lg:px-64">
      <div className="flex w-full max-w-[320px] flex-col items-start gap-12">
        <Logo variant="horizontal" size="md" />
        <p className="max-w-[280px] text-small text-text-secondary">{LANDING_FOOTER.tagline}</p>
        <p className="text-small text-text-tertiary">{LANDING_FOOTER.copyright}</p>
      </div>
    </footer>
  );
}
