import { Card } from "../../../shared/ui/card.tsx";
import type { OpenParts } from "../hooks/use-open-parts.ts";
import type { DefinitionPart } from "../lib/definition-parts.ts";
import { DefinitionPartView } from "./definition-part-view.tsx";
import { HiddenCharactersBanner } from "./hidden-characters-banner.tsx";

export interface DefinitionCardProps {
  readonly title: string;
  readonly parts: readonly DefinitionPart[];
  readonly openParts: OpenParts;
}

export function DefinitionCard({ title, parts, openParts }: DefinitionCardProps) {
  return (
    <Card title={title} description="What the server sent, with keys sorted">
      <HiddenCharactersBanner parts={parts} />
      {parts.map((part) => (
        <DefinitionPartView
          key={part.field}
          part={part}
          isOpen={openParts.isOpen(part.field)}
          onOpen={() => {
            openParts.open(part.field);
          }}
        />
      ))}
    </Card>
  );
}
