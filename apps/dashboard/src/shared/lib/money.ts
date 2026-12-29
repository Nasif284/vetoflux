const MICROS_DIGITS = 6;
const CENTS_DIGITS = 2;

export const DOLLARS_PATTERN = /^\d{1,9}(\.\d{1,2})?$/;

/** `"25.10"` → `25100000`. Works on the digits, because float maths would lose cents. */
export function dollarsToMicros(dollars: string): number {
  if (!DOLLARS_PATTERN.test(dollars)) {
    throw new Error("Not an amount in dollars");
  }
  const [whole = "", fraction = ""] = dollars.split(".");
  return Number(whole + fraction.padEnd(MICROS_DIGITS, "0"));
}

/** `25100000` → `"25.10"`. Shows more decimals only when the amount has a part of a cent. */
export function microsToDollars(micros: number): string {
  const digits = String(micros).padStart(MICROS_DIGITS + 1, "0");
  const whole = digits.slice(0, -MICROS_DIGITS);
  const fraction = digits.slice(-MICROS_DIGITS).replace(/0+$/, "").padEnd(CENTS_DIGITS, "0");
  return `${whole}.${fraction}`;
}

/** `1250000000` → `"$1,250.00"`. */
export function formatMicros(micros: number): string {
  const [whole = "", fraction = ""] = microsToDollars(micros).split(".");
  return `$${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${fraction}`;
}
