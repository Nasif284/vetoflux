import type { Tool } from "../../../domain/entities/tool.entity.ts";
import type { ToolSummary } from "../../ports/use-cases/tools/get-tool.use-case.port.ts";

export function toToolSummary(tool: Tool): ToolSummary {
  const { labels } = tool;
  return {
    id: tool.id.value,
    upstreamId: tool.upstreamId.value,
    name: tool.name.value,
    title: tool.title,
    status: tool.status,
    heldReason: tool.heldReason(),
    labels: {
      readsPrivate: labels.readsPrivate,
      readsUntrusted: labels.readsUntrusted,
      sendsExternal: labels.sendsExternal,
      writesData: labels.writesData,
      canReceivePii: labels.canReceivePii,
    },
    labelSource: tool.labelSource,
    currentFingerprintId: tool.currentFingerprintId.value,
    approvedFingerprintId: tool.approvedFingerprintId?.value ?? null,
    firstSeenAt: tool.firstSeenAt,
    lastSeenAt: tool.lastSeenAt,
    createdAt: tool.createdAt,
    updatedAt: tool.updatedAt,
    version: tool.version,
  };
}
