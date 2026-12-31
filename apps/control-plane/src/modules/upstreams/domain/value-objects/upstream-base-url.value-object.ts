import { ErrorRules } from "@vetoflux/errors";
import { isPublicAddress } from "@vetoflux/mcp-transport/address-classifier";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const MAX_LENGTH = 2048;
// eslint-disable-next-line no-control-regex -- control characters are exactly what it refuses
const UNSAFE_CHARACTERS = /[\s\\\u0000-\u001f\u007f]/;

const IPV4_LITERAL = /^\d+(?:\.\d+){3}$/;

// Special-use names that resolve to the machine itself or to cloud metadata services.
const REFUSED_NAME_SUFFIXES = ["localhost", "internal"];

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (REFUSED_NAME_SUFFIXES.some((name) => host === name || host.endsWith(`.${name}`))) {
    return true;
  }
  if (host.startsWith("[") && host.endsWith("]")) {
    return !isPublicAddress(host.slice(1, -1));
  }
  return IPV4_LITERAL.test(host) && !isPublicAddress(host);
}

/** The https base URL of an upstream; a save-time check only, S1 guards again at connect time. */
export class UpstreamBaseUrl {
  readonly value: string;
  readonly #origin: string;

  private constructor(value: string, origin: string) {
    this.value = value;
    this.#origin = origin;
  }

  static create(raw: string): UpstreamBaseUrl {
    if (raw.length > MAX_LENGTH) {
      throw UpstreamsErrors.baseUrlInvalid(ErrorRules.LENGTH);
    }
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw UpstreamsErrors.baseUrlInvalid(ErrorRules.FORMAT);
    }
    // Security: URL drops tabs and newlines and reads \ as /; another parser would not.
    if (UNSAFE_CHARACTERS.test(raw)) {
      throw UpstreamsErrors.baseUrlInvalid(ErrorRules.NOT_ALLOWED);
    }
    if (url.protocol !== "https:") {
      throw UpstreamsErrors.baseUrlInvalid(ErrorRules.HTTPS_ONLY);
    }
    // Security: a password in the URL would be stored in plain text, outside the envelope.
    // `#` and `?` are checked in the raw text because URL drops an empty fragment or query.
    if (url.username !== "" || url.password !== "" || raw.includes("#") || raw.includes("?")) {
      throw UpstreamsErrors.baseUrlInvalid(ErrorRules.NOT_ALLOWED);
    }
    // Security: refuse loopback, private, link-local and metadata hosts (SSRF), see spec §3.5.
    if (isPrivateHost(url.hostname)) {
      throw UpstreamsErrors.baseUrlInvalid(ErrorRules.PRIVATE_ADDRESS);
    }
    return new UpstreamBaseUrl(raw, url.origin);
  }

  origin(): string {
    return this.#origin;
  }

  equals(other: UpstreamBaseUrl): boolean {
    return this.value === other.value;
  }
}
