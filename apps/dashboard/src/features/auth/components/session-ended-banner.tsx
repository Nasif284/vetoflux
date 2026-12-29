import { Banner } from "../../../shared/ui/banner.tsx";
import { SESSION_ENDED_BANNER } from "../messages/auth.messages.ts";

export interface ISessionEndedBannerProps {
  readonly visible: boolean;
}

export function SessionEndedBanner({ visible }: ISessionEndedBannerProps) {
  if (!visible) {
    return null;
  }

  return (
    <Banner
      tone={SESSION_ENDED_BANNER.tone}
      title={SESSION_ENDED_BANNER.title}
      message={SESSION_ENDED_BANNER.message}
      role="status"
    />
  );
}
