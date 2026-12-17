import { DomainError } from "@vetoflux/errors";
import { WorkspacesErrors } from "../errors/workspaces.errors.ts";

const OFFSET = /^[+-]/;

function rejected(): DomainError {
  return WorkspacesErrors.timeZoneUnknown();
}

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
