import type { GrantableToolRepository } from "../../application/ports/repositories/grantable-tool.repository.port.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";

// TODO(s4-tools-config-publish): replace with PrismaGrantableToolRepository.
export class NoGrantableToolsRepository implements GrantableToolRepository {
  // Security: no tool is stored yet, so every name is unknown and a listed grant is refused.
  missingNames(_upstreamId: UpstreamId, names: readonly string[]): Promise<string[]> {
    return Promise.resolve([...names]);
  }
}
