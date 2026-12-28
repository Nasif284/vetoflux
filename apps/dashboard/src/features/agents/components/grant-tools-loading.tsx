export function GrantToolsLoading() {
  return (
    <>
      <div
        role="status"
        aria-label="Loading tools"
        className="flex flex-col overflow-hidden rounded-md border border-border-default"
      >
        {Array.from({ length: 5 }, (_, row) => (
          <div
            key={row}
            className="flex h-[39px] items-center border-b border-border-default px-12"
          >
            <span className="block h-[8px] w-[160px] animate-pulse rounded-sm bg-bg-muted" />
          </div>
        ))}
      </div>
      <p className="text-small text-text-tertiary">
        Loading every tool. You can save when all of them are here.
      </p>
    </>
  );
}
