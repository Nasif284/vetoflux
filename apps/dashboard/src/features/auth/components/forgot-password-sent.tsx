import { useRef, useState } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { useForgotPassword } from "../hooks/use-forgot-password.ts";
import { mapSendAgainError, type ISendAgainError } from "../messages/auth.messages.ts";

type SendAgainState =
  { readonly kind: "idle" | "sent" } | { readonly kind: "error"; readonly error: ISendAgainError };

export interface IForgotPasswordSentProps {
  readonly email: string;
}

export function ForgotPasswordSent({ email }: IForgotPasswordSentProps) {
  const [state, setState] = useState<SendAgainState>({ kind: "idle" });
  const sendAgainMutation = useForgotPassword();
  // Set synchronously on click, so a second click before React re-renders sends nothing.
  const inFlight = useRef(false);

  function sendAgain(): void {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    sendAgainMutation.mutate(
      { email },
      {
        onSuccess: () => {
          setState({ kind: "sent" });
        },
        onError: (error) => {
          setState({ kind: "error", error: mapSendAgainError(error) });
        },
        onSettled: () => {
          inFlight.current = false;
          sendAgainMutation.reset();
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
        tone={state.error.bannerError.tone}
        title={state.error.bannerError.title}
        message={state.error.bannerError.message}
        role="alert"
        {...(state.error.canSendAgain ? { action: sendAgainButton } : {})}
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
