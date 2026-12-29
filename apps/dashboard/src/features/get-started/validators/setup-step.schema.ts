import { z } from "zod";
import { SETUP_STEP_VALUES, type SetupStep } from "../constants/setup-steps.ts";

const setupStepSchema = z
  .enum(["1", "2", "3", "4"])
  .transform((text) => SETUP_STEP_VALUES.find((step) => String(step) === text) ?? null);

/** Null for anything but `1` to `4`. */
export function parseSetupStep(raw: string | null): SetupStep | null {
  const parsed = setupStepSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
