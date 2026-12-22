import { useState } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { useForgotPassword } from "../hooks/use-forgot-password.ts";
import { mapForgotPasswordError, type DisplayError } from "../messages/auth.messages.ts";

type SendAgainState =
  { readonly kind: "idle" | "sent" } | { readonly kind: "error"; readonly error: DisplayError };

export interface ForgotPasswordSentProps {
  readonly email: string;
}

export function ForgotPasswordSent({ email }: ForgotPasswordSentProps) {
  const [state, setState] = useState<SendAgainState>({ kind: "idle" });
  const sendAgainMutation = useForgotPassword();

  function sendAgain(): void {
    if (sendAgainMutation.isPending) {
      return;
    }
    sendAgainMutation.mutate(
      { email },
      {
        onSuccess: () => {
          setState({ kind: "sent" });
        },
        onError: (error) => {
          const mapped = mapForgotPasswordError(error);
          if (mapped.bannerError !== undefined) {
            setState({ kind: "error", error: mapped.bannerError });
          }
        },
      },
    );
  }

  const sendAgainButton = (
    <button
      type="button"
      onClick={sendAgain}
      disabled={sendAgainMutation.isPending}
      className="block cursor-pointer text-small-medium text-text-primary disabled:opacity-40"
    >
      Send again
    </button>
  );

  if (state.kind === "error") {
    return (
      <Banner
        tone={state.error.tone}
        title={state.error.title}
        message={state.error.message}
        role="alert"
      />
    );
  }

  return (
    <Banner
      tone="neutral"
      title={state.kind === "sent" ? "Sent again." : "No email after 5 minutes?"}
      message={
        state.kind === "sent"
          ? "Use the newest email: older links no longer work."
          : "Check spam, or request another link. You can ask 3 times an hour."
      }
      action={sendAgainButton}
    />
  );
}
