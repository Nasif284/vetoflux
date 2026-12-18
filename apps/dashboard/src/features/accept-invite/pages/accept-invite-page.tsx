import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { consumeFragmentToken } from "../../../shared/lib/fragment-token.ts";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconAlert } from "../../../shared/ui/icons/alert.tsx";
import {
  GoogleButton,
  InviteSignUpForm,
  SignInForm,
  useSession,
  useSignOut,
} from "../../auth/index.ts";
import { useWorkspacesService, workspacesQueryKeys } from "../../workspaces/index.ts";
import { InviteProblem } from "../components/invite-problem.tsx";
import { InviteSummary } from "../components/invite-summary.tsx";
import { useAcceptInvite } from "../hooks/use-accept-invite.ts";
import { usePreviewInvite } from "../hooks/use-preview-invite.ts";
import type { InvitePreviewSummary } from "../interfaces/accept-invite.interfaces.ts";
import { mapAcceptInviteError, mapPreviewInviteError } from "../messages/accept-invite.messages.ts";
import { inviteTokenSchema } from "../validators/invite-token.schema.ts";

export interface AcceptInvitePageProps {
  readonly appPath: string;
  readonly loginPath: string;
  readonly buildMembersPath: (slug: string) => string;
}

type ProblemState = "invalid" | "expired" | "wrong-email" | null;

