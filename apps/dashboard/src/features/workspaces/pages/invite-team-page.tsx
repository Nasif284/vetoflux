import { OnboardingLayout } from "../components/onboarding-layout.tsx";

export function InviteTeamPage() {
  return (
    <OnboardingLayout step={2}>
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">Invite your team</h1>
        <p className="text-body text-text-secondary">
          Invite teammates to collaborate in this workspace.
        </p>
      </div>
    </OnboardingLayout>
  );
}
