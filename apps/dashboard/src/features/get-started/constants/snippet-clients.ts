import type { ITabItem } from "../../../shared/ui/tabs.tsx";

export const SnippetClients = {
  MCP_CLIENT: "mcp_client",
  OPENAI_SDK: "openai_sdk",
  MCP_CONFIG_FILE: "mcp_config_file",
} as const;

export type SnippetClient = (typeof SnippetClients)[keyof typeof SnippetClients];

export const CLIENT_LABELS: Record<SnippetClient, string> = {
  mcp_client: "MCP client",
  openai_sdk: "OpenAI SDK",
  mcp_config_file: "MCP config file",
};

export const SnippetLanguages = {
  PYTHON: "python",
  TYPESCRIPT: "typescript",
  CURL: "curl",
} as const;

export type SnippetLanguage = (typeof SnippetLanguages)[keyof typeof SnippetLanguages];

export const LANGUAGE_TAB_ITEMS: readonly ITabItem<SnippetLanguage>[] = [
  { id: SnippetLanguages.PYTHON, label: "Python" },
  { id: SnippetLanguages.TYPESCRIPT, label: "TypeScript" },
  { id: SnippetLanguages.CURL, label: "cURL" },
];
