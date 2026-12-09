import { DomainError } from "@vetoflux/errors";

// The same rule as the database CHECK. `\z`-like behaviour: JavaScript's `$` without the `m` flag
// matches only at the very end, so "acme\n" is refused. No trimming or lower-casing: what is
// stored is exactly what was sent, so a slug in a URL always matches the stored one.
const SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;

export class WorkspaceSlug {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): WorkspaceSlug {
    if (!SLUG_PATTERN.test(raw)) {
      throw new DomainError(
        "VF_VALIDATION_FAILED",
        "Slug must be 3 to 40 lowercase letters, digits or hyphens.",
        { details: [{ field: "slug", rule: "pattern" }] },
      );
    }
    return new WorkspaceSlug(raw);
  }

  equals(other: WorkspaceSlug): boolean {
    return this.value === other.value;
  }
}
