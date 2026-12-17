import { SetMetadata, type CustomDecorator } from "@nestjs/common";

export const IS_PUBLIC_KEY = "vetoflux:isPublic";

export function Public(): CustomDecorator {
  return SetMetadata(IS_PUBLIC_KEY, true);
}
