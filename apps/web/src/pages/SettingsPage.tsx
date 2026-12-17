import { Activity, ArrowRight, Info, Keyboard, Palette, PencilLine } from "lucide-react";
import { useId } from "react";
import { Link, useSearchParams } from "react-router";

import { DESTINATIONS } from "@/app/navigation";
import { KeyboardShortcut } from "@/components/common/KeyboardShortcut";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel } from "@/components/common/Panel";
import { ThemeSelector } from "@/components/common/ThemeSelector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EditorPreferencesPanel } from "@/features/settings";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SHORTCUTS, type Shortcut } from "@/lib/shortcuts";
import { useLayoutStore } from "@/stores/layout-store";

const TABS = ["appearance", "editor", "keyboard", "about"] as const;
type SettingsTab = (typeof TABS)[number];

function isSettingsTab(value: string | null): value is SettingsTab {
  return TABS.some((tab) => tab === value);
}

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const tab: SettingsTab = isSettingsTab(requested) ? requested : "appearance";
  const { settings } = DESTINATIONS;

  return (
    <div className="flex flex-col gap-(--space-section)">
      <PageHeader title={settings.label} description={settings.description} icon={settings.icon} />
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setSearchParams({ tab: value }, { replace: true, preventScrollReset: true });
        }}
      >
        <TabsList aria-label="Settings sections">
          <TabsTrigger value="appearance">
            <Palette aria-hidden="true" />
            Appearance
          </TabsTrigger>
          <TabsTrigger value="editor">
            <PencilLine aria-hidden="true" />
            Editor
          </TabsTrigger>
          <TabsTrigger value="keyboard">
            <Keyboard aria-hidden="true" />
            Keyboard
          </TabsTrigger>
          <TabsTrigger value="about">
            <Info aria-hidden="true" />
            About
          </TabsTrigger>
        </TabsList>
        <TabsContent value="appearance">
          <AppearanceSettings />
        </TabsContent>
        <TabsContent value="editor" className="flex flex-col gap-(--space-section)">
          <EditorPreferencesPanel />
        </TabsContent>
        <TabsContent value="keyboard">
          <KeyboardSettings />
        </TabsContent>
        <TabsContent value="about">
          <AboutSettings />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function AppearanceSettings() {
  const sidebarCollapsed = useLayoutStore((state) => state.sidebarCollapsed);
  const setSidebarCollapsed = useLayoutStore((state) => state.setSidebarCollapsed);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const switchId = useId();
  const switchHintId = useId();

  return (
    <>
      <Panel
        title="Theme"
        description="System follows your device and switches automatically when it does."
      >
        <ThemeSelector />
      </Panel>
      <Panel title="Layout and motion">
        <div className="flex flex-col divide-y">
          <div className="flex items-center justify-between gap-6 pb-4">
            <div className="min-w-0">
              <Label htmlFor={switchId}>Collapse sidebar</Label>
              <p id={switchHintId} className="text-body-sm text-muted-foreground">
                Show icons only. Applies on screens 1024 px and wider.
              </p>
            </div>
            <Switch
              id={switchId}
              aria-describedby={switchHintId}
              checked={sidebarCollapsed}
              onCheckedChange={setSidebarCollapsed}
            />
          </div>
          <div className="flex items-center justify-between gap-6 pt-4">
            <div className="min-w-0">
              <p className="text-label text-foreground">Reduced motion</p>
              <p className="text-body-sm text-muted-foreground">
                PromptOS follows your system setting.{" "}
                {reducedMotion
                  ? "Animations and transitions are turned off."
                  : "Turn on “Reduce motion” in your system settings to stop animations."}
              </p>
            </div>
            <Badge variant={reducedMotion ? "primary" : "neutral"}>
              {reducedMotion ? "On" : "Off"}
            </Badge>
          </div>
        </div>
      </Panel>
    </>
  );
}

const SHORTCUT_LIST: readonly { action: string; shortcut: Shortcut }[] = [
  { action: "Open the command palette", shortcut: SHORTCUTS.commandPalette },
  { action: "Search the workspace", shortcut: SHORTCUTS.search },
  { action: "New note", shortcut: SHORTCUTS.newNote },
  { action: "New note (where the browser keeps ⌘/Ctrl+N)", shortcut: SHORTCUTS.newNoteFallback },
  { action: "Save the note now", shortcut: SHORTCUTS.save },
  { action: "Switch between editing and preview", shortcut: SHORTCUTS.togglePreview },
  { action: "Show or hide the explorer", shortcut: SHORTCUTS.toggleLeftPanel },
  { action: "Show or hide the inspector", shortcut: SHORTCUTS.toggleRightPanel },
  { action: "Bold", shortcut: { key: "b", mod: true } },
  { action: "Italic", shortcut: { key: "i", mod: true } },
  { action: "Undo", shortcut: { key: "z", mod: true } },
  { action: "Redo", shortcut: { key: "z", mod: true, shift: true } },
  { action: "Move between results and commands", shortcut: { key: "ArrowDown" } },
  { action: "Run the highlighted command", shortcut: { key: "Enter" } },
  { action: "Close a dialog, menu or panel", shortcut: { key: "Escape" } },
];

function KeyboardSettings() {
  return (
    <Panel
      title="Shortcuts"
      description="Editor shortcuts work while a note is open. ⌘/Ctrl+click follows a link in the editor. Custom bindings arrive in Phase 5."
    >
      <dl className="flex flex-col divide-y">
        {SHORTCUT_LIST.map(({ action, shortcut }) => (
          <div
            key={action}
            className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
          >
            <dt className="text-body text-foreground">{action}</dt>
            <dd>
              <KeyboardShortcut shortcut={shortcut} />
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const UPCOMING_SETTINGS: readonly { label: string; phase: number }[] = [
  { label: "Account, sessions and access tokens", phase: 3 },
  { label: "Vault location and starter templates", phase: 3 },
  { label: "Custom keyboard shortcuts", phase: 5 },
  { label: "AI providers, keys and models", phase: 9 },
  { label: "Offline storage and sync", phase: 11 },
];

function AboutSettings() {
  return (
    <>
      <Panel title="PromptOS">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-body">
          <dt className="text-muted-foreground">Web app version</dt>
          <dd className="font-mono text-code text-foreground">{__APP_VERSION__}</dd>
          <dt className="text-muted-foreground">API and services</dt>
          <dd>
            <Button asChild variant="link" className="h-auto p-0">
              <Link to={DESTINATIONS.system.path}>
                <Activity aria-hidden="true" />
                View system status
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </dd>
        </dl>
      </Panel>
      <Panel
        title="Coming to Settings"
        description="Each section appears with the phase that delivers it."
      >
        <ul className="flex flex-col divide-y">
          {UPCOMING_SETTINGS.map(({ label, phase }) => (
            <li
              key={label}
              className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <span className="text-body text-foreground">{label}</span>
              <Badge variant="outline">Phase {phase}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
