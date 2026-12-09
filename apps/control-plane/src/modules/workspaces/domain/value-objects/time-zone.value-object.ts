import { DomainError } from "@vetoflux/errors";

// Raw offsets such as "+05:30" are refused. Postgres reads them with POSIX signs (the opposite
// of ISO 8601), so a stored offset would shift times the wrong way. Only zone names are allowed.
const OFFSET = /^[+-]/;

function rejected(): DomainError {
  return new DomainError("VF_VALIDATION_FAILED", "Unknown time zone.", {
    details: [{ field: "time_zone", rule: "iana_name" }],
  });
}

// Intl.DateTimeFormat throws a RangeError for any name the runtime's time zone data does not know.
// It is used instead of Intl.supportedValuesOf("timeZone"), because that list gives only one name
// per zone and still uses old ones on current Node builds (Asia/Calcutta, not Asia/Kolkata).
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

  // The name is stored exactly as sent. Name lookup is case-insensitive, so "asia/kolkata" is
  // accepted too.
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
