import { ValidateIf } from "class-validator";

// Security: @IsOptional() also skips null, which the use cases would read as a value; this
// validates null (so the field's type rule refuses it) and skips only a missing field.
export function IsOptionalNotNull(): PropertyDecorator {
  return ValidateIf((_object: object, value: unknown) => value !== undefined);
}
