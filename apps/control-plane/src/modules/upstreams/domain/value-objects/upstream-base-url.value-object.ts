import { ErrorRules } from "@vetoflux/errors";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const MAX_LENGTH = 2048;
// eslint-disable-next-line no-control-regex -- control characters are exactly what it refuses
const UNSAFE_CHARACTERS = /[\s\\\u0000-\u001f\u007f]/;

// [network, prefix length] for each refused IPv4 range, as dotted text for review.
const REFUSED_IPV4_CIDRS: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8], // unspecified
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local and cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, and the 255.255.255.255 broadcast
];

function toUint32(octets: readonly number[]): number {
  const [a = 0, b = 0, c = 0, d = 0] = octets;
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

const REFUSED_IPV4_MASKS = REFUSED_IPV4_CIDRS.map(([network, length]) => {
  const mask = length === 0 ? 0 : (0xffffffff << (32 - length)) >>> 0;
  return { network: toUint32(network.split(".").map(Number)), mask };
});

function isPrivateIpv4(octets: readonly number[]): boolean {
  const address = toUint32(octets);
  return REFUSED_IPV4_MASKS.some(({ network, mask }) => (address & mask) >>> 0 === network);
}

function ipv4FromGroups(high: number, low: number): number[] {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff];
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

function allZero(groups: readonly number[]): boolean {
  return groups.every((group) => group === 0);
}

function isPrivateIpv6(groups: readonly number[]): boolean {
  const [first = 0, second = 0, third = 0] = groups;
  const high = groups[6] ?? 0;
  const low = groups[7] ?? 0;
  if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80) {
    return true; // fc00::/7 unique-local, fe80::/10 link-local
  }
  if ((first & 0xffc0) === 0xfec0 || (first & 0xff00) === 0xff00) {
    return true; // fec0::/10 site-local, ff00::/8 multicast
  }
  if (first === 0x64 && second === 0xff9b && third === 1) {
    return true; // 64:ff9b:1::/48, local-use NAT64: where the IPv4 sits is the network's choice
  }
  // Security: ::/96, ::ffff:0:0/96, ::ffff:0:0:0/96, 64:ff9b::/96 and 2002::/16 carry an IPv4.
  const prefix = groups.slice(0, 6);
  const embedsInLast32 =
    allZero(prefix) ||
    (allZero(groups.slice(0, 5)) && groups[5] === 0xffff) ||
    (allZero(groups.slice(0, 4)) && groups[4] === 0xffff && groups[5] === 0) ||
    (first === 0x64 && second === 0xff9b && allZero(groups.slice(2, 6)));
  if (embedsInLast32) {
    return isPrivateIpv4(ipv4FromGroups(high, low));
  }
  if (first === 0x2002) {
    return isPrivateIpv4(ipv4FromGroups(second, third));
  }
  return false;
}

// Special-use names that resolve to the machine itself or to cloud metadata services.
const REFUSED_NAME_SUFFIXES = ["localhost", "internal"];

function isPrivateHost(hostname: string): boolean {
  // A trailing dot names the same host (localhost. is localhost).
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (REFUSED_NAME_SUFFIXES.some((name) => host === name || host.endsWith(`.${name}`))) {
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
