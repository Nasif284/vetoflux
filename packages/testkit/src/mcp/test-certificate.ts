import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface ITestCertificate {
  key: string;
  cert: string;
}

/** A self-signed certificate made with the openssl CLI for one run, so no key is committed. */
export function createTestCertificate(dnsNames: readonly string[]): ITestCertificate {
  const folder = mkdtempSync(join(tmpdir(), "vetoflux-tls-"));
  const keyPath = join(folder, "key");
  const certPath = join(folder, "cert");
  const names = dnsNames.map((name) => `DNS:${name}`).join(",");
  try {
    execFileSync(
      "openssl",
      [
        ...["req", "-x509", "-nodes", "-days", "2", "-subj", "/CN=vetoflux test"],
        ...["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"],
        ...["-addext", `subjectAltName=${names}`, "-keyout", keyPath, "-out", certPath],
      ],
      { stdio: "pipe" },
    );
    return { key: readFileSync(keyPath, "utf8"), cert: readFileSync(certPath, "utf8") };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
