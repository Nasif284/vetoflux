import { LANDING_WORKS_WITH } from "../constants/landing.content.ts";

export function LandingWorksWith() {
  return (
    <section className="flex w-full flex-wrap items-center justify-center gap-x-32 gap-y-12 px-24 py-40 lg:px-64">
      <span className="font-mono text-label uppercase text-text-tertiary">
        {LANDING_WORKS_WITH.label}
      </span>
      {LANDING_WORKS_WITH.items.map((item) => (
        <span key={item} className="text-body-medium text-text-secondary">
          {item}
        </span>
      ))}
    </section>
  );
}
