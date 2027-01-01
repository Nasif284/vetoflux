import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { credentials, type ChannelCredentials } from "@grpc/grpc-js";
import { ConfigError } from "@vetoflux/config";
import type { IPolicyEngineTlsFiles } from "../../../../../shared/infrastructure/config/control-plane-config.ts";

const CA = "POLICY_ENGINE_CA_FILE";
const CERTIFICATE = "POLICY_ENGINE_CERTIFICATE_FILE";
const PRIVATE_KEY = "POLICY_ENGINE_PRIVATE_KEY_FILE";

/** Reads the files once; throws a ConfigError when one cannot be used. Null means no TLS. */
export function policyEngineCredentials(files: IPolicyEngineTlsFiles | null): ChannelCredentials {
  if (files === null) {
    return credentials.createInsecure();
  }
  const ca = certificateIn(CA, files.ca);
  const certificate = certificateIn(CERTIFICATE, files.certificate);
  const privateKey = contentOf(PRIVATE_KEY, files.privateKey);
  try {
    return credentials.createSsl(ca, privateKey, certificate);
  } catch {
    throw unusable(PRIVATE_KEY, `must be a PEM private key that belongs to ${CERTIFICATE}`);
  }
}

function certificateIn(variable: string, path: string): Buffer {
  const content = contentOf(variable, path);
  try {
    new X509Certificate(content);
  } catch {
    throw unusable(variable, "must be a PEM certificate");
  }
  return content;
}

function contentOf(variable: string, path: string): Buffer {
  try {
    return readFileSync(path);
  } catch {
    throw unusable(variable, "must be a file that can be read");
  }
}

// Security: names the variable only and drops the cause, which could hold part of a file.
function unusable(variable: string, rule: string): ConfigError {
  return new ConfigError([{ variable, rule }]);
}
