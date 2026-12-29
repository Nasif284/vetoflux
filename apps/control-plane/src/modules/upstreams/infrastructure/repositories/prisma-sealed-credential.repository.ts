import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ICurrentSealedCredential,
  ISealedCredentialRepository,
} from "../../application/ports/repositories/sealed-credential.repository.port.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";

interface ISealedCredentialRow {
  version: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export class PrismaSealedCredentialRepository implements ISealedCredentialRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async currentFor(upstreamId: UpstreamId): Promise<ICurrentSealedCredential | null> {
    // Security: s4_app cannot SELECT these columns; the function returns one current credential.
    const rows = await this.#tx.$queryRaw<ISealedCredentialRow[]>`
      SELECT credential_version AS version, ciphertext, nonce, wrapped_dek AS "wrappedDek",
             kek_id AS "kekId"
      FROM upstreams_sealed_credential(${upstreamId.value}::uuid)`;
    const [row] = rows;
    if (row === undefined) {
      return null;
    }
    const { version, ...sealed } = row;
    return { version, sealed };
  }
}
