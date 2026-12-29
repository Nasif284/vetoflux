import { Link, useNavigate, useSearchParams } from "react-router";
import { AuthLayout } from "../../../shared/ui/auth-layout.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { GoogleButton } from "../components/google-button.tsx";
import { SessionEndedBanner } from "../components/session-ended-banner.tsx";
import { SignInForm } from "../components/sign-in-form.tsx";
import { useSession } from "../hooks/use-session.ts";
import { getOAuthErrorCopy } from "../messages/auth.messages.ts";
import { parseLoginSearch } from "../validators/login-search.schema.ts";

export interface ISignInPageProps {
  readonly signUpPath: string;
  readonly forgotPasswordPath: string;
}

export function SignInPage({ signUpPath, forgotPasswordPath }: ISignInPageProps) {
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
        <>
          <span>New to Vetoflux?</span>
          <Link to={signUpPath} className="text-small-medium text-text-primary">
            Create an account
          </Link>
        </>
      }
    >
      <SessionEndedBanner visible={sessionEnded} />
      {oauthBanner !== null ? (
        <Banner
          tone={oauthBanner.tone}
          title={oauthBanner.title}
          message={oauthBanner.message}
          role="alert"
        />
      ) : null}

      <GoogleButton returnTo={returnTo} />

      <div className="flex items-center gap-12">
        <div className="h-[1px] flex-1 bg-border-default" />
        <span className="text-small text-text-tertiary">or with email</span>
        <div className="h-[1px] flex-1 bg-border-default" />
      </div>

      <SignInForm
        forgotPasswordPath={forgotPasswordPath}
        onSignedIn={() => {
          void navigate(returnTo, { replace: true });
        }}
      />
    </AuthLayout>
  );
}
