import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { Upstream } from "../../domain/entities/upstream.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AuthHeaderName } from "../../domain/value-objects/auth-header-name.value-object.ts";
import { UpstreamBaseUrl } from "../../domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../../domain/value-objects/upstream-name.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { CredentialSealer } from "../ports/services/credential-sealer.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { UpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  AddUpstream,
  AddUpstreamInput,
  AddUpstreamResult,
} from "../ports/use-cases/add-upstream.use-case.port.ts";
import { credentialFromInput } from "./credential-from-input.ts";
import { sealCredential } from "./seal-credential.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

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

    const sealed =
      credential === null
        ? null
        : await sealCredential(this.#sealer, credential, {
            workspaceId,
            upstreamId: upstream.id,
            version: CredentialVersion.nextNumber(null),
            now,
          });

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      await repositories.upstreams.insert(upstream);
      if (sealed !== null) {
        await repositories.credentials.insert(sealed);
      }
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.UPSTREAM_CHANGED,
      );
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
        configVersion,
      });
      return toUpstreamSummary(upstream, sealed?.metadata ?? null);
    });
  }
}
