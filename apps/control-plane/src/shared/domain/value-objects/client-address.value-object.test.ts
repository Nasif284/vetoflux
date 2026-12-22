import { describe, expect, it } from "vitest";
import { ClientAddress, UNKNOWN_CLIENT_ADDRESS } from "./client-address.value-object.ts";

describe("ClientAddress", () => {
  it("uses the word unknown for the shared bucket", () => {
    expect(UNKNOWN_CLIENT_ADDRESS).toBe("unknown");
  });

  it("maps a missing or unparsable address to the one shared unknown bucket", () => {
    const unusable: (string | null)[] = [
      null,
      "",
      " ",
      "\t\n",
      "not-an-ip",
      "1.2.3",
      "1.2.3.4.5",
      "256.1.1.1",
      "1.2.3.04",
      "010.1.1.1",
      "-1.2.3.4",
      "2001:db8:::1",
      "1:2:3:4:5:6:7:8:9",
      "2001:db8::1::2",
      "12345::1",
      "g::1",
      "fe80::1%eth0",
      "203.0.113.7:443",
      "[2001:db8::1]:443",
      "::ffff:256.0.0.1",
    ];
    for (const raw of unusable) {
      expect(ClientAddress.create(raw).value).toBe(UNKNOWN_CLIENT_ADDRESS);
    }
  });

  it("never throws, whatever it is given", () => {
    expect(() => ClientAddress.create("\u0000\uffff".repeat(1000))).not.toThrow();
  });

  it("keeps an IPv4 address as it is", () => {
    expect(ClientAddress.create("203.0.113.7").value).toBe("203.0.113.7");
    expect(ClientAddress.create("0.0.0.0").value).toBe("0.0.0.0");
    expect(ClientAddress.create("255.255.255.255").value).toBe("255.255.255.255");
  });

  it("turns a full IPv6 address into its /64 in lowercase without leading zeros", () => {
    expect(ClientAddress.create("2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd").value).toBe(
      "2001:db8:1:2::/64",
    );
  });

  it("turns a compressed IPv6 address into its /64", () => {
    expect(ClientAddress.create("2001:db8::1").value).toBe("2001:db8:0:0::/64");
    expect(ClientAddress.create("::1").value).toBe("0:0:0:0::/64");
  });

  it("reads an IPv6 address in any case", () => {
    expect(ClientAddress.create("2001:DB8::ABCD").value).toBe("2001:db8:0:0::/64");
  });

  it("gives two addresses in the same /64 the same value", () => {
    const a = ClientAddress.create("2001:db8:1:2::1");
    const b = ClientAddress.create("2001:db8:1:2:ffff:ffff:ffff:ffff");
    expect(a.value).toBe(b.value);
  });

  it("gives addresses in different /64s different values", () => {
    const a = ClientAddress.create("2001:db8:1:2::1");
    const b = ClientAddress.create("2001:db8:1:3::1");
    expect(a.value).not.toBe(b.value);
  });

  it("treats an IPv4-mapped IPv6 address as its IPv4 address", () => {
    expect(ClientAddress.create("::ffff:203.0.113.7").value).toBe("203.0.113.7");
    expect(ClientAddress.create("::FFFF:203.0.113.7").value).toBe("203.0.113.7");
  });
});
