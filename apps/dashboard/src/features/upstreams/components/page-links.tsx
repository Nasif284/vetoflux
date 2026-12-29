import { Pagination } from "../../../shared/ui/pagination.tsx";
import type { PageMeta } from "../interfaces/upstreams.interfaces.ts";

export interface IPageLinksProps {
  readonly meta: PageMeta;
  readonly onPageChange: (page: number) => void;
}

export function PageLinks({ meta, onPageChange }: IPageLinksProps) {
  if (meta.totalPages <= 1 && meta.page === 1) {
    return null;
  }
  const first = Math.min((meta.page - 1) * meta.limit + 1, meta.totalItems);
  const last = Math.min(meta.page * meta.limit, meta.totalItems);
  return (
    <Pagination
      summary={`Showing ${String(first)}–${String(last)} of ${String(meta.totalItems)}`}
      hasPrevious={meta.page > 1}
      hasNext={meta.page < meta.totalPages}
      onPrevious={() => {
        onPageChange(meta.page - 1);
      }}
      onNext={() => {
        onPageChange(meta.page + 1);
      }}
    />
  );
}
