import { ErrorRules } from "@vetoflux/errors";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

export interface IToolLabelsInput {
  readsPrivate: boolean;
  readsUntrusted: boolean;
  sendsExternal: boolean;
  writesData: boolean;
  canReceivePii: boolean;
}

const FIELDS: readonly (keyof IToolLabelsInput)[] = [
  "readsPrivate",
  "readsUntrusted",
  "sendsExternal",
  "writesData",
  "canReceivePii",
];

function checked(field: keyof IToolLabelsInput, value: unknown): boolean {
  if (typeof value !== "boolean") {
    throw UpstreamsErrors.toolLabelsInvalid(field, ErrorRules.NOT_ALLOWED);
  }
  return value;
}

/** What a tool can do, as the taint rules and the PII rule read it. */
export class ToolLabels {
  readonly #values: Readonly<IToolLabelsInput>;

  private constructor(values: IToolLabelsInput) {
    this.#values = Object.freeze(values);
  }

  static create(input: IToolLabelsInput): ToolLabels {
    return new ToolLabels({
      readsPrivate: checked("readsPrivate", input.readsPrivate),
      readsUntrusted: checked("readsUntrusted", input.readsUntrusted),
      sendsExternal: checked("sendsExternal", input.sendsExternal),
      writesData: checked("writesData", input.writesData),
      canReceivePii: checked("canReceivePii", input.canReceivePii),
    });
  }

  static conservativeDefault(): ToolLabels {
    // Security: an unreviewed tool counts as risky, and only a person may let it receive PII.
    return new ToolLabels({
      readsPrivate: true,
      readsUntrusted: true,
      sendsExternal: true,
      writesData: true,
      canReceivePii: false,
    });
  }

  get readsPrivate(): boolean {
    return this.#values.readsPrivate;
  }

  get readsUntrusted(): boolean {
    return this.#values.readsUntrusted;
  }

  get sendsExternal(): boolean {
    return this.#values.sendsExternal;
  }

  get writesData(): boolean {
    return this.#values.writesData;
  }

  get canReceivePii(): boolean {
    return this.#values.canReceivePii;
  }

  with(patch: Partial<IToolLabelsInput>): ToolLabels {
    return ToolLabels.create({
      readsPrivate: patch.readsPrivate ?? this.#values.readsPrivate,
      readsUntrusted: patch.readsUntrusted ?? this.#values.readsUntrusted,
      sendsExternal: patch.sendsExternal ?? this.#values.sendsExternal,
      writesData: patch.writesData ?? this.#values.writesData,
      canReceivePii: patch.canReceivePii ?? this.#values.canReceivePii,
    });
  }

  changedFieldsFrom(other: ToolLabels): string[] {
    return FIELDS.filter((field) => this.#values[field] !== other.#values[field]);
  }

  equals(other: ToolLabels): boolean {
    return this.changedFieldsFrom(other).length === 0;
  }
}
