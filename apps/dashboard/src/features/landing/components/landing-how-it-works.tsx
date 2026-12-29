import { IconCheckCircle } from "../../../shared/ui/icons/check-circle.tsx";
import { IconCopy } from "../../../shared/ui/icons/copy.tsx";
import { LANDING_HOW_IT_WORKS, type IHowItWorksDecision } from "../constants/landing.content.ts";

function DecisionPill({ label, tone }: { readonly label: string; readonly tone: IHowItWorksDecision["tone"] }) {
  const toneClasses =
    tone === "Approved"
      ? "bg-status-approved-bg text-status-approved"
      : tone === "Held"
        ? "bg-status-held-bg text-status-held"
        : tone === "Blocked"
          ? "bg-status-blocked-bg text-status-blocked"
          : "bg-status-info-bg text-status-info";

  const dotClasses =
    tone === "Approved"
      ? "bg-status-approved"
      : tone === "Held"
        ? "bg-status-held"
        : tone === "Blocked"
          ? "bg-status-blocked"
          : "bg-status-info";

  return (
    <span className={`inline-flex items-center gap-6 rounded-sm px-8 py-2 text-small-medium ${toneClasses}`}>
      <span className={`h-[6px] w-[6px] shrink-0 rounded-full ${dotClasses}`} />
      <span>{label}</span>
    </span>
  );
}

export function LandingHowItWorks() {
  const { eyebrow, title, lead, step1, step2, step3 } = LANDING_HOW_IT_WORKS;

  return (
    <section className="flex w-full flex-col items-center gap-48 border-t border-border-default px-24 py-64 lg:px-64">
      <div className="flex max-w-[760px] flex-col items-center gap-12 text-center">
        <p className="font-mono text-label uppercase text-text-tertiary">{eyebrow}</p>
        <h2 className="text-section-title text-text-primary">{title}</h2>
        <p className="max-w-[680px] text-subhead text-text-secondary">{lead}</p>
      </div>

      <div className="grid w-full max-w-[1200px] grid-cols-1 gap-24 lg:grid-cols-3">
        <article className="flex flex-col overflow-hidden rounded-lg border border-border-default bg-bg-raised">
          <div className="flex flex-col gap-8 p-24">
            <span className="font-mono text-mono-small text-text-tertiary">{step1.number}</span>
            <h3 className="text-heading-2 text-text-primary">{step1.title}</h3>
            <p className="text-body text-text-secondary">{step1.description}</p>
          </div>
          <div className="flex flex-1 flex-col gap-8 border-t border-border-default bg-bg-subtle p-24">
            <div className="vf-dark flex w-full flex-col overflow-hidden rounded-lg bg-bg-page">
              <div className="flex items-center gap-16 border-b border-border-default px-16 py-8">
                <span className="flex-1 font-mono text-mono-small text-text-secondary">
                  {step1.filename}
                </span>
                <span className="text-text-secondary">
                  <IconCopy size={16} />
                </span>
              </div>
              <pre className="overflow-x-auto px-16 py-12 font-mono text-mono text-text-primary">
                <code>{step1.code}</code>
              </pre>
            </div>
          </div>
        </article>

        <article className="flex flex-col overflow-hidden rounded-lg border border-border-default bg-bg-raised">
          <div className="flex flex-col gap-8 p-24">
            <span className="font-mono text-mono-small text-text-tertiary">{step2.number}</span>
            <h3 className="text-heading-2 text-text-primary">{step2.title}</h3>
            <p className="text-body text-text-secondary">{step2.description}</p>
          </div>
          <div className="flex flex-1 flex-col gap-8 border-t border-border-default bg-bg-subtle p-24">
            {step2.decisions.map((decision) => (
              <div
                key={decision.label}
                className="flex items-center gap-8 rounded-md border border-border-default bg-bg-raised px-12 py-8"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-mono-small text-text-primary">
                  {decision.label}
                </span>
                <DecisionPill label={decision.badge} tone={decision.tone} />
              </div>
            ))}
          </div>
        </article>

        <article className="flex flex-col overflow-hidden rounded-lg border border-border-default bg-bg-raised">
          <div className="flex flex-col gap-8 p-24">
            <span className="font-mono text-mono-small text-text-tertiary">{step3.number}</span>
            <h3 className="text-heading-2 text-text-primary">{step3.title}</h3>
            <p className="text-body text-text-secondary">{step3.description}</p>
          </div>
          <div className="flex flex-1 flex-col gap-8 border-t border-border-default bg-bg-subtle p-24">
            {step3.auditLines.map((line) => (
              <div key={line.seq} className="flex items-center gap-12 font-mono text-mono-small">
                <span className="text-text-tertiary">{line.seq}</span>
                <span className="truncate text-text-primary">{line.text}</span>
              </div>
            ))}
            <div className="flex items-center gap-6 pt-4 text-status-approved">
              <IconCheckCircle size={14} />
              <span className="text-small">{step3.verifiedText}</span>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
