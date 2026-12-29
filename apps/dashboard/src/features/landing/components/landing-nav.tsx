import { Link } from "react-router";
import { Logo } from "../../../shared/ui/logo.tsx";
import { LANDING_NAV } from "../constants/landing.content.ts";

export interface ILandingNavProps {
  readonly loginPath: string;
  readonly signUpPath: string;
}

export function LandingNav({ loginPath, signUpPath }: ILandingNavProps) {
  return (
    <header className="flex w-full items-center gap-16 border-b border-border-default px-24 py-20 lg:gap-32 lg:px-64">
      <Link to="/" className="shrink-0" aria-label="Vetoflux home">
        <Logo variant="horizontal" size="md" />
      </Link>
      <div className="flex-1" />
      <Link
        to={loginPath}
        className="inline-flex h-control shrink-0 items-center justify-center rounded-md px-12 py-8 text-body-medium text-text-primary transition-colors hover:bg-bg-muted"
      >
        {LANDING_NAV.signInLabel}
      </Link>
      <Link
        to={signUpPath}
        className="inline-flex h-control shrink-0 items-center justify-center rounded-md bg-action-primary px-12 py-8 text-body-medium text-action-on-primary transition-colors hover:bg-action-primary-hover"
      >
        {LANDING_NAV.getStartedLabel}
      </Link>
    </header>
  );
}
