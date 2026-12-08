import { type DomainError, isDomainError } from "@vetoflux/errors";
import { Type } from "class-transformer";
import { IsEmail, IsInt, IsString, MinLength, ValidateNested } from "class-validator";
import { describe, expect, it } from "vitest";
import { createValidationPipe } from "./validation.pipe.ts";

class NameDto {
  @IsString()
  name!: string;
}

class TwoFieldsDto {
  @IsString()
  first!: string;

  @IsString()
  second!: string;
}

class LoginDto {
  @IsEmail()
  email!: string;

  @MinLength(20)
  password!: string;
}

class AgeDto {
  @IsInt()
  age!: number;
}

class Address {
  @IsString()
  city!: string;
}

class PersonDto {
  @ValidateNested()
  @Type(() => Address)
  address!: Address;
}

async function rejection(value: unknown, metatype: new () => object): Promise<DomainError> {
  const pipe = createValidationPipe();
  try {
    await pipe.transform(value, { type: "body", metatype, data: "" });
  } catch (error) {
    if (isDomainError(error)) {
      return error;
    }
    throw new Error("expected a DomainError", { cause: error });
  }
  throw new Error("expected the pipe to reject the value");
}

function detailsOf(error: DomainError): { field: string; rule: string }[] {
  return (error.details ?? []).map((detail) => ({ field: detail.field, rule: detail.rule }));
}

function asObject(value: unknown): object {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return value;
}

describe("createValidationPipe", () => {
  it("rejects an unknown body field", async () => {
    const error = await rejection({ name: "a", isAdmin: true }, NameDto);

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(detailsOf(error)).toContainEqual({ field: "isAdmin", rule: "whitelistValidation" });
  });

  it("rejects a value of the wrong type", async () => {
    const error = await rejection({ name: 5 }, NameDto);

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(detailsOf(error)).toContainEqual({ field: "name", rule: "isString" });
  });

  it("reports every failure, not only the first", async () => {
    const error = await rejection({ first: 1, second: 2 }, TwoFieldsDto);

    const fields = detailsOf(error).map((detail) => detail.field);
    expect(fields).toHaveLength(2);
    expect(fields).toContain("first");
    expect(fields).toContain("second");
  });

  it("caps details at 20 entries, so a body of unknown keys cannot inflate the response", async () => {
    const value = Object.fromEntries(
      Array.from({ length: 200 }, (_, index) => [`unknown${String(index)}`, 1]),
    );

    const error = await rejection({ ...value, first: "a", second: "b" }, TwoFieldsDto);

    expect(error.details).toHaveLength(20);
  });

  it("never puts the submitted values in the error", async () => {
    const error = await rejection(
      { email: "not-an-email", password: "pw-not-real-9731" },
      LoginDto,
    );

    const printed = JSON.stringify([error.details, error.message, error.cause]);
    expect(printed).not.toContain("pw-not-real-9731");
    expect(printed).not.toContain("not-an-email");
    expect(error.details?.length).toBeGreaterThan(0);
    for (const detail of error.details ?? []) {
      expect(Object.keys(detail).sort()).toEqual(["field", "rule"]);
    }
  });

  it("does not turn a numeric string into a number", async () => {
    const error = await rejection({ age: "42" }, AgeDto);

    expect(detailsOf(error)).toContainEqual({ field: "age", rule: "isInt" });
  });

  it("reports a wrong type inside a nested object with its dotted path", async () => {
    const error = await rejection({ address: { city: 5 } }, PersonDto);

    expect(detailsOf(error)).toContainEqual({ field: "address.city", rule: "isString" });
  });

  it("rejects an unknown field inside a nested object", async () => {
    const error = await rejection({ address: { city: "Oslo", zip: "0150" } }, PersonDto);

    const match = detailsOf(error).find((detail) => detail.rule === "whitelistValidation");
    expect(match).toBeDefined();
    expect(match?.field).toContain("address");
    expect(match?.field).toContain("zip");
  });

  it.each([
    ["a string", "just a string"],
    ["an array", [{ name: "a" }]],
    ["null", null],
  ])("rejects %s as a body", async (_label, body) => {
    const error = await rejection(body, NameDto);

    expect(error.code).toBe("VF_VALIDATION_FAILED");
  });

  // Fastify's JSON parser rejects this body with 400 before the pipe runs (e2e suite). This test
  // covers the pipe on its own: the key is dropped and grants nothing.
  it("drops an own __proto__ key so it grants nothing", async () => {
    const pipe = createValidationPipe();
    const body: unknown = JSON.parse('{"name":"a","__proto__":{"isAdmin":true}}');

    const result: unknown = await pipe.transform(body, {
      type: "body",
      metatype: NameDto,
      data: "",
    });

    expect(Reflect.getPrototypeOf(asObject(result))).toBe(NameDto.prototype);
    expect(Object.getOwnPropertyNames(asObject(result))).toEqual(["name"]);
    expect(Reflect.get(asObject(result), "isAdmin")).toBeUndefined();
  });

  it("returns an instance of the DTO with the declared values unchanged", async () => {
    const pipe = createValidationPipe();

    const result: unknown = await pipe.transform(
      { name: "42" },
      { type: "body", metatype: NameDto, data: "" },
    );

    expect(result).toBeInstanceOf(NameDto);
    expect(Object.keys(asObject(result))).toEqual(["name"]);
    expect(Reflect.get(asObject(result), "name")).toBe("42");
  });

  it("leaves a primitive route parameter alone", async () => {
    const pipe = createValidationPipe();

    const result: unknown = await pipe.transform("abc", {
      type: "param",
      metatype: String,
      data: "id",
    });

    expect(result).toBe("abc");
  });
});
