import type { ReactNode, Ref } from "react";
import { SETUP_STEP_VALUES, type SetupStep, STEP_LABELS } from "../constants/setup-steps.ts";

export interface ISetupStepCardProps {
  readonly step: SetupStep;
  readonly description: string;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly children: ReactNode;
}

export function SetupStepCard({ step, description, headingRef, children }: ISetupStepCardProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-24 rounded-lg border border-border-default bg-bg-raised p-24">
      <div className="flex w-full flex-col gap-6">
        <p className="font-mono text-label uppercase text-text-tertiary">
          {`Step ${String(step)} of ${String(SETUP_STEP_VALUES.length)}`}
        </p>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-heading-1 text-text-primary focus:outline-none"
        >
          {STEP_LABELS[step]}
        </h2>
        <p className="text-body text-text-secondary">{description}</p>
      </div>
      {children}
    </div>
  );
}
