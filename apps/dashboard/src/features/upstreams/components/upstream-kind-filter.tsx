import { Segmented } from "../../../shared/ui/segmented.tsx";
import { ALL_KINDS, KIND_FILTER_ITEMS } from "../constants/upstream-kinds.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export interface IUpstreamKindFilterProps {
  /** Null means every kind. */
  readonly kind: UpstreamKind | null;
  readonly onChange: (kind: UpstreamKind | null) => void;
}

export function UpstreamKindFilter({ kind, onChange }: IUpstreamKindFilterProps) {
  return (
    <Segmented
      label="Kind"
      items={KIND_FILTER_ITEMS}
      activeId={kind ?? ALL_KINDS}
      onSelect={(selected) => {
        onChange(selected === ALL_KINDS ? null : selected);
      }}
    />
  );
}
