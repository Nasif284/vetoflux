import { DomainError } from "@vetoflux/errors";

// Raw offsets like "+05:30" are refused: Postgres reads them with POSIX (inverted) signs.
const OFFSET = /^[+-]/;

function rejected(): DomainError {
  return new DomainError("VF_VALIDATION_FAILED", "Unknown time zone.", {
    details: [{ field: "time_zone", rule: "iana_name" }],
  });
}

// Intl.DateTimeFormat knows every zone name; supportedValuesOf lists only one (old) name each.
function isKnownTimeZone(raw: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: raw });
    return true;
  } catch {
    return false;
  }
}

export class TimeZone {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  // Stored exactly as sent; lookup ignores case, so "asia/kolkata" is accepted too.
  static create(raw: string): TimeZone {
    if (raw === "" || OFFSET.test(raw) || !isKnownTimeZone(raw)) {
      throw rejected();
    }
    return new TimeZone(raw);
  }

  equals(other: TimeZone): boolean {
    return this.value === other.value;
  }
}
