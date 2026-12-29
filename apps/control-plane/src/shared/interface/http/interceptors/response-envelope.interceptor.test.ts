import { Controller, Get, HttpStatus } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it } from "vitest";
import { Access, Endpoint } from "../decorators/endpoint.decorator.ts";
import { Public } from "../decorators/public.decorator.ts";
import type { IPage } from "../responses/api-response.ts";
import { ResponseEnvelopeInterceptor } from "./response-envelope.interceptor.ts";

interface IItem {
  id: string;
}

class ItemDoc implements IItem {
  id!: string;
}

@Public()
@Controller()
class FixtureController {
  @Get("one")
  @Endpoint({
    access: Access.PUBLIC,
    status: HttpStatus.CREATED,
    message: "Item created.",
    response: ItemDoc,
  })
  one(): IItem {
    return { id: "a" };
  }

  @Get("none")
  @Endpoint({ access: Access.PUBLIC, status: HttpStatus.OK, message: "Item deleted." })
  none(): void {}

  @Get("list")
  @Endpoint({
    access: Access.PUBLIC,
    status: HttpStatus.OK,
    message: "Items listed.",
    response: ItemDoc,
    list: true,
  })
  list(): IPage<IItem> {
    return { data: [{ id: "a" }], meta: { page: 2, limit: 1, totalItems: 3, totalPages: 3 } };
  }

  @Get("list-without-meta")
  @Endpoint({
    access: Access.PUBLIC,
    status: HttpStatus.OK,
    message: "Items listed.",
    response: ItemDoc,
    list: true,
  })
  listWithoutMeta(): unknown {
    return [{ id: "a" }];
  }

  @Get("raw")
  @Endpoint({ access: Access.PUBLIC, status: HttpStatus.OK, raw: true, response: ItemDoc })
  raw(): IItem {
    return { id: "a" };
  }

  @Get("undecorated")
  undecorated(): IItem {
    return { id: "a" };
  }
}

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: [FixtureController],
    providers: [{ provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor }],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;
  return created;
}

describe("ResponseEnvelopeInterceptor", () => {
  it("wraps a result as { statusCode, message, data } with the route's status", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/one" });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toStrictEqual({
      statusCode: 201,
      message: "Item created.",
      data: { id: "a" },
    });
  });

  it("answers a route with no result with { statusCode, message } only", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/none" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ statusCode: 200, message: "Item deleted." });
  });

  it("puts a list's items in data and its position in meta", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/list" });

    expect(response.json()).toStrictEqual({
      statusCode: 200,
      message: "Items listed.",
      data: [{ id: "a" }],
      meta: { page: 2, limit: 1, totalItems: 3, totalPages: 3 },
    });
  });

  it("fails with a 500, never answers half a page, when a list route returns no meta", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/list-without-meta" });

    expect(response.statusCode).toBe(500);
  });

  it("leaves a raw route's answer as the handler returned it", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/raw" });

    expect(response.json()).toStrictEqual({ id: "a" });
  });

  it("leaves a route without @Endpoint as the handler returned it", async () => {
    const nest = await build();

    const response = await nest.inject({ method: "GET", url: "/undecorated" });

    expect(response.json()).toStrictEqual({ id: "a" });
  });
});
