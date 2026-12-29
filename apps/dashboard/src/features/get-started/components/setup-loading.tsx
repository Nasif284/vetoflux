const LIST_BARS = ["w-[180px]", "w-[150px]", "w-[200px]", "w-[160px]"];
const STEP_BARS = ["w-[90px]", "w-[240px]", "w-[560px]", "w-[700px]", "w-[700px]", "w-[420px]"];

function Bars({ widths }: { readonly widths: readonly string[] }) {
  return widths.map((width, index) => (
    <div
      key={index}
      className={`h-[14px] max-w-full animate-pulse rounded-sm bg-border-default ${width}`}
    />
  ));
}

export function SetupLoading() {
  return (
    <div role="status" aria-label="Loading your setup" className="flex w-full items-start gap-24">
      <div className="flex w-[300px] shrink-0 flex-col gap-12 rounded-lg border border-border-default bg-bg-subtle p-16">
        <Bars widths={LIST_BARS} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-24 rounded-lg border border-border-default bg-bg-raised p-24">
        <Bars widths={STEP_BARS} />
      </div>
    </div>
  );
}