export function AcceptInvitePage({
  appPath,
  loginPath,
  buildMembersPath,
}: AcceptInvitePageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const workspacesService = useWorkspacesService();
  const { state: sessionState, boot } = useSession();
  const signOutMutation = useSignOut();
  const previewMutation = usePreviewInvite();
  const acceptMutation = useAcceptInvite();

  const [token] = useState<string | null>(() => {
    const raw = consumeFragmentToken(location.hash);
    if (raw === null || !inviteTokenSchema.safeParse(raw).success) {
      return null;
    }
    return raw;
  });

  const [preview, setPreview] = useState<InvitePreviewSummary | null>(null);
  const [previewBanner, setPreviewBanner] = useState<DisplayError | null>(null);
  const [acceptBanner, setAcceptBanner] = useState<DisplayError | null>(null);
  const [problem, setProblem] = useState<ProblemState>(token === null ? "invalid" : null);
  const [alreadyHasAccountOverride, setAlreadyHasAccountOverride] = useState(false);

  const startedPreviewRef = useRef(false);

  function runPreview(inviteToken: string): void {
    setPreviewBanner(null);
    previewMutation.mutate(inviteToken, {
      onSuccess: (data) => {
        setPreview(data);
      },
      onError: (error) => {
        const mapped = mapPreviewInviteError(error);
        if (mapped.kind === "retryable") {
          setPreviewBanner(mapped.banner);
          return;
        }
        setProblem(mapped.kind);
      },
    });
  }

  useEffect(() => {
    if (sessionState.status === "unknown") {
      void boot();
    }
  }, [sessionState.status, boot]);

  useEffect(() => {
    if (token === null || startedPreviewRef.current) {
      return;
    }
    startedPreviewRef.current = true;
    runPreview(token);
    // Intentionally run once per mount (StrictMode guarded via startedPreviewRef).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function navigateToWorkspace(workspaceId: string): Promise<void> {
    try {
      const freshMe = await workspacesService.fetchMe();
      queryClient.setQueryData(workspacesQueryKeys.me, freshMe);
      const matched = freshMe.workspaces.find((ws) => ws.id === workspaceId);
      if (matched !== undefined) {
        void navigate(buildMembersPath(matched.slug), { replace: true });
        return;
      }
    } catch {
      // Fallback to /app if /me fetch fails transiently
    }
    void navigate(appPath, { replace: true });
  }

  async function navigateAfterInviteSignUp(): Promise<void> {
    try {
      const freshMe = await workspacesService.fetchMe();
      queryClient.setQueryData(workspacesQueryKeys.me, freshMe);
      const first = freshMe.workspaces[0];
      if (first !== undefined) {
        void navigate(buildMembersPath(first.slug), { replace: true });
        return;
      }
    } catch {
      // Fallback to /app
    }
    void navigate(appPath, { replace: true });
  }

  function handleAccept(): void {
    if (token === null) {
      return;
    }
    setAcceptBanner(null);
    acceptMutation.mutate(token, {
      onSuccess: (accepted) => {
        void navigateToWorkspace(accepted.workspaceId);
      },
      onError: (error) => {
        const mapped = mapAcceptInviteError(error);
        if (mapped.kind === "banner") {
          setAcceptBanner(mapped.banner);
          return;
        }
        setProblem(mapped.kind);
      },
    });
  }

  const goHome = () => {
    void navigate(appPath);
  };

  if (problem === "invalid" || problem === "expired") {
    return (
      <AuthLayout>
        <InviteProblem kind={problem} onGoHome={goHome} />
      </AuthLayout>
    );
  }

  if (previewBanner !== null) {
    return (
      <AuthLayout>
        <Banner
          tone={previewBanner.tone}
          title={previewBanner.title}
          message={previewBanner.message}
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (token !== null) {
                  runPreview(token);
                }
              }}
            >
              Try again
            </Button>
          }
        />
      </AuthLayout>
    );
  }

  if (
    sessionState.status === "unknown" ||
    sessionState.status === "booting" ||
    preview === null ||
    token === null
  ) {
    return (
      <AuthLayout>
        <div className="flex flex-col gap-12" aria-label="Loading invite">
          <div className="h-[20px] w-[160px] animate-pulse rounded-sm bg-bg-subtle" />
          <div className="h-[12px] w-[280px] animate-pulse rounded-sm bg-bg-subtle" />
          <div className="h-[12px] w-[220px] animate-pulse rounded-sm bg-bg-subtle" />
          <div className="h-[36px] w-full animate-pulse rounded-md bg-bg-subtle" />
          <div className="h-[36px] w-full animate-pulse rounded-md bg-bg-subtle" />
        </div>
      </AuthLayout>
    );
  }

  if (sessionState.status === "authenticated") {
    const sessionEmail = sessionState.session.user.email;
    const isMatchingEmail =
      sessionEmail.trim().toLowerCase() === preview.email.trim().toLowerCase();

    if (problem === "wrong-email" || !isMatchingEmail) {
      return (
        <AuthLayout>
          <div className="flex flex-col gap-20">
            <div className="flex h-[48px] w-[48px] items-center justify-center rounded-lg bg-status-held-bg text-status-held">
              <IconAlert size={22} />
            </div>
            <div className="flex flex-col gap-8">
              <h1 className="text-heading-1 text-text-primary">
                This invite is for a different email
              </h1>
              <p className="text-body text-text-secondary">
                This invite to {preview.workspaceName} is for {preview.email}, but you&apos;re
                signed in as {sessionEmail}. Sign out, then sign in with {preview.email}.
              </p>
            </div>
            <Button
              variant="primary"
              className="w-full"
              loading={signOutMutation.isPending}
              onClick={() => {
                setProblem(null);
                signOutMutation.mutate();
              }}
            >
              Sign out
            </Button>
          </div>
        </AuthLayout>
      );
    }

    return (
      <AuthLayout>
        <div className="flex flex-col gap-20">
          <InviteSummary preview={preview} mode="signed-in" />

          {acceptBanner !== null ? (
            <Banner
              tone={acceptBanner.tone}
              title={acceptBanner.title}
              message={acceptBanner.message}
              role="alert"
            />
          ) : null}

          <Button
            variant="primary"
            className="w-full"
            loading={acceptMutation.isPending}
            onClick={handleAccept}
          >
            Accept invite
          </Button>

          <div className="flex items-center justify-center gap-4 text-small text-text-secondary">
            <span>Not {preview.email}?</span>
            <Button
              variant="ghost"
              size="sm"
              disabled={signOutMutation.isPending || acceptMutation.isPending}
              onClick={() => {
                signOutMutation.mutate();
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  const showExistingAccount = preview.accountExists || alreadyHasAccountOverride;

  if (showExistingAccount) {
    return (
      <AuthLayout>
        <div className="flex flex-col gap-20">
          <InviteSummary preview={preview} mode="has-account" />

          {alreadyHasAccountOverride ? (
            <Banner
              tone="info"
              title="You already have an account"
              message={`Sign in to join ${preview.workspaceName}.`}
            />
          ) : null}

          {acceptBanner !== null ? (
            <Banner
              tone={acceptBanner.tone}
              title={acceptBanner.title}
              message={acceptBanner.message}
              role="alert"
            />
          ) : null}

          <GoogleButton returnTo={appPath} disabled={acceptMutation.isPending} />

          <div className="flex items-center gap-12">
            <div className="h-[1px] flex-1 bg-border-default" />
            <span className="text-small text-text-tertiary">or with email</span>
            <div className="h-[1px] flex-1 bg-border-default" />
          </div>

          <SignInForm
            lockedEmail={preview.email}
            submitLabel="Sign in and join"
            isSubmitting={acceptMutation.isPending}
            onSignedIn={handleAccept}
          />
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      footer={
        <>
          <span>Already have an account?</span>
          <Link className="text-small-medium text-text-primary hover:underline" to={loginPath}>
            Sign in
          </Link>
        </>
      }
    >
      <div className="flex flex-col gap-20">
        <InviteSummary preview={preview} mode="new-account" />

        <GoogleButton returnTo={appPath} />

        <div className="flex items-center gap-12">
          <div className="h-[1px] flex-1 bg-border-default" />
          <span className="text-small text-text-tertiary">or with email</span>
          <div className="h-[1px] flex-1 bg-border-default" />
        </div>

        <InviteSignUpForm
          token={token}
          email={preview.email}
          onSignedUp={() => {
            void navigateAfterInviteSignUp();
          }}
          onProblem={(kind) => {
            if (kind === "conflict") {
              setAlreadyHasAccountOverride(true);
              return;
            }
            setProblem(kind);
          }}
        />
      </div>
    </AuthLayout>
  );
}
