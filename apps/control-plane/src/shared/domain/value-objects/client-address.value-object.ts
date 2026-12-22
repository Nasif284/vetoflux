export const UNKNOWN_CLIENT_ADDRESS = "unknown";

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV4_MAPPED_PREFIX = "::ffff:";
const HEXTET_PATTERN = /^[0-9a-f]{1,4}$/;
const IPV6_GROUPS = 8;
const PREFIX_64_GROUPS = 4;

function parseIpv4(raw: string): string | null {
  const match = IPV4_PATTERN.exec(raw);
  if (match === null) {
    return null;
  }
  const octets = match.slice(1);
  // Leading zeros are refused: "010" reads as octal in some parsers, so it is ambiguous.
  const valid = octets.every(
    (octet) => (octet === "0" || !octet.startsWith("0")) && Number(octet) <= 255,
  );
  return valid ? raw : null;
}

function splitGroups(part: string): string[] | null {
  if (part === "") {
    return [];
  }
  const groups = part.split(":");
  return groups.every((group) => HEXTET_PATTERN.test(group)) ? groups : null;
}

function parseIpv6Groups(raw: string): string[] | null {
  const halves = raw.split("::");
  if (halves.length > 2) {
    return null;
  }
  const head = splitGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? splitGroups(halves[1] ?? "") : [];
  if (head === null || tail === null) {
    return null;
  }
  if (halves.length === 1) {
    return head.length === IPV6_GROUPS ? head : null;
  }
  const missing = IPV6_GROUPS - head.length - tail.length;
  if (missing < 1) {
    return null;
  }
  return [...head, ...Array<string>(missing).fill("0"), ...tail];
}

function prefix64(raw: string): string | null {
  const lower = raw.toLowerCase();
  if (lower.startsWith(IPV4_MAPPED_PREFIX)) {
    return parseIpv4(lower.slice(IPV4_MAPPED_PREFIX.length));
  }
  const groups = parseIpv6Groups(lower);
  if (groups === null) {
    return null;
  }
  const network = groups
    .slice(0, PREFIX_64_GROUPS)
    .map((group) => parseInt(group, 16).toString(16));
  return `${network.join(":")}::/64`;
}

export class ClientAddress {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  // Security: limits count per IPv6 /64 (one site); an unreadable address shares one bucket.
  static create(raw: string | null): ClientAddress {
    if (raw === null) {
      return new ClientAddress(UNKNOWN_CLIENT_ADDRESS);
    }
    const value = parseIpv4(raw) ?? prefix64(raw);
    return new ClientAddress(value ?? UNKNOWN_CLIENT_ADDRESS);
  }
}
