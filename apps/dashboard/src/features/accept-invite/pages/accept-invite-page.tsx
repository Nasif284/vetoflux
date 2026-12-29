import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { consumeFragmentToken } from "../../../shared/lib/fragment-token.ts";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { useSession, useSignOut } from "../../auth/index.ts";
import { mapSignOutError } from "../../workspaces/index.ts";
import { AcceptInviteHasAccount } from "../components/accept-invite-has-account.tsx";
import { AcceptInviteNewAccount } from "../components/accept-invite-new-account.tsx";
import { AcceptInviteSignedIn } from "../components/accept-invite-signed-in.tsx";
import { AcceptInviteWrongEmail } from "../components/accept-invite-wrong-email.tsx";
import { InviteLinkProblem } from "../components/invite-link-problem.tsx";
import { useAcceptInvite } from "../hooks/use-accept-invite.ts";
import { usePreviewInvite } from "../hooks/use-preview-invite.ts";
import { useRefreshMe } from "../hooks/use-refresh-me.ts";
import type { IInvitePreviewSummary } from "../interfaces/accept-invite.interfaces.ts";
import { mapAcceptInviteError, mapPreviewInviteError } from "../messages/accept-invite.messages.ts";
import { inviteTokenSchema } from "../validators/invite-token.schema.ts";

export interface IAcceptInvitePageProps {
  readonly appPath: string;
  readonly loginPath: string;
  readonly forgotPasswordPath: string;
  readonly buildMembersPath: (slug: string) => string;
}

type ProblemState = "invalid" | "expired" | "wrong-email" | null;

export function AcceptInvitePage({
  appPath,
  loginPath,
  forgotPasswordPath,
  buildMembersPath,
}: IAcceptInvitePageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const refreshMe = useRefreshMe();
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

  const [preview, setPreview] = useState<IInvitePreviewSummary | null>(null);
  const [previewBanner, setPreviewBanner] = useState<IDisplayError | null>(null);
  const [acceptBanner, setAcceptBanner] = useState<IDisplayError | null>(null);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- preview runs once per mount (StrictMode guarded via startedPreviewRef)
  }, [token]);

  async function navigateToWorkspace(workspaceId: string): Promise<void> {
    const freshMe = await refreshMe();
    const matched = freshMe?.workspaces.find((ws) => ws.id === workspaceId);
    if (matched !== undefined) {
      void navigate(buildMembersPath(matched.slug), { replace: true });
      return;
    }
    void navigate(appPath, { replace: true });
  }

  async function navigateAfterInviteSignUp(): Promise<void> {
    const freshMe = await refreshMe();
    const first = freshMe?.workspaces[0];
    if (first !== undefined) {
      void navigate(buildMembersPath(first.slug), { replace: true });
      return;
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
        <InviteLinkProblem kind={problem} onGoHome={goHome} />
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
          <div className="h-[24px] w-[220px] animate-pulse rounded-sm bg-bg-muted" />
          <div className="h-[14px] w-full animate-pulse rounded-sm bg-bg-muted" />
          <div className="h-[14px] w-[280px] animate-pulse rounded-sm bg-bg-muted" />
          <div className="h-[40px] w-full animate-pulse rounded-md bg-bg-muted" />
          <div className="h-[40px] w-full animate-pulse rounded-md bg-bg-muted" />
        </div>
      </AuthLayout>
    );
  }

  const signOutError = signOutMutation.isError ? mapSignOutError(signOutMutation.error) : null;

  if (sessionState.status === "authenticated") {
    const sessionEmail = sessionState.session.user.email;
    const isMatchingEmail =
      sessionEmail.trim().toLowerCase() === preview.email.trim().toLowerCase();

    if (problem === "wrong-email" || !isMatchingEmail) {
      return (
        <AuthLayout>
          <AcceptInviteWrongEmail
            preview={preview}
            sessionEmail={sessionEmail}
            isSigningOut={signOutMutation.isPending}
            signOutError={signOutError}
            onSignOut={() => {
              setProblem(null);
              signOutMutation.mutate();
            }}
          />
        </AuthLayout>
      );
    }

    return (
      <AuthLayout>
        <AcceptInviteSignedIn
          preview={preview}
          acceptBanner={acceptBanner}
          signOutError={signOutError}
          isAccepting={acceptMutation.isPending}
          isSigningOut={signOutMutation.isPending}
          onAccept={handleAccept}
          onSignOut={() => {
            signOutMutation.mutate();
          }}
        />
      </AuthLayout>
    );
  }

  const showExistingAccount = preview.accountExists || alreadyHasAccountOverride;

  if (showExistingAccount) {
    return (
      <AuthLayout>
        <AcceptInviteHasAccount
          preview={preview}
          appPath={appPath}
          forgotPasswordPath={forgotPasswordPath}
          showAlreadyHasAccountBanner={alreadyHasAccountOverride}
          acceptBanner={acceptBanner}
          isAccepting={acceptMutation.isPending}
          onSignedIn={handleAccept}
        />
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
      <AcceptInviteNewAccount
        token={token}
        preview={preview}
        appPath={appPath}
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
    </AuthLayout>
  );
}
