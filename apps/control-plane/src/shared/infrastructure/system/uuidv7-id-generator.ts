import { newUuidV7 } from "./uuidv7.ts";

// No `implements IdGenerator`: shared/ never imports a module; each module's wiring checks it.
export class UuidV7IdGenerator {
  newId(): string {
    return newUuidV7();
  }
}
