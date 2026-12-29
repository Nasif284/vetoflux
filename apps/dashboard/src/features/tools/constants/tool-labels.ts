import type { LabelSource, ToolLabels } from "../interfaces/tools.interfaces.ts";

export interface IToolLabelInfo {
  readonly field: keyof ToolLabels;
  /** The name that rules use. */
  readonly code: string;
  readonly name: string;
  /** Left out for a label that the tool lists do not show. */
  readonly chip?: string;
}

export const TOOL_LABELS: readonly IToolLabelInfo[] = [
  {
    field: "readsPrivate",
    code: "reads_private",
    name: "Reads private data",
    chip: "Reads private",
  },
  {
    field: "readsUntrusted",
    code: "reads_untrusted",
    name: "Reads outside content",
    chip: "Reads untrusted",
  },
  {
    field: "sendsExternal",
    code: "sends_external",
    name: "Sends data out",
    chip: "Sends external",
  },
  {
    field: "writesData",
    code: "writes_data",
    name: "Writes or changes data",
    chip: "Writes data",
  },
  { field: "canReceivePii", code: "can_receive_pii", name: "Can receive real PII" },
];

export const LABEL_SOURCE_LABELS: Record<LabelSource, string> = {
  suggested: "Safe default",
  confirmed: "Confirmed by a person",
};
