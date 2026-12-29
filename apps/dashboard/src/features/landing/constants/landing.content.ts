export interface ILandingNavContent {
  readonly signInLabel: string;
  readonly getStartedLabel: string;
}

export interface ILandingHeroContent {
  readonly badge: string;
  readonly announcement: string;
  readonly titleLine1: string;
  readonly titleLine2: string;
  readonly lead: string;
  readonly startFreeLabel: string;
  readonly installCommand: string;
  readonly installAriaLabel: string;
  readonly footnote: string;
}

export interface IProductShotSidebarItem {
  readonly id: string;
  readonly label: string;
  readonly active?: boolean;
  readonly count?: string;
}

export interface IProductShotSidebarGroup {
  readonly label: string;
  readonly items: readonly IProductShotSidebarItem[];
}

export interface IProductShotKpi {
  readonly label: string;
  readonly value: string;
  readonly delta?: string;
  readonly deltaTone?: "approved" | "neutral";
}

export interface IProductShotTableRow {
  readonly time: string;
  readonly agent: string;
  readonly tool: string;
  readonly decision: string;
  readonly decisionTone: "Approved" | "Blocked" | "Held" | "Info";
  readonly rule: string;
  readonly latency: string;
}

export interface ILandingProductShotContent {
  readonly url: string;
  readonly workspaceName: string;
  readonly workspaceInitial: string;
  readonly workspaceEnv: string;
  readonly userName: string;
  readonly userInitials: string;
  readonly userMeta: string;
  readonly sidebarGroups: readonly IProductShotSidebarGroup[];
  readonly pageTitle: string;
  readonly pageSubtitle: string;
  readonly liveLabel: string;
  readonly timeRanges: readonly string[];
  readonly activeTimeRange: string;
  readonly kpis: readonly IProductShotKpi[];
  readonly tableHeaders: readonly string[];
  readonly tableRows: readonly IProductShotTableRow[];
}

export interface ILandingWorksWithContent {
  readonly label: string;
  readonly items: readonly string[];
}

export interface IHowItWorksDecision {
  readonly label: string;
  readonly badge: string;
  readonly tone: "Approved" | "Held" | "Blocked" | "Info";
}

export interface IHowItWorksAuditLine {
  readonly seq: string;
  readonly text: string;
}

export interface ILandingHowItWorksContent {
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly step1: {
    readonly number: string;
    readonly title: string;
    readonly description: string;
    readonly filename: string;
    readonly code: string;
  };
  readonly step2: {
    readonly number: string;
    readonly title: string;
    readonly description: string;
    readonly decisions: readonly IHowItWorksDecision[];
  };
  readonly step3: {
    readonly number: string;
    readonly title: string;
    readonly description: string;
    readonly auditLines: readonly IHowItWorksAuditLine[];
    readonly verifiedText: string;
  };
}

export interface ILandingFeatureItem {
  readonly id:
    | "rules"
    | "approvals"
    | "privacy"
    | "limits"
    | "diff"
    | "audit";
  readonly title: string;
  readonly description: string;
}

export interface ILandingFeaturesContent {
  readonly eyebrow: string;
  readonly title: string;
  readonly items: readonly ILandingFeatureItem[];
}

export interface ILandingApprovalSample {
  readonly title: string;
  readonly subtitle: string;
  readonly countdown: string;
  readonly countdownSuffix: string;
}

export interface ILandingApprovalsBandContent {
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly cards: readonly ILandingApprovalSample[];
}

export interface ILandingDevelopersContent {
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly points: readonly string[];
  readonly filename: string;
  readonly code: string;
}

export interface ILandingCtaContent {
  readonly title: string;
  readonly lead: string;
  readonly buttonLabel: string;
}

export interface ILandingFooterContent {
  readonly tagline: string;
  readonly copyright: string;
}

export const LANDING_NAV: ILandingNavContent = {
  signInLabel: "Sign in",
  getStartedLabel: "Get started",
};

export const LANDING_HERO: ILandingHeroContent = {
  badge: "New",
  announcement: "Approvals in Slack, decided in seconds",
  titleLine1: "Every agent call,",
  titleLine2: "checked before it runs.",
  lead: "Vetoflux sits between your AI agents and the tools they call. Safe calls flow through, risky ones wait for a person, and the rest are stopped — with every decision on the record.",
  startFreeLabel: "Start free",
  installCommand: "export VETOFLUX_URL=https://gateway.vetoflux.dev",
  installAriaLabel: "Copy VETOFLUX_URL export command",
  footnote: "Free for 100k checked calls a month · No card needed · MCP and OpenAI-compatible",
};

