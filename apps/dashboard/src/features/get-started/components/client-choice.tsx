import { CLIENT_LABELS, type SnippetClient } from "../constants/snippet-clients.ts";

export interface IClientChoiceProps {
  readonly clients: readonly SnippetClient[];
  readonly chosen: SnippetClient;
  readonly onChoose: (client: SnippetClient) => void;
}

export function ClientChoice({ clients, chosen, onChoose }: IClientChoiceProps) {
  return (
    <div role="group" aria-label="How your code connects" className="flex flex-wrap gap-8">
      {clients.map((client) => (
        <button
          key={client}
          type="button"
          aria-pressed={client === chosen}
          onClick={() => {
            onChoose(client);
          }}
          className={`cursor-pointer rounded-full border px-12 py-6 text-small-medium transition-colors ${
            client === chosen
              ? "border-bg-inverse bg-bg-inverse text-text-inverse"
              : "border-border-default bg-bg-raised text-text-primary hover:bg-bg-muted"
          }`}
        >
          {CLIENT_LABELS[client]}
        </button>
      ))}
    </div>
  );
}
