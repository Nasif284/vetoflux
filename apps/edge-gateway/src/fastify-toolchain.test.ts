import Fastify from "fastify";
import { describe, expect, it } from "vitest";

describe("Fastify toolchain", () => {
  it("answers a request through Fastify without opening a port", async () => {
    const app = Fastify();
    app.get("/ping", () => ({ ok: true }));

    const response = await app.inject({ method: "GET", url: "/ping" });
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });
});