export const LANDING_PRODUCT_SHOT: ILandingProductShotContent = {
  url: "app.vetoflux.dev/w/acmepay/activity",
  workspaceName: "Acme Pay",
  workspaceInitial: "A",
  workspaceEnv: "acmepay · Owner",
  userName: "Arjun Menon",
  userInitials: "AM",
  userMeta: "Owner · arjun@acmepay.in",
  sidebarGroups: [
    {
      label: "Monitor",
      items: [
        { id: "activity", label: "Activity", active: true },
        { id: "approvals", label: "Approvals", count: "4" },
        { id: "alerts", label: "Alerts", count: "2" },
      ],
    },
    {
      label: "Configure",
      items: [
        { id: "agents", label: "Agents" },
        { id: "upstreams", label: "Upstreams" },
        { id: "tools", label: "Tools", count: "3" },
        { id: "policies", label: "Policies" },
      ],
    },
    {
      label: "Analyze",
      items: [
        { id: "insights", label: "Insights" },
        { id: "audit", label: "Audit" },
      ],
    },
  ],
  pageTitle: "Activity",
  pageSubtitle: "Every agent call and what the gateway decided",
  liveLabel: "Live",
  timeRanges: ["24 h", "7 days", "30 days", "90 days"],
  activeTimeRange: "7 days",
  kpis: [
    { label: "Calls · 24 h", value: "12,480", delta: "+6.2%", deltaTone: "approved" },
    { label: "Blocked", value: "61", delta: "0.5% of calls", deltaTone: "neutral" },
    { label: "Waiting for approval", value: "4", delta: "oldest 1:12 left", deltaTone: "neutral" },
    { label: "Spend today", value: "$20.90", delta: "of $40 workspace budget", deltaTone: "neutral" },
  ],
  tableHeaders: ["Time", "Agent", "Tool", "Decision", "Rule", "Latency"],
  tableRows: [
    {
      time: "13:51:41",
      agent: "support-bot",
      tool: "create_refund",
      decision: "Approved",
      decisionTone: "Approved",
      rule: "refund-over-limit",
      latency: "75.2 s",
    },
    {
      time: "13:51:09",
      agent: "support-bot",
      tool: "delete_customer",
      decision: "Blocked",
      decisionTone: "Blocked",
      rule: "block-delete-customer",
      latency: "4 ms",
    },
    {
      time: "13:50:31",
      agent: "ops-copilot",
      tool: "send_email",
      decision: "Held",
      decisionTone: "Held",
      rule: "hold-outbound-after-outside",
      latency: "—",
    },
    {
      time: "13:50:12",
      agent: "support-bot",
      tool: "get_customer",
      decision: "Allowed",
      decisionTone: "Info",
      rule: "mask-pii",
      latency: "12 ms",
    },
    {
      time: "13:49:48",
      agent: "support-bot-staging",
      tool: "list_orders",
      decision: "Allowed",
      decisionTone: "Approved",
      rule: "—",
      latency: "10 ms",
    },
    {
      time: "13:49:21",
      agent: "ops-copilot",
      tool: "search_tickets",
      decision: "Blocked",
      decisionTone: "Blocked",
      rule: "loop breaker",
      latency: "3 ms",
    },
  ],
};

export const LANDING_WORKS_WITH: ILandingWorksWithContent = {
  label: "Works with",
  items: [
    "MCP servers (Streamable HTTP, SSE)",
    "OpenAI-compatible APIs",
    "LangChain / LangGraph",
    "OpenAI Agents SDK",
    "Anthropic SDK",
    "MCP config files",
  ],
};

