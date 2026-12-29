import { Card } from "../../../shared/ui/card.tsx";
import type { IOpenParts } from "../hooks/use-open-parts.ts";
import type { IDefinitionPart } from "../lib/definition-parts.ts";
import { DefinitionPartView } from "./definition-part-view.tsx";
import { HiddenCharactersBanner } from "./hidden-characters-banner.tsx";

export interface IDefinitionCardProps {
  readonly title: string;
  readonly parts: readonly IDefinitionPart[];
  readonly openParts: IOpenParts;
}

export function DefinitionCard({ title, parts, openParts }: IDefinitionCardProps) {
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
