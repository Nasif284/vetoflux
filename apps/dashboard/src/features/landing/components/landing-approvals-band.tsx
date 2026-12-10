import { ApprovalCard } from "../../../shared/ui/approval-card.tsx";
import { LANDING_APPROVALS_BAND } from "../constants/landing.content.ts";

export function LandingApprovalsBand() {
  return (
    <section className="vf-dark flex w-full flex-col items-center justify-center gap-40 bg-bg-page px-24 py-64 lg:flex-row lg:gap-64 lg:px-64">
      <div className="flex w-full max-w-[520px] flex-col items-start gap-16">
        <p className="font-mono text-label uppercase text-text-tertiary">
          {LANDING_APPROVALS_BAND.eyebrow}
        </p>
        <h2 className="text-section-title text-text-primary">{LANDING_APPROVALS_BAND.title}</h2>
        <p className="text-subhead text-text-secondary">{LANDING_APPROVALS_BAND.lead}</p>
      </div>

      <div className="flex w-full max-w-[560px] flex-col items-start gap-12">
        {LANDING_APPROVALS_BAND.cards.map((card) => (
          <ApprovalCard
            key={card.title}
            title={card.title}
            subtitle={card.subtitle}
            countdown={card.countdown}
            countdownLabel={card.countdownSuffix}
          />
        ))}
      </div>
    </section>
  );
}
