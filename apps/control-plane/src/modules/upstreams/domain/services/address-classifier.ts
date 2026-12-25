type Ipv4Range = readonly [network: string, prefixLength: number];

const REFUSED_IPV4_RANGES: readonly Ipv4Range[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  // Security: a public address that reaches Azure's platform services from inside Azure.
  ["168.63.129.16", 32],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

// A leading zero is refused: some parsers read 010 as octal 8, others as 10.
const IPV4_OCTET = /^(?:0|[1-9]\d{0,2})$/;
const IPV6_GROUP = /^[0-9a-f]{1,4}$/i;
const IPV6_GROUP_COUNT = 8;

function toUint32(octets: readonly number[]): number {
  const [a = 0, b = 0, c = 0, d = 0] = octets;
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

const REFUSED_IPV4_MASKS = REFUSED_IPV4_RANGES.map(([network, prefixLength]) => ({
  network: toUint32(network.split(".").map(Number)),
  mask: (0xffffffff << (32 - prefixLength)) >>> 0,
}));

function parseIpv4(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((part) => IPV4_OCTET.test(part))) {
    return null;
  }
  const octets = parts.map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

function isPublicIpv4(octets: readonly number[]): boolean {
  const address = toUint32(octets);
  return !REFUSED_IPV4_MASKS.some(({ network, mask }) => (address & mask) >>> 0 === network);
}

// Rewrites a dotted tail such as ::ffff:1.2.3.4 as two hex groups.
function withHexTail(text: string): string {
  const tailStart = text.lastIndexOf(":") + 1;
  const octets = parseIpv4(text.slice(tailStart));
  if (octets === null) {
    return text;
  }
  const [a = 0, b = 0, c = 0, d = 0] = octets;
  const tail = `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  return text.slice(0, tailStart) + tail;
}

function splitGroups(part: string | undefined): string[] {
  return part === undefined || part === "" ? [] : part.split(":");
}

function parseIpv6(text: string): number[] | null {
  const halves = withHexTail(text).split("::");
  if (halves.length > 2) {
    return null;
  }
  const head = splitGroups(halves[0]);
  const tail = splitGroups(halves[1]);
  if (![...head, ...tail].every((group) => IPV6_GROUP.test(group))) {
    return null;
  }
  const missing = IPV6_GROUP_COUNT - head.length - tail.length;
  const isCompressed = halves.length === 2;
  if (isCompressed ? missing < 1 : missing !== 0) {
    return null;
  }
  const zeros = new Array<string>(missing).fill("0");
  return [...head, ...zeros, ...tail].map((group) => Number.parseInt(group, 16));
}

function embeddedIpv4(groups: readonly number[]): number[] | null {
  const [first = 0, second = 0, , , , sixth = 0, high = 0, low = 0] = groups;
  const isZero = (from: number, to: number) => groups.slice(from, to).every((group) => group === 0);
  const isMapped = isZero(0, 5) && sixth === 0xffff;
  const isNat64 = first === 0x64 && second === 0xff9b && isZero(2, 6);
  return isMapped || isNat64 ? [high >> 8, high & 0xff, low >> 8, low & 0xff] : null;
}

function isPublicIpv6(groups: readonly number[]): boolean {
  const embedded = embeddedIpv4(groups);
  if (embedded !== null) {
    return isPublicIpv4(embedded);
  }
  const [first = 0, second = 0] = groups;
  const isGlobalUnicast = (first & 0xe000) === 0x2000;
  const isIetfProtocol = first === 0x2001 && second < 0x200;
  const isDocumentation =
    (first === 0x2001 && second === 0xdb8) || (first === 0x3fff && second < 0x1000);
  const is6to4 = first === 0x2002;
  return isGlobalUnicast && !isIetfProtocol && !isDocumentation && !is6to4;
}

/** True only for an address on the public internet; text that is not an IP address is false. */
export function isPublicAddress(ip: string): boolean {
  if (ip.includes(":")) {
    const groups = parseIpv6(ip);
    return groups !== null && isPublicIpv6(groups);
  }
  const octets = parseIpv4(ip);
  return octets !== null && isPublicIpv4(octets);
}
