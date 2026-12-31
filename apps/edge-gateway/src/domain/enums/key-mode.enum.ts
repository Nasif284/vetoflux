export const KeyModes = Object.freeze({
  LIVE: "live",
  TEST: "test",
} as const);

export type KeyMode = (typeof KeyModes)[keyof typeof KeyModes];

export const KEY_MODE_VALUES: readonly KeyMode[] = Object.freeze(Object.values(KeyModes));
