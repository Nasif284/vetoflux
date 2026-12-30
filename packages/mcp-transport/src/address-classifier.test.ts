import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./address-classifier.ts";

const HOST_MAX = "ffff:ffff:ffff:ffff:ffff:ffff";

// First and last address of every refused IPv4 range (spec §3.3).
const REFUSED_IPV4 = [
  ["0.0.0.0", "0.255.255.255"],
  ["10.0.0.0", "10.255.255.255"],
  ["100.64.0.0", "100.127.255.255"],
  ["127.0.0.0", "127.255.255.255"],
  ["168.63.129.16", "168.63.129.16"],
  ["169.254.0.0", "169.254.255.255"],
  ["172.16.0.0", "172.31.255.255"],
  ["192.0.0.0", "192.0.0.255"],
  ["192.0.2.0", "192.0.2.255"],
  ["192.88.99.0", "192.88.99.255"],
  ["192.168.0.0", "192.168.255.255"],
  ["198.18.0.0", "198.19.255.255"],
  ["198.51.100.0", "198.51.100.255"],
  ["203.0.113.0", "203.0.113.255"],
  ["224.0.0.0", "239.255.255.255"],
  ["240.0.0.0", "255.255.255.255"],
].flat();

const PUBLIC_IPV4_NEIGHBOURS = [
  "1.0.0.0",
  "9.255.255.255",
  "11.0.0.0",
  "100.63.255.255",
  "100.128.0.0",
  "126.255.255.255",
  "128.0.0.0",
  "168.63.129.15",
  "168.63.129.17",
  "169.253.255.255",
  "169.255.0.0",
  "172.15.255.255",
  "172.32.0.0",
  "191.255.255.255",
  "192.0.1.0",
  "192.0.1.255",
  "192.0.3.0",
  "192.88.98.255",
  "192.88.100.0",
  "192.167.255.255",
  "192.169.0.0",
  "198.17.255.255",
  "198.20.0.0",
  "198.51.99.255",
  "198.51.101.0",
  "203.0.112.255",
  "203.0.114.0",
  "223.255.255.255",
];

const REFUSED_IPV6 = [
  "::",
  "::1",
  "0:0:0:0:0:0:0:1",
  "::8.8.8.8",
  "::ffff:0:808:808",
  "64:ff9b:1::808:808",
  "100::1",
  `1fff:ffff:${HOST_MAX}`,
  "4000::",
  "5f00::1",
  "fc00::",
  "FC00::1",
  `fdff:ffff:${HOST_MAX}`,
  "fe80::",
  "fec0::1",
  "ff00::",
  "ff02::1",
  "2001::",
  `2001:1ff:${HOST_MAX}`,
  "2001:db8::",
  "2001:0DB8:0000:0000:0000:0000:0000:0001",
  `2001:db8:${HOST_MAX}`,
  "3fff::",
  `3fff:fff:${HOST_MAX}`,
  "2002::",
  "2002:0a00:0001::1",
  `2002:ffff:${HOST_MAX}`,
];

const PUBLIC_IPV6 = [
  "2000::",
  `2000:ffff:${HOST_MAX}`,
  "2001:200::",
  `2001:db7:${HOST_MAX}`,
  "2001:db9::",
  `2001:ffff:${HOST_MAX}`,
  "2003::",
  "2606:4700::1111",
  "2606:4700:0:0:0:0:0:1111",
  "3ffe:ffff::1",
  "3fff:1000::",
];

// IPv4 carried inside IPv6: mapped (::ffff:0:0/96) and NAT64 (64:ff9b::/96).
const EMBEDDED_PRIVATE = [
  "::ffff:10.0.0.1",
  "::ffff:a00:1",
  "::ffff:127.0.0.1",
  "0:0:0:0:0:ffff:7f00:1",
  "::FFFF:169.254.169.254",
  "64:ff9b::192.168.0.1",
  "64:ff9b::c0a8:1",
  "64:ff9b::a9fe:a9fe",
];

const EMBEDDED_PUBLIC = [
  "::ffff:8.8.8.8",
  "::ffff:808:808",
  "64:ff9b::8.8.8.8",
  "64:ff9b::808:808",
];

const UNPARSEABLE = [
  "",
  "example.com",
  "1.2.3",
  "1.2.3.4.5",
  "256.1.1.1",
  // A leading zero is ambiguous: some parsers read octal.
  "010.0.0.1",
  "0x8.8.8.8",
  "134744072",
  " 1.1.1.1",
  "1.1.1.1 ",
  "1.1.1.1\n",
  "1.1.1.1/32",
  "[::1]",
  "[2606:4700::1111]",
  "fe80::1%eth0",
  "2606:4700::1111%1",
  "1::2::3",
  "2606:4700::1::1",
  "2606:4700:::1111",
  "2606:4700::12345",
  "2606:4700::g",
  "2606:4700:0:0:0:0:1111",
  "2606:4700:1:2:3:4:5:6:7",
  "::ffff:256.0.0.1",
  "::ffff:010.0.0.1",
];

function allowed(addresses: readonly string[]): string[] {
  return addresses.filter((ip) => isPublicAddress(ip));
}

describe("isPublicAddress", () => {
  it("isPublicAddress refuses every listed IPv4 and IPv6 range, IPv4-mapped and NAT64 forms of private addresses, and allows 1.1.1.1 and 2606:4700::1111", () => {
    expect(allowed(REFUSED_IPV4)).toEqual([]);
    expect(allowed(REFUSED_IPV6)).toEqual([]);
    expect(allowed(EMBEDDED_PRIVATE)).toEqual([]);
    expect(isPublicAddress("1.1.1.1")).toBe(true);
    expect(isPublicAddress("2606:4700::1111")).toBe(true);
  });

  it.each(UNPARSEABLE)("refuses the unparseable value %j", (value) => {
    expect(isPublicAddress(value)).toBe(false);
  });

  it("allows the public IPv4 addresses next to each refused range", () => {
    const addresses = [...PUBLIC_IPV4_NEIGHBOURS, "8.8.8.8"];
    expect(allowed(addresses)).toEqual(addresses);
  });

  it("allows global unicast IPv6 outside the refused blocks", () => {
    expect(allowed(PUBLIC_IPV6)).toEqual(PUBLIC_IPV6);
  });

  it("allows an embedded public IPv4 address in dotted and hex form", () => {
    expect(allowed(EMBEDDED_PUBLIC)).toEqual(EMBEDDED_PUBLIC);
  });
});
