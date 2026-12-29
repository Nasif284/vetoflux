import { useId, useState } from "react";
import { Banner } from "../../../shared/ui/banner.tsx";
import { CodeBlock } from "../../../shared/ui/code-block.tsx";
import { TabPanel, Tabs } from "../../../shared/ui/tabs.tsx";
import { UpstreamKinds, type IUpstreamSummary } from "../../upstreams/index.ts";
import {
  LANGUAGE_TAB_ITEMS,
  type SnippetClient,
  SnippetClients,
  type SnippetLanguage,
  SnippetLanguages,
} from "../constants/snippet-clients.ts";
import { availableClients, buildSnippets } from "../lib/client-snippets.ts";
import { ClientChoice } from "./client-choice.tsx";

export interface IClientSnippetProps {
  /** The upstreams that the agent has a grant for. */
  readonly granted: readonly IUpstreamSummary[];
  /** Null when the build holds an address that can't be used. */
  readonly gatewayUrl: string | null;
}

const CONFIG_FILE_NOTE =
  "Put your key in place of the placeholder. Keep this file out of version control, as it holds the key.";
const SESSION_NOTE = "Send the same x-vetoflux-session value on every call in one conversation.";
const PROVIDER_NOTE = "Using a model provider through Vetoflux? Pick OpenAI SDK above.";

export function ClientSnippet({ granted, gatewayUrl }: IClientSnippetProps) {
  const idPrefix = useId();
  const [language, setLanguage] = useState<SnippetLanguage>(SnippetLanguages.PYTHON);
  const [chosenClient, setChosenClient] = useState<SnippetClient>(SnippetClients.MCP_CLIENT);
  const clients = availableClients(granted);
  // A grant can be removed while the page is open, and its choice goes away with it.
  const client = clients.includes(chosenClient) ? chosenClient : clients[0];
  const servers = granted.filter(({ kind }) => kind === UpstreamKinds.MCP_REMOTE);

  function noteFor(shown: SnippetClient): string {
    if (shown === SnippetClients.MCP_CONFIG_FILE) {
      return CONFIG_FILE_NOTE;
    }
    return shown === SnippetClients.MCP_CLIENT && clients.includes(SnippetClients.OPENAI_SDK)
      ? `${SESSION_NOTE} ${PROVIDER_NOTE}`
      : SESSION_NOTE;
  }

  function renderSnippets() {
    if (client === undefined) {
      return null;
    }
    if (gatewayUrl === null) {
      return <Banner tone="blocked" title="The gateway address is not configured" />;
    }
    return (
      <>
        <Tabs
          idPrefix={idPrefix}
          label="Language"
          items={LANGUAGE_TAB_ITEMS}
          activeId={language}
          onSelect={setLanguage}
        />
        <TabPanel idPrefix={idPrefix} activeId={language} className="flex w-full flex-col gap-24">
          <ClientChoice clients={clients} chosen={client} onChoose={setChosenClient} />
          {buildSnippets({ client, language, gatewayUrl, servers }).map(
            ({ title, code, lines }, index, snippets) => (
              <CodeBlock
                // A new block for each choice, so an old "Copied" never stands on new code.
                key={`${client}-${language}-${String(index)}`}
                title={title}
                code={code}
                copyLabel={index === snippets.length - 1 ? "Copy code" : "Copy variables"}
              >
                {lines?.map(({ mark, text }) => `${mark} ${text}`).join("\n")}
              </CodeBlock>
            ),
          )}
          <p className="text-small text-text-secondary">{noteFor(client)}</p>
        </TabPanel>
      </>
    );
  }

  return (
    <>
      {renderSnippets()}
      {granted.some(({ kind }) => kind === UpstreamKinds.MCP_LOCAL) ? (
        <Banner
          tone="neutral"
          title="The stdio wrapper is not available yet"
          message="Your agent can’t reach a local MCP server through Vetoflux until it is."
        />
      ) : null}
    </>
  );
}
