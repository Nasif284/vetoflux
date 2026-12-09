import { newUuidV7 } from "../../../../shared/infrastructure/system/uuidv7.ts";
import type { IdGenerator } from "../../application/ports/services/id-generator.port.ts";

export class UuidV7IdGenerator implements IdGenerator {
  newId(): string {
    return newUuidV7();
  }
}
