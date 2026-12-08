import {
  Body,
  Controller,
  Get,
  type INestApplication,
  Post,
  Query,
  type Type,
} from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { IsString } from "class-validator";
import { afterEach, describe, expect, it } from "vitest";
import { ValidBody, ValidQuery } from "../decorators/valid-body.decorator.ts";
import { checkRequestValidation } from "./request-validation.check.ts";

class NameRequest {
  @IsString()
  name!: string;
}

@Controller("plain-body")
class PlainBodyController {
  @Post()
  create(@Body() body: NameRequest): NameRequest {
    return body;
  }
}

@Controller("plain-query")
class PlainQueryController {
  @Get()
  list(@Query() query: NameRequest): NameRequest {
    return query;
  }
}

@Controller("plain-query-field")
class PlainQueryFieldController {
  @Get()
  list(@Query("name") name: string): string {
    return name;
  }
}

@Controller("valid")
class ValidController {
  @Post()
  create(@ValidBody(NameRequest) body: NameRequest): NameRequest {
    return body;
  }

  @Get()
  list(@ValidQuery(NameRequest) query: NameRequest): NameRequest {
    return query;
  }

  @Get("no-input")
  ping(): string {
    return "pong";
  }
}

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(controllers: Type[]): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ controllers }).compile();
  const created = moduleRef.createNestApplication(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  app = created;
  return created;
}

describe("checkRequestValidation", () => {
  it("refuses a route that reads the body with plain @Body() and names it", async () => {
    const nest = await build([PlainBodyController]);

    expect(() => {
      checkRequestValidation(nest);
    }).toThrow(/POST \/plain-body/);
  });

  it("refuses a route that reads the query with plain @Query()", async () => {
    const nest = await build([PlainQueryController]);

    expect(() => {
      checkRequestValidation(nest);
    }).toThrow(/GET \/plain-query/);
  });

  it("refuses a single query field read with plain @Query(name)", async () => {
    const nest = await build([PlainQueryFieldController]);

    expect(() => {
      checkRequestValidation(nest);
    }).toThrow(/GET \/plain-query-field/);
  });

  it("accepts @ValidBody, @ValidQuery and routes without input", async () => {
    const nest = await build([ValidController]);

    expect(() => {
      checkRequestValidation(nest);
    }).not.toThrow();
  });
});

describe("ValidBody", () => {
  it("validates the body against its DTO and refuses undeclared fields, without emitDecoratorMetadata", async () => {
    const pipe = Reflect.getMetadata("__routeArguments__", ValidController, "create") as Record<
      string,
      { pipes: { transform(value: unknown, metadata: object): Promise<unknown> }[] }
    >;
    const [argument] = Object.values(pipe);
    if (argument === undefined) {
      throw new Error("test setup: no route argument");
    }
    const [validation] = argument.pipes;
    if (validation === undefined) {
      throw new Error("test setup: no pipe");
    }

    await expect(
      validation.transform({ name: 5, isAdmin: true }, { type: "body", data: undefined }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
