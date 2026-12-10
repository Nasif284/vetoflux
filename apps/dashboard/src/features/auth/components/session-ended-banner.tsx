import { Banner } from "../../../shared/ui/banner.tsx";

export interface SessionEndedBannerProps {
  readonly visible: boolean;
}

export function SessionEndedBanner({ visible }: SessionEndedBannerProps) {
  if (!visible) {
    return null;
  }

  return (
    <Banner tone="info" title="Your session ended" message="Please sign in again." role="status" />
  );
}
