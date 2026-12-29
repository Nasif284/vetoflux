import { LandingApprovalsBand } from "../components/landing-approvals-band.tsx";
import { LandingCta } from "../components/landing-cta.tsx";
import { LandingDevelopers } from "../components/landing-developers.tsx";
import { LandingFeatures } from "../components/landing-features.tsx";
import { LandingFooter } from "../components/landing-footer.tsx";
import { LandingHero } from "../components/landing-hero.tsx";
import { LandingHowItWorks } from "../components/landing-how-it-works.tsx";
import { LandingNav } from "../components/landing-nav.tsx";
import { LandingProductShot } from "../components/landing-product-shot.tsx";
import { LandingWorksWith } from "../components/landing-works-with.tsx";

export interface ILandingPageProps {
  readonly loginPath: string;
  readonly signUpPath: string;
}

export function LandingPage({ loginPath, signUpPath }: ILandingPageProps) {
  return (
    <div className="flex min-h-screen w-full flex-col items-center bg-bg-page text-text-primary">
      <LandingNav loginPath={loginPath} signUpPath={signUpPath} />
      <main className="flex w-full flex-col items-center">
        <LandingHero signUpPath={signUpPath} />
        <LandingProductShot />
        <LandingWorksWith />
        <LandingHowItWorks />
        <LandingFeatures />
        <LandingApprovalsBand />
        <LandingDevelopers />
        <LandingCta signUpPath={signUpPath} />
      </main>
      <LandingFooter />
    </div>
  );
}
