import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IUserRepository {
  findById(id: UserId): Promise<User | null>;

  findByIdForUpdate(id: UserId): Promise<User | null>;

  add(user: User): Promise<void>;

  save(user: User): Promise<void>;
}
