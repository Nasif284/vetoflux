import type { ReactNode } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { useSession, useSignOut } from "../../auth/index.ts";
import { mapSignOutError } from "../messages/workspaces.messages.ts";

export interface IOnboardingLayoutProps {
  readonly step?: 1 | 2;
  readonly children: ReactNode;
}

export function OnboardingLayout({ step, children }: IOnboardingLayoutProps) {
  const { state } = useSession();
  const signOutMutation = useSignOut();
  const email = state.status === "authenticated" ? state.session.user.email : "";
  const signOutError = signOutMutation.isError ? mapSignOutError(signOutMutation.error) : null;

  return (
    <div className="flex min-h-screen flex-col items-center bg-bg-subtle">
      <header className="flex w-full items-center gap-16 border-b border-border-default bg-bg-page px-32 py-16">
        <Logo variant="horizontal" size="md" />
        <div className="flex-1" />
        {step !== undefined ? (
          <>
            <span className="text-small text-text-secondary">Step {step} of 2</span>
            <div className="flex items-center gap-4" aria-hidden="true">
              <span className="h-[4px] w-[28px] rounded-full bg-text-primary" />
              <span
                className={`h-[4px] w-[28px] rounded-full ${
                  step === 2 ? "bg-text-primary" : "bg-border-default"
                }`}
              />
            </div>
          </>
        ) : null}
        {email ? <span className="text-small text-text-secondary">{email}</span> : null}
        <Button
          variant="ghost"
          size="sm"
          disabled={signOutMutation.isPending}
          onClick={() => {
            signOutMutation.mutate();
          }}
        >
          Sign out
        </Button>
      </header>
      <main className="flex w-full flex-1 flex-col items-center gap-16 px-16 py-64">
        {signOutError !== null ? (
          <div className="w-full max-w-[600px]">
            <Banner
              tone={signOutError.tone}
              title={signOutError.title}
              message={signOutError.message}
              role="alert"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    signOutMutation.mutate();
                  }}
                >
                  Retry
                </Button>
              }
            />
          </div>
        ) : null}
        <div className="flex w-full max-w-[600px] flex-col gap-24 rounded-xl border border-border-default bg-bg-page px-40 py-32">
          {children}
        </div>
      </main>
    </div>
  );
}
