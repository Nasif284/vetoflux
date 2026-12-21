import { ErrorRules } from "@vetoflux/errors";
import { AgentsErrors } from "../errors/agents.errors.ts";

export interface AgentLimitsInput {
  dailyBudgetMicros: number | null;
  sessionBudgetMicros: number | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
}

type LimitField = keyof AgentLimitsInput;

interface Range {
  min: number;
  max: number;
  nullable: boolean;
}

const RANGES: Readonly<Record<LimitField, Range>> = {
  dailyBudgetMicros: { min: 0, max: Number.MAX_SAFE_INTEGER, nullable: true },
  sessionBudgetMicros: { min: 0, max: Number.MAX_SAFE_INTEGER, nullable: true },
  maxIdenticalCalls: { min: 2, max: 20, nullable: false },
  loopWindowSeconds: { min: 10, max: 3600, nullable: false },
  maxCallsPerMinute: { min: 1, max: 100_000, nullable: false },
  maxCallsPerDay: { min: 1, max: 10_000_000, nullable: true },
};

const DEFAULTS: Readonly<AgentLimitsInput> = {
  dailyBudgetMicros: null,
  sessionBudgetMicros: null,
  maxIdenticalCalls: 3,
  loopWindowSeconds: 120,
  maxCallsPerMinute: 600,
  maxCallsPerDay: null,
};

const FIELDS: readonly LimitField[] = [
  "dailyBudgetMicros",
  "sessionBudgetMicros",
  "maxIdenticalCalls",
  "loopWindowSeconds",
  "maxCallsPerMinute",
  "maxCallsPerDay",
];

function check(field: LimitField, value: number | null): void {
  const range = RANGES[field];
  if (value === null) {
    if (!range.nullable) {
      throw AgentsErrors.limitsInvalid(field, ErrorRules.RANGE);
    }
    return;
  }
  if (!Number.isInteger(value) || value < range.min || value > range.max) {
    throw AgentsErrors.limitsInvalid(field, ErrorRules.RANGE);
  }
}

function build(
  base: Readonly<AgentLimitsInput>,
  patch: Partial<AgentLimitsInput>,
): AgentLimitsInput {
  const values: AgentLimitsInput = { ...base };
  for (const field of FIELDS) {
    const value = patch[field];
    // Only undefined means "not given": an explicit null is checked like any other value.
    if (value !== undefined) {
      check(field, value);
      Object.assign(values, { [field]: value });
    }
  }
  return values;
}

/** Budgets (micros; null = no cap), loop detection and call rate limits of one agent. */
export class AgentLimits {
  readonly #values: Readonly<AgentLimitsInput>;

  private constructor(values: AgentLimitsInput) {
    this.#values = Object.freeze(values);
  }

  static create(input: Partial<AgentLimitsInput> = {}): AgentLimits {
    return new AgentLimits(build(DEFAULTS, input));
  }

  get dailyBudgetMicros(): number | null {
    return this.#values.dailyBudgetMicros;
  }

  get sessionBudgetMicros(): number | null {
    return this.#values.sessionBudgetMicros;
  }

  get maxIdenticalCalls(): number {
    return this.#values.maxIdenticalCalls;
  }

  get loopWindowSeconds(): number {
    return this.#values.loopWindowSeconds;
  }

  get maxCallsPerMinute(): number {
    return this.#values.maxCallsPerMinute;
  }

  get maxCallsPerDay(): number | null {
    return this.#values.maxCallsPerDay;
  }

  with(patch: Partial<AgentLimitsInput>): AgentLimits {
    return new AgentLimits(build(this.#values, patch));
  }

  changedFieldsFrom(other: AgentLimits): string[] {
    return FIELDS.filter((field) => this.#values[field] !== other.#values[field]);
  }

  equals(other: AgentLimits): boolean {
    return this.changedFieldsFrom(other).length === 0;
  }
}
