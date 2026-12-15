import { WorkspacesErrors } from "../errors/workspaces.errors.ts";

// Same rule as the database CHECK; `$` without `m` refuses "acme\n"; stored exactly as sent.
const SLUG_PATTERN = /^[a-z0-9-]{3,40}$/;

export class WorkspaceSlug {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): WorkspaceSlug {
    if (!SLUG_PATTERN.test(raw)) {
      throw WorkspacesErrors.slugInvalid();
    }
    return new WorkspaceSlug(raw);
  }

  equals(other: WorkspaceSlug): boolean {
    return this.value === other.value;
  }
}
