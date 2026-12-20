import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { Upstream } from "../../domain/entities/upstream.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AuthHeaderName } from "../../domain/value-objects/auth-header-name.value-object.ts";
import { CredentialBinding } from "../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamBaseUrl } from "../../domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../../domain/value-objects/upstream-name.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { CredentialSealer, SealedCredential } from "../ports/services/credential-sealer.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { UpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  AddUpstream,
  AddUpstreamInput,
  AddUpstreamResult,
  UpstreamSummary,
} from "../ports/use-cases/add-upstream.use-case.port.ts";
import { credentialFromInput } from "./credential-from-input.ts";

const FIRST_CREDENTIAL_VERSION = 1;

function toSummary(upstream: Upstream, credential: CredentialVersion | null): UpstreamSummary {
  return {
    id: upstream.id.value,
    name: upstream.name.value,
    kind: upstream.kind,
    provider: upstream.provider,
    baseUrl: upstream.baseUrl?.value ?? null,
    transport: upstream.transport,
    authType: upstream.authType,
    authHeaderName: upstream.authHeaderName?.value ?? null,
    status: upstream.status,
    lastSyncedAt: upstream.lastSyncedAt,
    credentialVersion: credential?.version ?? null,
    credentialHint: credential?.hint ?? null,
    createdAt: upstream.createdAt,
    updatedAt: upstream.updatedAt,
    version: upstream.version,
  };
}

export class AddUpstreamUseCase implements AddUpstream {
  readonly #transaction: UpstreamsTransaction;
  readonly #sealer: CredentialSealer;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;

  constructor(deps: {
    transaction: UpstreamsTransaction;
    sealer: CredentialSealer;
    ids: IdGenerator;
    clock: Clock;
  }) {
    this.#transaction = deps.transaction;
    this.#sealer = deps.sealer;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: AddUpstreamInput): Promise<AddUpstreamResult> {
    const { workspaceId, userId } = input;
    const name = UpstreamName.create(input.name);
    const baseUrl = input.baseUrl === undefined ? null : UpstreamBaseUrl.create(input.baseUrl);
    const authHeaderName =
      input.authHeaderName === undefined ? null : AuthHeaderName.create(input.authHeaderName);
    const credential = credentialFromInput(input.authType, input.credential);
    const now = this.#clock.now();
    const upstream = Upstream.create({
      id: UpstreamId.create(this.#ids.newId()),
      workspaceId,
      name,
      kind: input.kind,
      provider: input.provider ?? null,
      baseUrl,
      transport: input.transport ?? null,
      authType: input.authType,
      authHeaderName,
      credential,
      createdBy: userId,
      now,
    });

    // Sealed before the transaction, so a slow KMS call never holds a database connection.
    let sealed: { sealed: SealedCredential; metadata: CredentialVersion } | null = null;
    if (credential !== null) {
      const binding = CredentialBinding.create({
        workspaceId,
        upstreamId: upstream.id,
        version: FIRST_CREDENTIAL_VERSION,
      });
      const sealedCredential = await this.#sealer.seal(credential, binding);
      sealed = {
        sealed: sealedCredential,
        metadata: CredentialVersion.create({
          version: FIRST_CREDENTIAL_VERSION,
          hint: credential.hint(),
          kekId: sealedCredential.kekId,
          createdAt: now,
        }),
      };
    }

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      await repositories.upstreams.insert(upstream);
      if (sealed !== null) {
        await repositories.credentials.insert({
          workspaceId,
          upstreamId: upstream.id,
          sealed: sealed.sealed,
          metadata: sealed.metadata,
        });
      }
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.UPSTREAM_CREATED,
        entityType: ConfigChangeEntityTypes.UPSTREAM,
        entityId: upstream.id.value,
        entityNameAtEvent: upstream.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Upstream created.",
        occurredAt: now,
      });
      return toSummary(upstream, sealed?.metadata ?? null);
    });
  }
}
