import {
  Activity,
  Bot,
  ChartColumn,
  FolderOpen,
  LayoutDashboard,
  Network,
  Settings,
  SquareTerminal,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/**
 * The app's destinations, defined once. Sidebar, Rail, BottomNav, the navigation sheet,
 * the route table and the command palette all read this list.
 */
export interface Destination {
  id: DestinationId;
  path: string;
  /** Full name (sidebar, page title, tooltips). */
  label: string;
  /** Short name for tight spaces (bottom tab bar); must be contained in `label`. */
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  /** Roadmap phase that delivers the feature, while the page is still a shell. */
  availableInPhase?: number;
}

export type DestinationId =
  | "dashboard"
  | "vault"
  | "prompts"
  | "graph"
  | "analytics"
  | "assistant"
  | "automation"
  | "settings"
  | "system";

export const DESTINATIONS = {
  dashboard: {
    id: "dashboard",
    path: "/",
    label: "Dashboard",
    shortLabel: "Dashboard",
    description: "Your workspace at a glance.",
    icon: LayoutDashboard,
    availableInPhase: 8,
  },
  vault: {
    id: "vault",
    path: "/vault",
    label: "Vault",
    shortLabel: "Vault",
    description: "Markdown notes, folders and attachments, stored as plain files.",
    icon: FolderOpen,
    availableInPhase: 4,
  },
  prompts: {
    id: "prompts",
    path: "/prompts",
    label: "Prompts",
    shortLabel: "Prompts",
    description: "A library of reusable prompts with variables, versions and usage history.",
    icon: SquareTerminal,
    availableInPhase: 4,
  },
  graph: {
    id: "graph",
    path: "/graph",
    label: "Knowledge Graph",
    shortLabel: "Graph",
    description: "How your notes connect through links and tags.",
    icon: Network,
    availableInPhase: 6,
  },
  analytics: {
    id: "analytics",
    path: "/analytics",
    label: "Analytics",
    shortLabel: "Analytics",
    description: "Trends in your writing, prompts and AI usage, computed from your own records.",
    icon: ChartColumn,
    availableInPhase: 8,
  },
  assistant: {
    id: "assistant",
    path: "/assistant",
    label: "AI Assistant",
    shortLabel: "Assistant",
    description: "Chat with your choice of model, grounded in the notes you select.",
    icon: Bot,
    availableInPhase: 9,
  },
  automation: {
    id: "automation",
    path: "/automation",
    label: "Automation Studio",
    shortLabel: "Automation",
    description: "Visual workflows triggered by schedules, webhooks and vault events.",
    icon: Workflow,
    availableInPhase: 10,
  },
  settings: {
    id: "settings",
    path: "/settings",
    label: "Settings",
    shortLabel: "Settings",
    description: "Appearance, shortcuts and, later, your account, vault and AI providers.",
    icon: Settings,
  },
  system: {
    id: "system",
    path: "/system",
    label: "System status",
    shortLabel: "Status",
    description: "Live connectivity between this app, the PromptOS API and its dependencies.",
    icon: Activity,
  },
} as const satisfies Record<DestinationId, Destination>;

/** The eight primary sections, in navigation order. */
export const PRIMARY_NAVIGATION: readonly Destination[] = [
  DESTINATIONS.dashboard,
  DESTINATIONS.vault,
  DESTINATIONS.prompts,
  DESTINATIONS.graph,
  DESTINATIONS.analytics,
  DESTINATIONS.assistant,
  DESTINATIONS.automation,
];

/** Pinned at the bottom of the sidebar and rail. Settings completes the eight sections. */
export const SECONDARY_NAVIGATION: readonly Destination[] = [
  DESTINATIONS.settings,
  DESTINATIONS.system,
];

/**
 * Mobile tab bar (spec §7: Dashboard, Vault, Capture, Assistant, More). Quick capture ships
 * in Phase 5; until then Prompts takes its slot. Everything else is under "More".
 */
export const MOBILE_TABS: readonly Destination[] = [
  DESTINATIONS.dashboard,
  DESTINATIONS.vault,
  DESTINATIONS.prompts,
  DESTINATIONS.assistant,
];

/** True when `pathname` is inside `destination` (the dashboard only matches "/"). */
export function isDestinationActive(destination: Destination, pathname: string): boolean {
  if (destination.path === "/") return pathname === "/";
  return pathname === destination.path || pathname.startsWith(`${destination.path}/`);
}
