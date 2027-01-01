import { writeFileSync } from "node:fs";
import process from "node:process";
import { createApp } from "../app.factory.ts";
import { buildOpenApiDocument, renderOpenApiJson } from "./openapi-document.ts";
import { loadControlPlaneConfig } from "../shared/infrastructure/config/control-plane-config.ts";

const PLACEHOLDER_ENV: Readonly<Record<string, string>> = {
  HOST: "127.0.0.1",
  PORT: "3000",
  DATABASE_URL: "postgresql://openapi:unused@127.0.0.1:9/openapi",
  DASHBOARD_ORIGIN: "http://localhost:5173",
  TRUSTED_PROXY_CIDRS: "none",
  ACCESS_TOKEN_SIGNING_KEY: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
  OAUTH_STATE_KEY: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=",
  EMAIL_PAYLOAD_KEY: "AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM=",
  AGENT_KEY_HASH_KEY: "BAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ=",
  LOCAL_KMS_KEY: "BQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU=",
  LOCAL_KMS_KEY_ID: "local-openapi",
  GOOGLE_CLIENT_ID: "openapi-placeholder",
  GOOGLE_CLIENT_SECRET: "openapi-placeholder",
  GOOGLE_REDIRECT_URI: "http://localhost:3000/api/v1/auth/google/callback",
  POLICY_ENGINE_ADDRESS: "127.0.0.1:50051",
  LOG_LEVEL: "error",
};

async function main(): Promise<void> {
  const app = await createApp(loadControlPlaneConfig(PLACEHOLDER_ENV), {
    logDestination: { write: () => undefined },
  });
  try {
    const target = new URL("../../openapi.json", import.meta.url);
    writeFileSync(target, renderOpenApiJson(buildOpenApiDocument(app)));
    process.stdout.write(`Wrote ${target.pathname}\n`);
  } finally {
    await app.close();
  }
}

await main();
