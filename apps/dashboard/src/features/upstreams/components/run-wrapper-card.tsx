import { Banner } from "../../../shared/ui/banner.tsx";
import { Card } from "../../../shared/ui/card.tsx";

export function RunWrapperCard() {
  return (
    <Card
      title="3 · Run the wrapper"
      description="Vetoflux stores no credential for this server: it keeps its own secrets on your machine. A wrapper that runs where your agent runs checks every message with the gateway before it passes."
    >
      {/* Security: no npx command before we own the package name; it runs with the key. */}
      <Banner
        tone="neutral"
        title="The stdio wrapper is not available yet"
        message="You can add the upstream now. Your agent can’t reach it through Vetoflux until the wrapper is available."
      />
    </Card>
  );
}
