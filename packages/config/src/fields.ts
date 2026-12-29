import { ConfigError } from "./config-error.ts";
import type { Secret } from "./secret.ts";

export interface IStringField {
  readonly kind: "string";
  readonly default?: string;
}

export interface IIntField {
  readonly kind: "int";
  readonly min?: number;
  readonly max?: number;
  readonly default?: number;
}

export interface IBoolField {
  readonly kind: "bool";
  readonly default?: boolean;
}

export interface IEnumField<Value extends string> {
  readonly kind: "enum";
  readonly values: readonly Value[];
  readonly default?: Value;
}

export interface IUrlField {
  readonly kind: "url";
  readonly protocols: readonly string[];
  readonly default?: string;
}

export interface ISecretField {
  readonly kind: "secret";
}

export type Field =
  IStringField | IIntField | IBoolField | IEnumField<string> | IUrlField | ISecretField;

export type FieldValue<F extends Field> = F extends IStringField
  ? string
  : F extends IIntField
    ? number
    : F extends IBoolField
      ? boolean
      : F extends IEnumField<infer Value>
        ? Value
        : F extends IUrlField
          ? string
          : Secret;

export const field = {
  string(options: { default?: string } = {}): IStringField {
    return Object.freeze({ kind: "string", ...options });
  },

  int(options: { min?: number; max?: number; default?: number } = {}): IIntField {
    return Object.freeze({ kind: "int", ...options });
  },

  bool(options: { default?: boolean } = {}): IBoolField {
    return Object.freeze({ kind: "bool", ...options });
  },

  enum<const Value extends string>(options: {
    values: readonly Value[];
    default?: NoInfer<Value>;
  }): IEnumField<Value> {
    return Object.freeze({ kind: "enum", ...options });
  },

  url(options: { protocols: readonly string[]; default?: string }): IUrlField {
    return Object.freeze({ kind: "url", ...options });
  },

  // Security: also catches plain JS or a cast; a default secret would ship a known password.
  secret(...rejected: never[]): ISecretField {
    if (rejected.length > 0) {
      throw new ConfigError([
        { variable: "(schema)", rule: "a secret field takes no options and never has a default" },
      ]);
    }
    return Object.freeze({ kind: "secret" });
  },
};
