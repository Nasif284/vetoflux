import { Controller, Get, Inject } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

const GREETING = Symbol("Greeting");

@Controller("greeting")
class GreetingController {
  readonly #greeting: string;
  constructor(@Inject(GREETING) greeting: string) {
    this.#greeting = greeting;
  }

  @Get()
  read(): string {
    return this.#greeting;
  }
}

// Guards the build settings in docs/specs/s4-foundation.md §4.15: legacy decorators, no metadata.
describe("Nest toolchain", () => {
  it("injects a dependency through an explicit @Inject token without decorator metadata", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [GreetingController],
      providers: [{ provide: GREETING, useValue: "hello" }],
    }).compile();

    expect(moduleRef.get(GreetingController).read()).toBe("hello");
  });
});
