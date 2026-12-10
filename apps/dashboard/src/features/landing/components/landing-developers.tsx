import { IconCheck } from "../../../shared/ui/icons/check.tsx";
import { IconCopy } from "../../../shared/ui/icons/copy.tsx";
import { LANDING_DEVELOPERS } from "../constants/landing.content.ts";

export function LandingDevelopers() {
  return (
    <section className="flex w-full flex-col items-center justify-center gap-40 px-24 py-64 lg:flex-row lg:gap-64 lg:px-64">
      <div className="flex w-full max-w-[480px] flex-col items-start gap-16">
        <p className="font-mono text-label uppercase text-text-tertiary">
          {LANDING_DEVELOPERS.eyebrow}
        </p>
        <h2 className="text-section-title text-text-primary">{LANDING_DEVELOPERS.title}</h2>
        <p className="text-subhead text-text-secondary">{LANDING_DEVELOPERS.lead}</p>
        <ul className="flex flex-col gap-12">
          {LANDING_DEVELOPERS.points.map((point) => (
            <li key={point} className="flex items-center gap-8 text-body text-text-primary">
              <span className="shrink-0 text-text-primary">
                <IconCheck size={16} />
              </span>
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="vf-dark flex w-full max-w-[600px] flex-col overflow-hidden rounded-lg bg-bg-page">
        <div className="flex items-center gap-16 border-b border-border-default px-16 py-8">
          <span className="flex-1 font-mono text-mono-small text-text-secondary">
            {LANDING_DEVELOPERS.filename}
          </span>
          <span className="text-text-secondary">
            <IconCopy size={16} />
          </span>
        </div>
        <pre className="overflow-x-auto px-16 py-12 font-mono text-mono text-text-primary">
          <code>{LANDING_DEVELOPERS.code}</code>
        </pre>
      </div>
    </section>
  );
}
