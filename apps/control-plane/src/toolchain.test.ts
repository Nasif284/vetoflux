import "reflect-metadata";
import { Controller, Get, Inject } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Toolchain proof (spec s4-sign-in, step 1): Nest decorators and DI work under Vitest's
// built-in transform. The token is injected with an explicit @Inject(TOKEN) because
// emitDecoratorMetadata is not enabled, so constructor types are never read.
const GREETING = Symbol("GREETING");
const GREETING_VALUE = "hello from the injected provider";

@Controller("probe")
class ProbeController {
  private readonly greeting: string;

  constructor(@Inject(GREETING) greeting: string) {
    this.greeting = greeting;
  }

  @Get()
  read(): string {
    return this.greeting;
  }
}

describe("NestJS toolchain", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: [{ provide: GREETING, useValue: GREETING_VALUE }],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves a route whose controller gets a provider through @Inject(TOKEN)", async () => {
    const response = await app.inject({ method: "GET", url: "/probe" });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(GREETING_VALUE);
  });
});
