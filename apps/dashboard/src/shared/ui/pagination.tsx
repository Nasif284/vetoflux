import { Button } from "./button.tsx";

export interface IPaginationProps {
  readonly summary: string;
  readonly hasPrevious: boolean;
  readonly hasNext: boolean;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly className?: string;
}

export function Pagination({
  summary,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  className = "",
}: IPaginationProps) {
  return (
    <div className={`flex w-full items-center gap-12 ${className}`.trim()}>
      <p className="min-w-0 flex-1 text-small text-text-secondary">{summary}</p>
      <Button
        variant="secondary"
        size="sm"
        disabled={!hasPrevious}
        onClick={onPrevious}
      >
        Previous
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={!hasNext}
        onClick={onNext}
      >
        Next
      </Button>
    </div>
  );
}