export const LANDING_HOW_IT_WORKS: ILandingHowItWorksContent = {
  eyebrow: "HOW IT WORKS",
  title: "One gateway between agents and tools",
  lead: "Point your agents at Vetoflux instead of the server. Nothing else in your stack changes.",
  step1: {
    number: "01",
    title: "Connect",
    description:
      "Swap the server URL for your Vetoflux URL and add an agent key. Two lines of config.",
    filename: "mcp.json",
    code: "'url': 'https://gateway.vetoflux.dev/mcp/acme-commerce',\n'Authorization': 'Bearer vf_live_8f2c…'",
  },
  step2: {
    number: "02",
    title: "Decide",
    description:
      "Each call runs through your rules in a few milliseconds: allow, hold for a person, or block. Personal data is swapped for placeholders.",
    decisions: [
      { label: "get_customer", badge: "Allowed", tone: "Approved" },
      { label: "send_email → ext-mail.io", badge: "Held", tone: "Held" },
      { label: "execute_sql DROP TABLE", badge: "Blocked", tone: "Blocked" },
      { label: "email in result", badge: "Masked", tone: "Info" },
    ],
  },
  step3: {
    number: "03",
    title: "Prove",
    description:
      "Every decision lands in a tamper-evident audit log, with costs and insights per agent.",
    auditLines: [
      { seq: "231493", text: "approval.approved · Priya" },
      { seq: "231494", text: "decision.recorded · forwarded" },
      { seq: "231495", text: "decision.recorded · hash 9c1e…" },
    ],
    verifiedText: "Chain verified 02:00 today",
  },
};

export const LANDING_FEATURES: ILandingFeaturesContent = {
  eyebrow: "WHAT YOU GET",
  title: "Guardrails your security and finance teams will sign off on",
  items: [
    {
      id: "rules",
      title: "Rules as code",
      description:
        "Write policies in CEL, test them on a sample call, and replay them on real traffic before you publish.",
    },
    {
      id: "approvals",
      title: "Human approvals",
      description:
        "Hold risky calls for a person. Approve in Slack or the dashboard; the agent gets the answer in seconds.",
    },
    {
      id: "privacy",
      title: "Private data stays private",
      description:
        "Emails, phone numbers, cards, PAN and Aadhaar are swapped for placeholders before a model or tool log ever sees them.",
    },
    {
      id: "limits",
      title: "Spend and loop limits",
      description:
        "Dollar budgets per agent, conversation and workspace for model calls through Vetoflux, daily call limits for the rest. Runaway loops are stopped automatically.",
    },
    {
      id: "diff",
      title: "Tool change detection",
      description:
        "If a tool’s description or schema changes after you approved it, Vetoflux holds it until someone reviews the diff.",
    },
    {
      id: "audit",
      title: "Tamper-evident audit",
      description:
        "A hash-chained record of every decision, with signed daily checkpoints and verified exports for auditors.",
    },
  ],
};

export const LANDING_APPROVALS_BAND: ILandingApprovalsBandContent = {
  eyebrow: "HUMAN IN THE LOOP",
  title: "A person decides, not a prompt",
  lead: "When a rule says “ask first”, Vetoflux holds the call and posts a card to the right channel. Approve or reject with a note — the agent continues or explains the refusal to the user.",
  cards: [
    {
      title: "Refund INR 2,500 · order 881",
      subtitle: "support-bot → create_refund · refund-over-limit",
      countdown: "1:40",
      countdownSuffix: "left to decide",
    },
    {
      title: "Email after reading outside content",
      subtitle: "ops-copilot → send_email · hold-outbound-after-outside",
      countdown: "1:40",
      countdownSuffix: "left to decide",
    },
  ],
};

export const LANDING_DEVELOPERS: ILandingDevelopersContent = {
  eyebrow: "FOR DEVELOPERS",
  title: "A few lines to protect an agent",
  lead: "Point your MCP client or OpenAI-compatible SDK at Vetoflux and add an agent key. Blocked calls come back as plain errors your agent can explain to the user.",
  points: [
    "MCP over Streamable HTTP and SSE",
    "OpenAI-compatible /v1/chat/completions",
    "Local stdio wrapper for local servers",
  ],
  filename: "agent.py",
  code: `from openai import OpenAI

client = OpenAI(
    base_url='https://gateway.vetoflux.dev/v1',
    api_key=os.environ['VETOFLUX_API_KEY'],
)

# model calls now get budgets and PII placeholders`,
};

export const LANDING_CTA: ILandingCtaContent = {
  title: "Put a veto between your agents and production",
  lead: "Free up to 100k checked calls a month. Most teams protect their first agent in under 10 minutes.",
  buttonLabel: "Start free",
};

export const LANDING_FOOTER: ILandingFooterContent = {
  tagline: "Approvals, guardrails and an audit trail for AI agents in production.",
  copyright: "© 2026 Vetoflux",
};
