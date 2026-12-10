import { Link, useNavigate, useSearchParams } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { GoogleButton } from "../components/google-button.tsx";
import { SessionEndedBanner } from "../components/session-ended-banner.tsx";
import { SignInForm } from "../components/sign-in-form.tsx";
import { useSession } from "../hooks/use-session.ts";
import { getOAuthErrorCopy } from "../messages/auth.messages.ts";
import { parseLoginSearch } from "../validators/login-search.schema.ts";

export interface SignInPageProps {
  readonly signUpPath: string;
}

export function SignInPage({ signUpPath }: SignInPageProps) {
  const { state } = useSession();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { returnTo, oauthError } = parseLoginSearch(searchParams);

  const sessionEnded =
    state.status === "unauthenticated" && state.reason === "session-ended";
  const oauthBanner = oauthError !== undefined ? getOAuthErrorCopy(oauthError) : null;

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to your Vetoflux workspace."
      footer={
        <span>
          New to Vetoflux?{" "}
          <Link to={signUpPath} className="font-medium text-text-primary underline">
            Create an account
          </Link>
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <SessionEndedBanner visible={sessionEnded} />
        {oauthBanner !== null ? (
          <Banner tone="blocked" title={oauthBanner.title} role="alert" />
        ) : null}

        <GoogleButton returnTo={returnTo} />

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-border-default" />
          <span className="text-xs leading-4 text-text-tertiary">or with email</span>
          <div className="h-px flex-1 bg-border-default" />
        </div>

        <SignInForm
          onSignedIn={() => {
            void navigate(returnTo, { replace: true });
          }}
        />
      </div>
    </AuthLayout>
  );
}
