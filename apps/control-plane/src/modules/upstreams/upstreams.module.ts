import { Module } from "@nestjs/common";
import { LocalKeyEncryptionKey } from "@vetoflux/crypto";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { CredentialSealer } from "./application/ports/services/credential-sealer.port.ts";
import type { IdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { UpstreamsTransaction } from "./application/ports/services/upstreams-transaction.port.ts";
import {
  ADD_UPSTREAM,
  type AddUpstream,
} from "./application/ports/use-cases/add-upstream.use-case.port.ts";
import {
  ARCHIVE_UPSTREAM,
  type ArchiveUpstream,
} from "./application/ports/use-cases/archive-upstream.use-case.port.ts";
import {
  GET_UPSTREAM,
  type GetUpstream,
} from "./application/ports/use-cases/get-upstream.use-case.port.ts";
import {
  LIST_UPSTREAMS,
  type ListUpstreams,
} from "./application/ports/use-cases/list-upstreams.use-case.port.ts";
import {
  ROTATE_UPSTREAM_CREDENTIAL,
  type RotateUpstreamCredential,
} from "./application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import {
  UPDATE_UPSTREAM,
  type UpdateUpstream,
} from "./application/ports/use-cases/update-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./application/use-cases/add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "./application/use-cases/archive-upstream.use-case.ts";
import { GetUpstreamUseCase } from "./application/use-cases/get-upstream.use-case.ts";
import { ListUpstreamsUseCase } from "./application/use-cases/list-upstreams.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "./application/use-cases/rotate-upstream-credential.use-case.ts";
import { UpdateUpstreamUseCase } from "./application/use-cases/update-upstream.use-case.ts";
import { EnvelopeCredentialSealer } from "./infrastructure/services/crypto/envelope-credential-sealer.ts";
import { PrismaUpstreamsTransaction } from "./infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import { UpstreamCredentialsController } from "./interface/http/controllers/upstream-credentials.controller.ts";
import { UpstreamsController } from "./interface/http/controllers/upstreams.controller.ts";

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const CREDENTIAL_SEALER = Symbol("CredentialSealer");
const UPSTREAMS_TRANSACTION = Symbol("UpstreamsTransaction");

@Module({
  controllers: [UpstreamsController, UpstreamCredentialsController],
  providers: [
    { provide: CLOCK, useFactory: (): Clock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IdGenerator => new UuidV7IdGenerator() },
    {
      provide: CREDENTIAL_SEALER,
      // Security: the local KEK stands in for KMS; its id starts with `local-` on every row.
      useFactory: (config: ControlPlaneConfig): CredentialSealer =>
        new EnvelopeCredentialSealer(
          new LocalKeyEncryptionKey(config.LOCAL_KMS_KEY_ID, keyBytes(config, "LOCAL_KMS_KEY")),
        ),
      inject: [CONFIG],
    },
    {
      provide: UPSTREAMS_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IdGenerator): UpstreamsTransaction =>
        new PrismaUpstreamsTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: ADD_UPSTREAM,
      useFactory: (
        transaction: UpstreamsTransaction,
        sealer: CredentialSealer,
        ids: IdGenerator,
        clock: Clock,
      ): AddUpstream => new AddUpstreamUseCase({ transaction, sealer, ids, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, ID_GENERATOR, CLOCK],
    },
    {
      provide: LIST_UPSTREAMS,
      useFactory: (transaction: UpstreamsTransaction): ListUpstreams =>
        new ListUpstreamsUseCase({ transaction }),
      inject: [UPSTREAMS_TRANSACTION],
    },
    {
      provide: GET_UPSTREAM,
      useFactory: (transaction: UpstreamsTransaction): GetUpstream =>
        new GetUpstreamUseCase({ transaction }),
      inject: [UPSTREAMS_TRANSACTION],
    },
    {
      provide: UPDATE_UPSTREAM,
      useFactory: (
        transaction: UpstreamsTransaction,
        sealer: CredentialSealer,
        clock: Clock,
      ): UpdateUpstream => new UpdateUpstreamUseCase({ transaction, sealer, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, CLOCK],
    },
    {
      provide: ARCHIVE_UPSTREAM,
      useFactory: (transaction: UpstreamsTransaction, clock: Clock): ArchiveUpstream =>
        new ArchiveUpstreamUseCase({ transaction, clock }),
      inject: [UPSTREAMS_TRANSACTION, CLOCK],
    },
    {
      provide: ROTATE_UPSTREAM_CREDENTIAL,
      useFactory: (
        transaction: UpstreamsTransaction,
        sealer: CredentialSealer,
        clock: Clock,
      ): RotateUpstreamCredential =>
        new RotateUpstreamCredentialUseCase({ transaction, sealer, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, CLOCK],
    },
  ],
})
export class UpstreamsModule {}
