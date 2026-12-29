import { Banner } from "../../../shared/ui/banner.tsx";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";
import { FormSection } from "./form-section.tsx";

export interface IRunWrapperCardProps {
  readonly layout?: FormLayout;
}

const DESCRIPTION =
  "Vetoflux stores no credential for this server: it keeps its own secrets on your machine. A wrapper that runs where your agent runs checks every message with the gateway before it passes.";

export function RunWrapperCard({ layout = FormLayouts.CARDS }: IRunWrapperCardProps) {
  return (
    <FormSection
      layout={layout}
      title="3 · Run the wrapper"
      description={DESCRIPTION}
      flatTitle="Run the wrapper"
      flatDescription={DESCRIPTION}
    >
      {/* Security: no npx command before we own the package name; it runs with the key. */}
      <Banner
        tone="neutral"
        title="The stdio wrapper is not available yet"
        message="You can add the upstream now. Your agent can’t reach it through Vetoflux until the wrapper is available."
      />
    </FormSection>
  );
}
