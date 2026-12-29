import type { ReactNode } from "react";
import { Card } from "../../../shared/ui/card.tsx";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";

export interface IFormSectionProps {
  readonly layout: FormLayout;
  /** The title of the numbered card. */
  readonly title: string;
  readonly description?: string;
  /** Left out when the flat section continues the one above it. */
  readonly flatTitle?: string;
  readonly flatDescription?: string;
  readonly children: ReactNode;
}

export function FormSection({
  layout,
  title,
  description,
  flatTitle,
  flatDescription,
  children,
}: IFormSectionProps) {
  if (layout === FormLayouts.CARDS) {
    return (
      <Card title={title} description={description}>
        {children}
      </Card>
    );
  }
  return (
    <div className="flex w-full flex-col gap-12">
      {flatTitle !== undefined ? (
        <h3 className="text-heading-3 text-text-primary">{flatTitle}</h3>
      ) : null}
      {flatDescription !== undefined ? (
        <p className="text-small text-text-secondary">{flatDescription}</p>
      ) : null}
      {children}
    </div>
  );
}
