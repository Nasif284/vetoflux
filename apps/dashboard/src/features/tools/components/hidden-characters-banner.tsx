import { Banner } from "../../../shared/ui/banner.tsx";
import type { DefinitionPart } from "../lib/definition-parts.ts";
import { countHiddenIn } from "../lib/part-text.ts";

export interface HiddenCharactersBannerProps {
  readonly parts: readonly DefinitionPart[];
}

export function HiddenCharactersBanner({ parts }: HiddenCharactersBannerProps) {
  const count = countHiddenIn(parts);
  if (count === 0) {
    return null;
  }
  return (
    <Banner
      tone="held"
      title={`This text has ${String(count)} hidden ${count === 1 ? "character" : "characters"}.`}
      message="They are shown as codes like ⟨U+200B⟩. A person would not see them, but a model reads them."
    />
  );
}
