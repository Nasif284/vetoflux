import type { SignupRequest as SignupRequestRow } from "../../../../../generated/prisma/client.ts";
import { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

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
};
