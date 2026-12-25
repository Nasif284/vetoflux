import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UpstreamBaseUrl } from "./upstream-base-url.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(raw: string, rule: string): void {
  const error = thrown(() => UpstreamBaseUrl.create(raw));
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  expect(error.details).toEqual([{ field: "baseUrl", rule }]);
}

describe("UpstreamBaseUrl", () => {
  it("UpstreamBaseUrl refuses http, userinfo, fragment, query, localhost, 127.0.0.1, 10.x, 172.16.x, 192.168.x, 169.254.169.254, 100.64.x, ::1, fc00::, fe80::, 0.0.0.0 and over 2048 characters", () => {
    expectRefused("http://api.example.com", ErrorRules.HTTPS_ONLY);
    expectRefused("https://user:pw@api.example.com", ErrorRules.NOT_ALLOWED);
    expectRefused("https://api.example.com/#frag", ErrorRules.NOT_ALLOWED);
    expectRefused("https://api.example.com/?a=1", ErrorRules.NOT_ALLOWED);
    expectRefused("https://localhost/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://127.0.0.1/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://10.1.2.3/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://172.16.0.1/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://192.168.1.1/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://169.254.169.254/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://100.64.0.1/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://[::1]/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://[fc00::1]/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://[fe80::1]/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused("https://0.0.0.0/", ErrorRules.PRIVATE_ADDRESS);
    expectRefused(`https://example.com/${"a".repeat(2048)}`, ErrorRules.LENGTH);
  });

  it.each([
    ["an unparseable string", "not a url", ErrorRules.FORMAT],
    ["an empty string", "", ErrorRules.FORMAT],
    ["an ftp url", "ftp://example.com", ErrorRules.HTTPS_ONLY],
    ["a username only", "https://user@example.com", ErrorRules.NOT_ALLOWED],
    ["an empty fragment", "https://example.com/#", ErrorRules.NOT_ALLOWED],
    ["an empty query", "https://example.com/?", ErrorRules.NOT_ALLOWED],
    ["a .localhost host", "https://api.localhost/", ErrorRules.PRIVATE_ADDRESS],
    ["an upper-case LOCALHOST", "https://LOCALHOST/", ErrorRules.PRIVATE_ADDRESS],
    ["an upper-case .LocalHost host", "https://App.LocalHost/", ErrorRules.PRIVATE_ADDRESS],
    ["127.255.255.255", "https://127.255.255.255/", ErrorRules.PRIVATE_ADDRESS],
    ["0.1.2.3", "https://0.1.2.3/", ErrorRules.PRIVATE_ADDRESS],
    ["172.31.255.255", "https://172.31.255.255/", ErrorRules.PRIVATE_ADDRESS],
    ["100.127.255.255", "https://100.127.255.255/", ErrorRules.PRIVATE_ADDRESS],
    ["the IPv6 unspecified address", "https://[::]/", ErrorRules.PRIVATE_ADDRESS],
    ["an fd00 unique-local address", "https://[fd12:3456::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["an febf link-local address", "https://[febf::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv4-mapped loopback", "https://[::ffff:127.0.0.1]/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv4-mapped loopback in hex", "https://[::ffff:7f00:1]/", ErrorRules.PRIVATE_ADDRESS],
    [
      "an IPv4-mapped metadata address",
      "https://[::ffff:169.254.169.254]/",
      ErrorRules.PRIVATE_ADDRESS,
    ],
    ["localhost with a trailing dot", "https://localhost./", ErrorRules.PRIVATE_ADDRESS],
    [
      "a .localhost host with a trailing dot",
      "https://api.localhost./",
      ErrorRules.PRIVATE_ADDRESS,
    ],
    ["the GCP metadata host", "https://metadata.google.internal/", ErrorRules.PRIVATE_ADDRESS],
    ["a .internal host", "https://api.corp.internal/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv4-compatible loopback", "https://[::7f00:1]/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv4-compatible loopback, dotted", "https://[::127.0.0.1]/", ErrorRules.PRIVATE_ADDRESS],
    [
      "an IPv4-translated metadata address",
      "https://[::ffff:0:a9fe:a9fe]/",
      ErrorRules.PRIVATE_ADDRESS,
    ],
    ["a NAT64 metadata address", "https://[64:ff9b::a9fe:a9fe]/", ErrorRules.PRIVATE_ADDRESS],
    ["a local-use NAT64 address", "https://[64:ff9b:1::a]/", ErrorRules.PRIVATE_ADDRESS],
    ["a 6to4 metadata address", "https://[2002:a9fe:a9fe::]/", ErrorRules.PRIVATE_ADDRESS],
    ["an fec0 site-local address", "https://[fec0::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv6 multicast address", "https://[ff02::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["192.0.0.1 (IETF protocol assignments)", "https://192.0.0.1/", ErrorRules.PRIVATE_ADDRESS],
    ["198.18.0.1 (benchmarking)", "https://198.18.0.1/", ErrorRules.PRIVATE_ADDRESS],
    ["198.19.255.255 (benchmarking)", "https://198.19.255.255/", ErrorRules.PRIVATE_ADDRESS],
    ["224.0.0.1 (multicast)", "https://224.0.0.1/", ErrorRules.PRIVATE_ADDRESS],
    ["239.255.255.255 (multicast)", "https://239.255.255.255/", ErrorRules.PRIVATE_ADDRESS],
    ["240.0.0.1 (reserved)", "https://240.0.0.1/", ErrorRules.PRIVATE_ADDRESS],
    ["the broadcast address", "https://255.255.255.255/", ErrorRules.PRIVATE_ADDRESS],
    ["192.0.2.1 (documentation)", "https://192.0.2.1/", ErrorRules.PRIVATE_ADDRESS],
    ["192.88.99.1 (6to4 relay)", "https://192.88.99.1/", ErrorRules.PRIVATE_ADDRESS],
    ["198.51.100.1 (documentation)", "https://198.51.100.1/", ErrorRules.PRIVATE_ADDRESS],
    ["203.0.113.1 (documentation)", "https://203.0.113.1/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv6 documentation address", "https://[2001:db8::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["a Teredo address", "https://[2001::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["a 6to4 address of a public IPv4", "https://[2002:808:808::]/", ErrorRules.PRIVATE_ADDRESS],
    ["an IPv6 address outside 2000::/3", "https://[4000::1]/", ErrorRules.PRIVATE_ADDRESS],
    ["127.0.0.1 written as one number", "https://2130706433/", ErrorRules.PRIVATE_ADDRESS],
    ["a tab inside the host", "https://ex\tample.com/", ErrorRules.NOT_ALLOWED],
    ["a newline after the host", "https://example.com\n/", ErrorRules.NOT_ALLOWED],
    ["a backslash before an @", "https://example.com\\@127.0.0.1/", ErrorRules.NOT_ALLOWED],
    ["a space in the path", "https://example.com/a b", ErrorRules.NOT_ALLOWED],
  ])("UpstreamBaseUrl refuses %s", (_label, raw, rule) => {
    expectRefused(raw, rule);
  });

  it("UpstreamBaseUrl accepts exactly 2048 characters", () => {
    const prefix = "https://example.com/";
    const raw = `${prefix}${"a".repeat(2048 - prefix.length)}`;
    expect(raw.length).toBe(2048);
    expect(UpstreamBaseUrl.create(raw).value).toBe(raw);
  });

  it.each([
    "https://api.example.com",
    "https://mcp.example.com/v1/mcp",
    "https://8.8.8.8/x",
    "https://example.com:8443/",
    "https://172.32.0.1/",
    "https://100.128.0.1/",
    "https://[2606:4700::1111]/",
    "https://[::ffff:8.8.8.8]/",
    "https://198.20.0.1/",
    "https://192.0.1.1/",
    "https://223.255.255.255/",
    "https://internal.example.com/",
  ])("UpstreamBaseUrl accepts %s and keeps it as given", (raw) => {
    expect(UpstreamBaseUrl.create(raw).value).toBe(raw);
  });

  it("UpstreamBaseUrl origin returns scheme, host and port only", () => {
    expect(UpstreamBaseUrl.create("https://mcp.example.com/v1/mcp").origin()).toBe(
      "https://mcp.example.com",
    );
    expect(UpstreamBaseUrl.create("https://example.com:8443/x").origin()).toBe(
      "https://example.com:8443",
    );
  });

  it("UpstreamBaseUrl equals compares the value", () => {
    const a = UpstreamBaseUrl.create("https://example.com/a");
    expect(a.equals(UpstreamBaseUrl.create("https://example.com/a"))).toBe(true);
    expect(a.equals(UpstreamBaseUrl.create("https://example.com/b"))).toBe(false);
  });
});
