import { Body, ValidationPipe, type Type } from "@nestjs/common";

/**
 * `@Body()` validated against `dto`.
 *
 * The DTO class is named here on purpose. S4 has no emitDecoratorMetadata (spec Q2), so Nest
 * cannot read a parameter's type, and a plain `ValidationPipe` would see no class and skip
 * validation altogether: every body would pass. `expectedType` makes the check explicit.
 */
export function ValidBody(dto: Type): ParameterDecorator {
  return Body(
    new ValidationPipe({
      expectedType: dto,
      whitelist: true,
      // An unknown field is an error, not silently dropped: a client sending fields we do not
      // know is either broken or probing.
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      transform: true,
      // Validation errors never carry the submitted values (they may be passwords).
      validationError: { target: false, value: false },
    }),
  );
}
