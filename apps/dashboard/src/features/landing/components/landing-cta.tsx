import { Link } from "react-router";
import { Logo } from "../../../shared/ui/logo.tsx";
import { LANDING_CTA } from "../constants/landing.content.ts";

export interface ILandingCtaProps {
  readonly signUpPath: string;
}

export function LandingCta({ signUpPath }: ILandingCtaProps) {
  return (
    <section className="flex w-full flex-col items-center gap-20 border-t border-border-default bg-bg-subtle px-24 py-64 text-center lg:px-64">
      <Logo variant="symbol" size="md" />
      <h2 className="max-w-[720px] text-section-title text-text-primary">{LANDING_CTA.title}</h2>
      <p className="max-w-[680px] text-subhead text-text-secondary">{LANDING_CTA.lead}</p>
      <div className="flex items-center gap-12">
        <Link
          to={signUpPath}
          className="inline-flex h-control items-center justify-center rounded-md bg-action-primary px-12 py-8 text-body-medium text-action-on-primary transition-colors hover:bg-action-primary-hover"
        >
          {LANDING_CTA.buttonLabel}
        </Link>
      </div>
    </section>
  );
}
