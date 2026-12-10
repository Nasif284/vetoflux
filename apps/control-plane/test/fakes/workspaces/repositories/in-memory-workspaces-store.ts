import type { Invite } from "../../../../src/modules/workspaces/domain/entities/invite.entity.ts";
import type { Membership } from "../../../../src/modules/workspaces/domain/entities/membership.entity.ts";
import type { Workspace } from "../../../../src/modules/workspaces/domain/entities/workspace.entity.ts";
import type { ConfigChange } from "../../../../src/modules/workspaces/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { InviteEmail } from "../../../../src/modules/workspaces/application/ports/repositories/invite-email-outbox.repository.port.ts";

/** A queued invite email, with the time the fake's clock gave when it was queued. */
export interface StoredInviteEmail {
  email: InviteEmail;
  queuedAt: Date;
}

export interface StoredIdempotencyKey {
  id: string;
  userId: string;
  scope: string;
  key: string;
  requestHash: Uint8Array;
  createdAt: Date;
  /** The stored JSON text, or null until the request completes. */
  resultJson: string | null;
}

export interface WorkspacesStoreSnapshot {
  workspaces: Map<string, Workspace>;
  memberships: Map<string, Membership>;
  invites: Map<string, Invite>;
  inviteEmails: StoredInviteEmail[];
  configChanges: ConfigChange[];
  idempotencyKeys: Map<string, StoredIdempotencyKey>;
}

// One "database" shared by the in-memory repositories, so a test can see every write.
export class InMemoryWorkspacesStore {
  workspaces = new Map<string, Workspace>();
  memberships = new Map<string, Membership>();
  invites = new Map<string, Invite>();
  // Rows are never removed by cancelling an invite, like the real outbox (spec Q11).
  inviteEmails: StoredInviteEmail[] = [];
  configChanges: ConfigChange[] = [];
  idempotencyKeys = new Map<string, StoredIdempotencyKey>();

  // Copies the maps, not the entries: a rollback undoes inserts and deletes only. Fakes that
  // change an entry must store a fresh one rather than mutate the stored one.
  snapshot(): WorkspacesStoreSnapshot {
    return {
      workspaces: new Map(this.workspaces),
      memberships: new Map(this.memberships),
      invites: new Map(this.invites),
      inviteEmails: [...this.inviteEmails],
      configChanges: [...this.configChanges],
      idempotencyKeys: new Map(this.idempotencyKeys),
    };
  }

  restore(snapshot: WorkspacesStoreSnapshot): void {
    this.workspaces = new Map(snapshot.workspaces);
    this.memberships = new Map(snapshot.memberships);
    this.invites = new Map(snapshot.invites);
    this.inviteEmails = [...snapshot.inviteEmails];
    this.configChanges = [...snapshot.configChanges];
    this.idempotencyKeys = new Map(snapshot.idempotencyKeys);
  }

  /** True when nothing has been written. */
  isEmpty(): boolean {
    return (
      this.workspaces.size === 0 &&
      this.memberships.size === 0 &&
      this.invites.size === 0 &&
      this.inviteEmails.length === 0 &&
      this.configChanges.length === 0 &&
      this.idempotencyKeys.size === 0
    );
  }
}
