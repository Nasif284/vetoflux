import { CredentialVersion } from "../../../domain/entities/credential-version.entity.ts";

// Security: only the metadata columns; s4_app cannot SELECT the ciphertext, nonce or wrapped DEK.
export const CREDENTIAL_METADATA_SELECT = {
  credentialVersion: true,
  credentialHint: true,
  kekId: true,
  isCurrent: true,
  createdAt: true,
} as const;

export interface ICredentialMetadataRow {
  credentialVersion: number;
  credentialHint: string;
  kekId: string;
  isCurrent: boolean;
  createdAt: Date;
}

export const CredentialVersionMapper = {
  toDomain(row: ICredentialMetadataRow): CredentialVersion {
    return CredentialVersion.restore({
      version: row.credentialVersion,
      hint: row.credentialHint,
      kekId: row.kekId,
      isCurrent: row.isCurrent,
      createdAt: row.createdAt,
    });
  },
};
