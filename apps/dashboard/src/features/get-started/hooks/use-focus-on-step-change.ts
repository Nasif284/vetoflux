import { type RefObject, useEffect, useRef } from "react";
import type { SetupStep } from "../constants/setup-steps.ts";

/** The ref goes on the heading of the open step; `step` is null while none is shown. */
export function useFocusOnStepChange(step: SetupStep | null): RefObject<HTMLHeadingElement | null> {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef<SetupStep | null>(null);

  useEffect(() => {
    if (step === null) {
      return;
    }
    if (previousStep.current !== null && previousStep.current !== step) {
      headingRef.current?.focus();
    }
    previousStep.current = step;
  }, [step]);

  return headingRef;
}
