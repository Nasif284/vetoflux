import { Body, Query, type Type } from "@nestjs/common";
import { createValidationPipe } from "../pipes/validation.pipe.ts";

/** Metadata key: the parameter indexes of a handler that @ValidBody/@ValidQuery validate. */
export const VALIDATED_ARGUMENTS_KEY = "vetoflux:validatedArguments";

/** The request body, validated against `dto`. Plain `@Body()` is refused at startup. */
export function ValidBody(dto: Type): ParameterDecorator {
  return markValidated(Body(createValidationPipe({ expectedType: dto })));
}

/** The query string, validated against `dto`. Plain `@Query()` is refused at startup. */
export function ValidQuery(dto: Type): ParameterDecorator {
  return markValidated(Query(createValidationPipe({ expectedType: dto })));
}

function markValidated(decorator: ParameterDecorator): ParameterDecorator {
  return (target, key, index) => {
    decorator(target, key, index);
    if (key === undefined) {
      return;
    }
    const existing: unknown = Reflect.getMetadata(VALIDATED_ARGUMENTS_KEY, target.constructor, key);
    const indexes = Array.isArray(existing)
      ? existing.filter((value): value is number => typeof value === "number")
      : [];
    Reflect.defineMetadata(VALIDATED_ARGUMENTS_KEY, [...indexes, index], target.constructor, key);
  };
}
