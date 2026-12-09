import type {
  Prisma,
  SignupRequest as SignupRequestRow,
} from "../../../../../generated/prisma/client.ts";
import { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../domain/value-objects/token-hash.value-object.ts";

export const SignupRequestMapper = {
  toDomain(row: SignupRequestRow): SignupRequest {
    try {
      return SignupRequest.restore({
        id: row.id,
        email: EmailAddress.create(row.email),
        tokenHash: TokenHash.create(row.tokenHash),
        expiresAt: row.expiresAt,
        usedAt: row.usedAt,
        requestedIp: row.requestedIp,
        createdAt: row.createdAt,
      });
    } catch (error) {
      // A stored row that breaks a domain rule is a server fault (500), not bad client input.
      throw new Error("A stored signup request row is not valid.", { cause: error });
    }
  },

  toCreateData(request: SignupRequest): Prisma.SignupRequestCreateManyInput {
    return {
      id: request.id,
      email: request.email.value,
      // Prisma wants a Uint8Array over a plain ArrayBuffer; the copy gives exactly that.
      tokenHash: new Uint8Array(request.tokenHash.toBytes()),
      expiresAt: request.expiresAt,
      usedAt: request.usedAt,
      requestedIp: request.requestedIp,
      createdAt: request.createdAt,
    };
  },
};
