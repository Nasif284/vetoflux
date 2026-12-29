import { StepList } from "../../../shared/ui/step-list.tsx";
import { SETUP_STEP_VALUES, type SetupStep, STEP_LABELS } from "../constants/setup-steps.ts";

export interface IStepListCardProps {
  readonly step: SetupStep;
  readonly done: readonly SetupStep[];
  readonly onOpenStep: (step: SetupStep) => void;
}

export function StepListCard({ step, done, onOpenStep }: IStepListCardProps) {
  return (
    <div className="flex w-[300px] shrink-0 flex-col gap-20 rounded-lg border border-border-default bg-bg-subtle p-16">
      <StepList
        label="Setup steps"
        items={SETUP_STEP_VALUES.map((id) => ({
          id,
          label: STEP_LABELS[id],
          isDone: done.includes(id),
        }))}
        currentId={step}
        onSelect={onOpenStep}
      />
      <p className="text-small text-text-tertiary">
        Optional: invite more people from Settings › Members.
      </p>
    </div>
  );
}
