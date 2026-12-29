import { UpstreamKinds, type IUpstreamSummary } from "../../upstreams/index.ts";
import {
  type SnippetClient,
  SnippetClients,
  type SnippetLanguage,
  SnippetLanguages,
} from "../constants/snippet-clients.ts";

export interface ISnippetLine {
  readonly mark: "+" | "-";
  readonly text: string;
}

export interface ISnippet {
  readonly title: string;
  /** What the copy button copies. */
  readonly code: string;
  /** Shown in place of `code` when the snippet changes existing lines. */
  readonly lines?: readonly ISnippetLine[];
}

export interface ISnippetInput {
  readonly client: SnippetClient;
  readonly language: SnippetLanguage;
  readonly gatewayUrl: string;
  /** The remote MCP servers that the agent has a grant for. */
  readonly servers: readonly IUpstreamSummary[];
}

// Security: the real key is never put in a snippet; the page has already forgotten it.
const KEY_PLACEHOLDER = "<the key you copied>";
const SESSION_HEADER = "x-vetoflux-session";
const INITIALIZE_REQUEST = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "curl", version: "1.0.0" },
  },
});

/** Which clients can reach what the agent has a grant for. */
export function availableClients(granted: readonly IUpstreamSummary[]): readonly SnippetClient[] {
  const hasServer = granted.some(({ kind }) => kind === UpstreamKinds.MCP_REMOTE);
  const hasProvider = granted.some(({ kind }) => kind === UpstreamKinds.LLM_PROVIDER);
  return [
    ...(hasServer ? [SnippetClients.MCP_CLIENT] : []),
    ...(hasProvider ? [SnippetClients.OPENAI_SDK] : []),
    ...(hasServer ? [SnippetClients.MCP_CONFIG_FILE] : []),
  ];
}

function serverPath(name: string): string {
  return `/mcp/${encodeURIComponent(name)}`;
}

function changedLines(
  fileName: string,
  removed: readonly string[],
  added: readonly string[],
): ISnippet {
  return {
    title: `${fileName} · ${String(added.length)} lines change`,
    code: added.join("\n"),
    lines: [
      ...removed.map((text) => ({ mark: "-", text }) as const),
      ...added.map((text) => ({ mark: "+", text }) as const),
    ],
  };
}

function environment(language: SnippetLanguage, gatewayUrl: string): ISnippet {
  return language === SnippetLanguages.CURL
    ? {
        title: "terminal",
        code: `export VETOFLUX_API_KEY="${KEY_PLACEHOLDER}"\nexport VETOFLUX_URL="${gatewayUrl}"`,
      }
    : { title: ".env", code: `VETOFLUX_API_KEY=${KEY_PLACEHOLDER}\nVETOFLUX_URL=${gatewayUrl}` };
}

function configFile(gatewayUrl: string, servers: readonly IUpstreamSummary[]): ISnippet {
  const mcpServers = Object.fromEntries(
    servers.map(({ name }) => [
      name,
      {
        url: `${gatewayUrl}${serverPath(name)}`,
        headers: { Authorization: `Bearer ${KEY_PLACEHOLDER}` },
      },
    ]),
  );
  return { title: "mcp.json", code: JSON.stringify({ mcpServers }, null, 2) };
}

/** `JSON.stringify` also escapes for Python and TypeScript: both read its string syntax. */
function mcpClient(language: SnippetLanguage, { name, baseUrl }: IUpstreamSummary): ISnippet {
  const path = serverPath(name);
  switch (language) {
    case SnippetLanguages.PYTHON:
      return changedLines(
        "tools.py",
        baseUrl === null ? [] : [`url = ${JSON.stringify(baseUrl)}`],
        [
          `url = os.environ["VETOFLUX_URL"] + ${JSON.stringify(path)}`,
          `headers = {"Authorization": f"Bearer {os.environ['VETOFLUX_API_KEY']}",`,
          `           "${SESSION_HEADER}": conversation_id}`,
        ],
      );
    case SnippetLanguages.TYPESCRIPT:
      return changedLines(
        "tools.ts",
        baseUrl === null ? [] : [`const url = ${JSON.stringify(baseUrl)};`],
        [
          `const url = process.env.VETOFLUX_URL + ${JSON.stringify(path)};`,
          "const headers = {",
          "  Authorization: `Bearer ${process.env.VETOFLUX_API_KEY}`,",
          `  "${SESSION_HEADER}": conversationId,`,
          "};",
        ],
      );
    case SnippetLanguages.CURL:
      return {
        title: "terminal",
        // Security: only the encoded name goes into shell text, never the upstream's own URL.
        code: [
          `curl "$VETOFLUX_URL${path}" \\`,
          '  -H "Authorization: Bearer $VETOFLUX_API_KEY" \\',
          `  -H "${SESSION_HEADER}: my-first-conversation" \\`,
          '  -H "Content-Type: application/json" \\',
          '  -H "Accept: application/json, text/event-stream" \\',
          `  -d '${INITIALIZE_REQUEST}'`,
        ].join("\n"),
      };
  }
}

function openAiSdk(language: SnippetLanguage): ISnippet {
  switch (language) {
    case SnippetLanguages.PYTHON:
      return changedLines(
        "agent.py",
        ["client = OpenAI()"],
        [
          'client = OpenAI(base_url=os.environ["VETOFLUX_URL"] + "/v1",',
          '                api_key=os.environ["VETOFLUX_API_KEY"],',
          `                default_headers={"${SESSION_HEADER}": conversation_id})`,
        ],
      );
    case SnippetLanguages.TYPESCRIPT:
      return changedLines(
        "agent.ts",
        ["const client = new OpenAI();"],
        [
          "const client = new OpenAI({",
          '  baseURL: process.env.VETOFLUX_URL + "/v1",',
          "  apiKey: process.env.VETOFLUX_API_KEY,",
          `  defaultHeaders: { "${SESSION_HEADER}": conversationId },`,
          "});",
        ],
      );
    case SnippetLanguages.CURL:
      return {
        title: "terminal",
        code: [
          'curl "$VETOFLUX_URL/v1/models" \\',
          '  -H "Authorization: Bearer $VETOFLUX_API_KEY" \\',
          `  -H "${SESSION_HEADER}: my-first-conversation"`,
        ].join("\n"),
      };
  }
}

export function buildSnippets(input: ISnippetInput): readonly ISnippet[] {
  const { client, language, gatewayUrl, servers } = input;
  const [server] = servers;
  if (client === SnippetClients.MCP_CONFIG_FILE) {
    return [configFile(gatewayUrl, servers)];
  }
  if (client === SnippetClients.OPENAI_SDK) {
    return [environment(language, gatewayUrl), openAiSdk(language)];
  }
  return server === undefined
    ? []
    : [environment(language, gatewayUrl), mcpClient(language, server)];
}
