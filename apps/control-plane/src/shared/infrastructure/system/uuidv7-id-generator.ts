import { newUuidV7 } from "./uuidv7.ts";

export class UuidV7IdGenerator {
  newId(): string {
    return newUuidV7();
  }
}
