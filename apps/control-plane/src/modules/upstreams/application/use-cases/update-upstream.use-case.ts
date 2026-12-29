import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import type { UpstreamSettingsPatch } from "../../domain/entities/upstream.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import {
  ConfigChangeEventTypes,
  type ConfigChangeEventType,
} from "../../domain/enums/config-change-event-type.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import { UpstreamBaseUrl } from "../../domain/value-objects/upstream-base-url.value-object.ts";
import type { UpstreamCredential } from "../../domain/value-objects/upstream-credential.value-object.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { NewCredentialVersion } from "../ports/repositories/upstream-credential.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { CredentialSealer } from "../ports/services/credential-sealer.port.ts";
import type { UpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type { CredentialInput } from "../ports/use-cases/add-upstream.use-case.port.ts";
import type {
  UpdateUpstream,
  UpdateUpstreamInput,
  UpdateUpstreamResult,
} from "../ports/use-cases/update-upstream.use-case.port.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";
import { credentialFromInput } from "./credential-from-input.ts";
import { sealCredential } from "./seal-credential.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

interface Target {
  workspaceId: WorkspaceId;
  userId: UserId;
  upstreamId: UpstreamId;
  version: number;
  now: Date;
}

interface Rekey {
  credential: UpstreamCredential;
  latestBefore: CredentialVersion | null;
  sealed: NewCredentialVersion;
}

export class UpdateUpstreamUseCase implements UpdateUpstream {
  readonly #transaction: UpstreamsTransaction;
  readonly #sealer: CredentialSealer;
  readonly #clock: Clock;

  constructor(deps: { transaction: UpstreamsTransaction; sealer: CredentialSealer; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#sealer = deps.sealer;
    this.#clock = deps.clock;
  }

  async execute(input: UpdateUpstreamInput): Promise<UpdateUpstreamResult> {
    const target: Target = {
      workspaceId: input.workspaceId,
      userId: input.userId,
      upstreamId: checkedUpstreamId(input.upstreamId),
      version: input.version,
      now: this.#clock.now(),
    };
    const settings: UpstreamSettingsPatch = {
      ...(input.baseUrl === undefined ? {} : { baseUrl: UpstreamBaseUrl.create(input.baseUrl) }),
      ...(input.transport === undefined ? {} : { transport: input.transport }),
      ...(input.status === undefined ? {} : { status: input.status }),
    };
    const rekey =
      input.credential === undefined
        ? null
        : await this.#sealNewCredential(target, settings, input.credential);
    const { workspaceId, userId, upstreamId, now } = target;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const upstream = await repositories.upstreams.findForUpdate(workspaceId, upstreamId);
      if (upstream === null) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      const patch = rekey === null ? settings : { ...settings, credential: rekey.credential };
      const { changedFields } = upstream.changeSettings(patch, target.version, userId, now);
      if (changedFields.length === 0) {
        const credential = await repositories.credentials.currentFor(upstreamId);
        return toUpstreamSummary(upstream, credential);
      }
      if (rekey !== null) {
        const latest = await repositories.credentials.latestFor(upstreamId);
        if (latest?.version !== rekey.latestBefore?.version) {
          throw UpstreamsErrors.versionConflict();
        }
        await repositories.credentials.retireCurrent(upstreamId);
        await repositories.credentials.insert(rekey.sealed);
      }
      await repositories.upstreams.update(upstream);
      // Security: a person approved the tools of the old URL, not what the new one serves.
      const clearedApprovals = changedFields.includes("baseUrl")
        ? await repositories.tools.clearApprovals(workspaceId, upstreamId, now)
        : 0;
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.UPSTREAM_CHANGED,
      );
      const record = (eventType: ConfigChangeEventType, fields: string[], summary: string) =>
        repositories.configChanges.record({
          workspaceId,
          eventType,
          entityType: ConfigChangeEntityTypes.UPSTREAM,
          entityId: upstream.id.value,
          entityNameAtEvent: upstream.name.value,
          actorUserId: userId,
          actorIp: input.ip,
          changedFields: fields,
          summary,
          occurredAt: now,
          configVersion,
        });
      const allChanges =
        clearedApprovals === 0 ? changedFields : [...changedFields, "toolApprovals"];
      await record(ConfigChangeEventTypes.UPSTREAM_UPDATED, allChanges, "Upstream updated.");
      if (rekey !== null) {
        await record(
          ConfigChangeEventTypes.CREDENTIAL_ROTATED,
          ["credential"],
          "Upstream credential rotated.",
        );
      }
      const credential = await repositories.credentials.currentFor(upstreamId);
      return toUpstreamSummary(upstream, credential);
    });
  }

  // The new version is part of the sealed binding, so it is read before sealing, outside the write.
  async #sealNewCredential(
    target: Target,
    settings: UpstreamSettingsPatch,
    input: CredentialInput,
  ): Promise<Rekey> {
    const { workspaceId, userId, upstreamId, now } = target;
    const read = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      async (repositories) => {
        const upstream = await repositories.upstreams.findById(workspaceId, upstreamId);
        if (upstream === null) {
          throw UpstreamsErrors.upstreamNotFound();
        }
        const credential = credentialFromInput(upstream.authType, input);
        if (credential === null) {
          throw UpstreamsErrors.credentialRequired();
        }
        // Checked on this read copy, so nothing is sealed for a change the entity refuses.
        upstream.changeSettings({ ...settings, credential }, target.version, userId, now);
        return { credential, latestBefore: await repositories.credentials.latestFor(upstreamId) };
      },
    );
    const sealed = await sealCredential(this.#sealer, read.credential, {
      workspaceId,
      upstreamId,
      version: CredentialVersion.nextNumber(read.latestBefore),
      now,
    });
    return { ...read, sealed };
  }
}
