import type { ReactNode } from "react";
import { IconDiff } from "../../../shared/ui/icons/diff.tsx";
import { IconDollar } from "../../../shared/ui/icons/dollar.tsx";
import { IconEye } from "../../../shared/ui/icons/eye.tsx";
import { IconFileText } from "../../../shared/ui/icons/file-text.tsx";
import { IconInbox } from "../../../shared/ui/icons/inbox.tsx";
import { IconListChecks } from "../../../shared/ui/icons/list-checks.tsx";
import { LANDING_FEATURES, type ILandingFeatureItem } from "../constants/landing.content.ts";

function getFeatureIcon(id: ILandingFeatureItem["id"]): ReactNode {
  switch (id) {
    case "rules":
      return <IconListChecks size={18} />;
    case "approvals":
      return <IconInbox size={18} />;
    case "privacy":
      return <IconEye size={18} />;
    case "limits":
      return <IconDollar size={18} />;
    case "diff":
      return <IconDiff size={18} />;
    case "audit":
      return <IconFileText size={18} />;
  }
}

export function LandingFeatures() {
  return (
    <section className="flex w-full flex-col items-center gap-48 border-y border-border-default bg-bg-subtle px-24 py-64 lg:px-64">
      <div className="flex max-w-[760px] flex-col items-center gap-12 text-center">
        <p className="font-mono text-label uppercase text-text-tertiary">
          {LANDING_FEATURES.eyebrow}
        </p>
        <h2 className="text-section-title text-text-primary">{LANDING_FEATURES.title}</h2>
      </div>

      <div className="grid w-full max-w-[1200px] grid-cols-1 gap-24 lg:grid-cols-3">
        {LANDING_FEATURES.items.map((item) => (
          <article
            key={item.id}
            className="flex flex-col items-start gap-12 rounded-lg border border-border-default bg-bg-raised p-24"
          >
            <span className="flex h-control w-[36px] shrink-0 items-center justify-center rounded-md bg-bg-inverse text-text-inverse">
              {getFeatureIcon(item.id)}
            </span>
            <h3 className="text-heading-3 text-text-primary">{item.title}</h3>
            <p className="text-body text-text-secondary">{item.description}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
