import { useMemo } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import type { DefinitionPart } from "../lib/definition-parts.ts";
import { countHiddenIn, countLookAlikesIn } from "../lib/part-text.ts";

export interface HiddenCharactersBannerProps {
  readonly parts: readonly DefinitionPart[];
}

export function HiddenCharactersBanner({ parts }: HiddenCharactersBannerProps) {
  const hidden = useMemo(() => countHiddenIn(parts), [parts]);
  const lookAlikes = useMemo(() => countLookAlikesIn(parts), [parts]);

  return (
    <>
      {hidden > 0 ? (
        <Banner
          tone="held"
          title={`This text has ${String(hidden)} hidden ${hidden === 1 ? "character" : "characters"}.`}
          message="They are shown as codes like ⟨U+200B⟩. A person would not see them, but a model reads them."
        />
      ) : null}
      {lookAlikes > 0 ? (
        <Banner
          tone="held"
          title={`This text has ${String(lookAlikes)} look-alike ${lookAlikes === 1 ? "letter" : "letters"}.`}
          message="They are shown as codes like ⟨U+0430⟩. They look like Latin letters, but are others."
        />
      ) : null}
    </>
  );
}
