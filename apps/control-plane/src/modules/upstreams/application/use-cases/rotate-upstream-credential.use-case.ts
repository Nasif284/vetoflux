import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import { AuthHeaderName } from "../../domain/value-objects/auth-header-name.value-object.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { ICredentialSealer } from "../ports/services/credential-sealer.port.ts";
import type { IUpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  IRotateUpstreamCredential,
  IRotateUpstreamCredentialInput,
  RotateUpstreamCredentialResult,
} from "../ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";
import { credentialFromInput } from "./credential-from-input.ts";
import { sealCredential } from "./seal-credential.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

export class RotateUpstreamCredentialUseCase implements IRotateUpstreamCredential {
  readonly #transaction: IUpstreamsTransaction;
  readonly #sealer: ICredentialSealer;
  readonly #clock: IClock;

  constructor(deps: {
    transaction: IUpstreamsTransaction;
    sealer: ICredentialSealer;
    clock: IClock;
  }) {
    this.#transaction = deps.transaction;
    this.#sealer = deps.sealer;
    this.#clock = deps.clock;
  }

  async execute(input: IRotateUpstreamCredentialInput): Promise<RotateUpstreamCredentialResult> {
    const upstreamId = checkedUpstreamId(input.upstreamId);
    const authHeaderName =
      input.authHeaderName === undefined ? null : AuthHeaderName.create(input.authHeaderName);
    const credential = credentialFromInput(input.authType, input.credential);
    const change = { authType: input.authType, authHeaderName, credential };
    const { workspaceId, userId } = input;
    const scope = { workspaceId, userId };
    const now = this.#clock.now();

    // The version is part of the sealed binding, so it must be read before sealing.
    const latestBefore = await this.#transaction.asWorkspace(scope, async (repositories) => {
      const upstream = await repositories.upstreams.findById(workspaceId, upstreamId);
      if (upstream === null) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      // Checked on this read copy, so nothing is sealed for a change the entity refuses.
      upstream.changeAuth(change, userId, now);
      return repositories.credentials.latestFor(upstreamId);
    });

    const sealed =
      credential === null
        ? null
        : await sealCredential(this.#sealer, credential, {
            workspaceId,
            upstreamId,
            version: CredentialVersion.nextNumber(latestBefore),
            now,
          });

    return this.#transaction.asWorkspace(scope, async (repositories) => {
      const upstream = await repositories.upstreams.findForUpdate(workspaceId, upstreamId);
      if (upstream === null) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      const latest = await repositories.credentials.latestFor(upstreamId);
      if (latest?.version !== latestBefore?.version) {
        throw UpstreamsErrors.versionConflict();
      }
      const changedFields = ["credential"];
      if (change.authType !== upstream.authType) changedFields.push("authType");
      if (change.authHeaderName?.value !== upstream.authHeaderName?.value) {
        changedFields.push("authHeaderName");
      }
      upstream.changeAuth(change, userId, now);
      await repositories.credentials.retireCurrent(upstreamId);
      if (sealed !== null) {
        await repositories.credentials.insert(sealed);
      }
      await repositories.upstreams.update(upstream);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.UPSTREAM_CHANGED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.CREDENTIAL_ROTATED,
        entityType: ConfigChangeEntityTypes.UPSTREAM,
        entityId: upstream.id.value,
        entityNameAtEvent: upstream.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields,
        summary: "Upstream credential rotated.",
        occurredAt: now,
        configVersion,
      });
      return toUpstreamSummary(upstream, sealed?.metadata ?? null);
    });
  }
}
