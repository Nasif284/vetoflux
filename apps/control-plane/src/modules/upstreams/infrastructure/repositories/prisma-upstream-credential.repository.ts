import { isUniqueViolationOf } from "../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  NewCredentialVersion,
  UpstreamCredentialRepository,
} from "../../application/ports/repositories/upstream-credential.repository.port.ts";
import type { CredentialVersion } from "../../domain/entities/credential-version.entity.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import {
  CREDENTIAL_METADATA_SELECT,
  CredentialVersionMapper,
} from "./mappers/credential-version.mapper.ts";

const VERSION_UNIQUE_INDEX = "uq_upstream_credentials__upstream_id__credential_version";
const CURRENT_UNIQUE_INDEX = "uq_upstream_credentials__upstream_id__current";

export interface UpstreamCredentialSettings {
  newId: () => string;
}

export class PrismaUpstreamCredentialRepository implements UpstreamCredentialRepository {
  readonly #tx: TransactionClient;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: UpstreamCredentialSettings) {
    this.#tx = tx;
    this.#newId = settings.newId;
  }

  async insert(credential: NewCredentialVersion): Promise<void> {
    const { sealed, metadata } = credential;
    try {
      // Security: raw INSERT with no RETURNING; s4_app may write the secret columns, never read them.
      await this.#tx.$executeRaw`
        INSERT INTO upstream_credentials (id, workspace_id, upstream_id, credential_version,
                                          ciphertext, nonce, wrapped_dek, kek_id, is_current,
                                          credential_hint, created_by, created_at)
        VALUES (${this.#newId()}::uuid, ${credential.workspaceId.value}::uuid,
                ${credential.upstreamId.value}::uuid, ${metadata.version},
                ${sealed.ciphertext}::bytea, ${sealed.nonce}::bytea, ${sealed.wrappedDek}::bytea,
                ${sealed.kekId}, ${metadata.isCurrent}, ${metadata.hint},
                NULLIF(current_setting('app.user_id', true), '')::uuid,
                ${metadata.createdAt}::timestamptz)`;
    } catch (error) {
      // A parallel rotation stored this version, or a current row, first.
      if (
        isUniqueViolationOf(error, VERSION_UNIQUE_INDEX) ||
        isUniqueViolationOf(error, CURRENT_UNIQUE_INDEX)
      ) {
        throw UpstreamsErrors.versionConflict();
      }
      throw error;
    }
  }

  async currentFor(upstreamId: UpstreamId): Promise<CredentialVersion | null> {
    const row = await this.#tx.upstreamCredential.findFirst({
      where: { upstreamId: upstreamId.value, isCurrent: true },
      select: CREDENTIAL_METADATA_SELECT,
    });
    return row === null ? null : CredentialVersionMapper.toDomain(row);
  }

  async latestFor(upstreamId: UpstreamId): Promise<CredentialVersion | null> {
    const row = await this.#tx.upstreamCredential.findFirst({
      where: { upstreamId: upstreamId.value },
      orderBy: { credentialVersion: "desc" },
      select: CREDENTIAL_METADATA_SELECT,
    });
    return row === null ? null : CredentialVersionMapper.toDomain(row);
  }

  async retireCurrent(upstreamId: UpstreamId): Promise<void> {
    await this.#tx.upstreamCredential.updateMany({
      where: { upstreamId: upstreamId.value, isCurrent: true },
      data: { isCurrent: false },
    });
  }
}
