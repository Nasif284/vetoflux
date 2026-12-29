import type { IRetentionRepository } from "../../../../src/modules/retention/application/ports/repositories/retention.repository.port.ts";

type Method = keyof IRetentionRepository;

export interface IRetentionCall {
  method: Method;
  cutoff: Date;
  limit: number;
}

interface ISignupRequestRow {
  createdAt: Date;
}

interface IInviteRow {
  expiresAt: Date;
  acceptedAt: Date | null;
}

interface IEmailRow {
  status: "queued" | "sent" | "failed";
  sentAt: Date | null;
  nextAttemptAt: Date;
}

interface IIdempotencyKeyRow {
  expiresAt: Date;
}

interface IRateLimitWindowRow {
  windowStart: Date;
}

interface IOutboxEventRow {
  publishedAt: Date | null;
}

export class InMemoryRetentionRepository implements IRetentionRepository {
  readonly calls: IRetentionCall[] = [];
  #signupRequests: ISignupRequestRow[] = [];
  #invites: IInviteRow[] = [];
  #emails: IEmailRow[] = [];
  #idempotencyKeys: IIdempotencyKeyRow[] = [];
  #rateLimitWindows: IRateLimitWindowRow[] = [];
  #outboxEvents: IOutboxEventRow[] = [];
  readonly #failures = new Map<Method, Error>();

  addSignupRequest(row: ISignupRequestRow): void {
    this.#signupRequests.push(row);
  }

  addInvite(row: IInviteRow): void {
    this.#invites.push(row);
  }

  addEmail(row: IEmailRow): void {
    this.#emails.push(row);
  }

  addIdempotencyKey(row: IIdempotencyKeyRow): void {
    this.#idempotencyKeys.push(row);
  }

  addRateLimitWindow(row: IRateLimitWindowRow): void {
    this.#rateLimitWindows.push(row);
  }

  addOutboxEvent(row: IOutboxEventRow): void {
    this.#outboxEvents.push(row);
  }

  failWith(method: Method, error: Error): void {
    this.#failures.set(method, error);
  }

  remaining(): {
    signupRequests: number;
    invites: number;
    emails: number;
    idempotencyKeys: number;
    rateLimitCounters: number;
    outboxEvents: number;
  } {
    return {
      signupRequests: this.#signupRequests.length,
      invites: this.#invites.length,
      emails: this.#emails.length,
      idempotencyKeys: this.#idempotencyKeys.length,
      rateLimitCounters: this.#rateLimitWindows.length,
      outboxEvents: this.#outboxEvents.length,
    };
  }

  remainingEmails(): readonly IEmailRow[] {
    return [...this.#emails];
  }

  callsTo(method: Method): IRetentionCall[] {
    return this.calls.filter((call) => call.method === method);
  }

  deleteSignupRequestsCreatedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#delete("deleteSignupRequestsCreatedBefore", cutoff, limit, () => {
      const [gone, kept] = take(this.#signupRequests, limit, (r) => r.createdAt < cutoff);
      this.#signupRequests = kept;
      return gone;
    });
  }

  deleteInvitesFinishedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#delete("deleteInvitesFinishedBefore", cutoff, limit, () => {
      const [gone, kept] = take(this.#invites, limit, (r) =>
        r.acceptedAt === null ? r.expiresAt < cutoff : r.acceptedAt < cutoff,
      );
      this.#invites = kept;
      return gone;
    });
  }

  deleteEmailsFinishedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#delete("deleteEmailsFinishedBefore", cutoff, limit, () => {
      const [gone, kept] = take(this.#emails, limit, (r) => {
        if (r.status === "sent") {
          return r.sentAt !== null && r.sentAt < cutoff;
        }
        return r.status === "failed" && r.nextAttemptAt < cutoff;
      });
      this.#emails = kept;
      return gone;
    });
  }

  deleteIdempotencyKeysExpiredBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#delete("deleteIdempotencyKeysExpiredBefore", cutoff, limit, () => {
      const [gone, kept] = take(this.#idempotencyKeys, limit, (r) => r.expiresAt < cutoff);
      this.#idempotencyKeys = kept;
      return gone;
    });
  }

  deleteRateLimitWindowsStartedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#delete("deleteRateLimitWindowsStartedBefore", cutoff, limit, () => {
      const [gone, kept] = take(this.#rateLimitWindows, limit, (r) => r.windowStart < cutoff);
      this.#rateLimitWindows = kept;
      return gone;
    });
  }

  deleteOutboxEventsPublishedBefore(cutoff: Date, limit: number): Promise<number> {
    return this.#delete("deleteOutboxEventsPublishedBefore", cutoff, limit, () => {
      const [gone, kept] = take(
        this.#outboxEvents,
        limit,
        (r) => r.publishedAt !== null && r.publishedAt < cutoff,
      );
      this.#outboxEvents = kept;
      return gone;
    });
  }

  #delete(method: Method, cutoff: Date, limit: number, run: () => number): Promise<number> {
    this.calls.push({ method, cutoff, limit });
    const failure = this.#failures.get(method);
    if (failure !== undefined) {
      return Promise.reject(failure);
    }
    return Promise.resolve(run());
  }
}

function take<T>(rows: T[], limit: number, matches: (row: T) => boolean): [number, T[]] {
  const kept: T[] = [];
  let removed = 0;
  for (const row of rows) {
    if (removed < limit && matches(row)) {
      removed += 1;
    } else {
      kept.push(row);
    }
  }
  return [removed, kept];
}
