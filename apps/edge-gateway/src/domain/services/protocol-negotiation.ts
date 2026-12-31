import {
  PROTOCOL_VERSION_VALUES,
  ProtocolVersions,
  type ProtocolVersion,
} from "../enums/protocol-version.enum.ts";

const NEWEST = ProtocolVersions.V2025_06_18;

export const ProtocolNegotiation = {
  /** Null when the gateway does not speak this version. */
  supported(version: string): ProtocolVersion | null {
    return PROTOCOL_VERSION_VALUES.find((supported) => supported === version) ?? null;
  },

  /** The version asked for, or the newest one the gateway speaks. */
  versionToOffer(asked: string): ProtocolVersion {
    return ProtocolNegotiation.supported(asked) ?? NEWEST;
  },
} as const;
