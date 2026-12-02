import { ConfigError } from "./config-error.ts";
import type { Secret } from "./secret.ts";

// One description per kind of environment variable. A field with no `default` is required.

export interface StringField {
  readonly kind: "string";
  readonly default?: string;
}

export interface IntField {
  readonly kind: "int";
  readonly min?: number;
  readonly max?: number;
  readonly default?: number;
}

export interface BoolField {
  readonly kind: "bool";
  readonly default?: boolean;
}

export interface EnumField<Value extends string> {
  readonly kind: "enum";
  readonly values: readonly Value[];
  readonly default?: Value;
}

export interface UrlField {
  readonly kind: "url";
  /** Allowed protocols with the trailing colon, as URL.protocol gives them: "https:". */
  readonly protocols: readonly string[];
  readonly default?: string;
}

/** Always required: a secret never has a default. */
export interface SecretField {
  readonly kind: "secret";
}

export type Field = StringField | IntField | BoolField | EnumField<string> | UrlField | SecretField;

/** The TypeScript type a field produces after loading. */
export type FieldValue<F extends Field> = F extends StringField
  ? string
  : F extends IntField
    ? number
    : F extends BoolField
      ? boolean
      : F extends EnumField<infer Value>
        ? Value
        : F extends UrlField
          ? string
          : Secret;

export const field = {
  string(options: { default?: string } = {}): StringField {
    return Object.freeze({ kind: "string", ...options });
  },

  int(options: { min?: number; max?: number; default?: number } = {}): IntField {
    return Object.freeze({ kind: "int", ...options });
  },

  bool(options: { default?: boolean } = {}): BoolField {
    return Object.freeze({ kind: "bool", ...options });
  },

  enum<const Value extends string>(options: {
    values: readonly Value[];
    default?: NoInfer<Value>;
  }): EnumField<Value> {
    return Object.freeze({ kind: "enum", ...options });
  },

  url(options: { protocols: readonly string[]; default?: string }): UrlField {
    return Object.freeze({ kind: "url", ...options });
  },

  /**
   * TypeScript already refuses any argument here. The runtime check also catches
   * plain JS or a type cast: a default secret would ship a known password to production.
   */
  secret(...rejected: never[]): SecretField {
    if (rejected.length > 0) {
      throw new ConfigError([
        { variable: "(schema)", rule: "a secret field takes no options and never has a default" },
      ]);
    }
    return Object.freeze({ kind: "secret" });
  },
};
