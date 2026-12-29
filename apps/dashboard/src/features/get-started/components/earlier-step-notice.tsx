import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import type { SetupStep } from "../constants/setup-steps.ts";

export interface IEarlierStepNoticeProps {
  readonly title: string;
  readonly step: SetupStep;
  readonly onOpenStep: (step: SetupStep) => void;
}

export function EarlierStepNotice({ title, step, onOpenStep }: IEarlierStepNoticeProps) {
  return (
    <Banner
      tone="neutral"
      title={title}
      action={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onOpenStep(step);
          }}
        >
          {`Go to step ${String(step)}`}
        </Button>
      }
    />
  );
}
