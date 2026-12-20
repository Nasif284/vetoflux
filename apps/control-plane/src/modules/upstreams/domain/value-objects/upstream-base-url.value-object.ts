import { ErrorRules } from "@vetoflux/errors";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const MAX_LENGTH = 2048;

// [first octet, second octet low, second octet high] for each refused IPv4 range.
const PRIVATE_IPV4_RANGES: readonly (readonly [number, number, number])[] = [
  [0, 0, 255], // 0.0.0.0/8, unspecified
  [10, 0, 255], // 10/8, private
  [100, 64, 127], // 100.64/10, CGNAT
  [127, 0, 255], // 127/8, loopback
  [169, 254, 254], // 169.254/16, link-local and cloud metadata
  [172, 16, 31], // 172.16/12, private
  [192, 168, 168], // 192.168/16, private
];

function isPrivateIpv4(octets: readonly number[]): boolean {
  const [first = -1, second = -1] = octets;
  return PRIVATE_IPV4_RANGES.some(
    ([rangeFirst, low, high]) => first === rangeFirst && second >= low && second <= high,
  );
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) {
    return null;
  }
  const octets = parts.map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

const HEX_GROUP = /^[0-9a-f]{1,4}$/i;

// Expands an IPv6 literal (no brackets) into its eight 16-bit groups; null when unreadable.
function parseIpv6(host: string): number[] | null {
  let text = host;
  const lastColon = text.lastIndexOf(":");
  const dotted = parseIpv4(text.slice(lastColon + 1));
  if (dotted !== null) {
    // A dotted IPv4 tail (::ffff:1.2.3.4) stands for the last two groups.
    const [a = 0, b = 0, c = 0, d = 0] = dotted;
    const tail = `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    text = text.slice(0, lastColon + 1) + tail;
  }
  const halves = text.split("::");
  if (halves.length > 2) {
    return null;
  }
  const toGroups = (part: string | undefined): string[] =>
    part === undefined || part === "" ? [] : part.split(":");
  const head = toGroups(halves[0]);
  const rest = toGroups(halves[1]);
  if (![...head, ...rest].every((group) => HEX_GROUP.test(group))) {
    return null;
  }
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }
  const zeros = new Array<string>(halves.length === 1 ? 0 : missing).fill("0");
  return [...head, ...zeros, ...rest].map((group) => Number.parseInt(group, 16));
}

function isPrivateIpv6(groups: readonly number[]): boolean {
  const [first = 0] = groups;
  const allZeroBeforeLast = groups.slice(0, 7).every((group) => group === 0);
  if (allZeroBeforeLast && (groups[7] === 0 || groups[7] === 1)) {
    return true; // :: unspecified, ::1 loopback
  }
  if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80) {
    return true; // fc00::/7 unique-local, fe80::/10 link-local
  }
  const isIpv4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (isIpv4Mapped) {
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    return isPrivateIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
  }
  return false;
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) {
    return true;
  }
  if (host.startsWith("[") && host.endsWith("]")) {
    const groups = parseIpv6(host.slice(1, -1));
    // An IPv6 literal we cannot read is refused rather than trusted.
    return groups === null || isPrivateIpv6(groups);
  }
  const octets = parseIpv4(host);
  return octets !== null && isPrivateIpv4(octets);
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
