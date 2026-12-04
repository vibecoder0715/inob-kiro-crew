import { useAppApi, useChatLauncher, useNotify } from "@kirocrew/app-sdk";
import {
  Badge,
  Btn,
  Card,
  CardTitle,
  EmptyState,
  ErrorNotice,
  Input,
  PageHeader,
  StatCard,
} from "@kirocrew/app-sdk/ui";
import { useCallback, useEffect, useState, type FormEvent } from "react";

const API = "/apps/inob-builder/api";

interface PackageInfo {
  name: string;
  version: string;
  description: string;
  kind: "skeleton" | "tools";
  path: string;
  built: boolean;
}

interface ObjectInfo {
  id: string;
  name: string;
  model: string;
  idleAction: string | null;
  voiceProvider: string;
  aiEnabled: boolean;
  brainProviders: number;
  kind: "object" | "blueprint";
  file: string;
}

interface WorkspaceStatus {
  status: string;
  app: string;
  version: string;
  root: string;
  nodeVersion: string;
  nodeModulesPresent: boolean;
  distBuilt: boolean;
  packages: PackageInfo[];
  objects: ObjectInfo[];
  references: string[];
}

interface CheckResult {
  ok: boolean;
  exitCode?: number;
  built?: boolean;
  output: string;
  label: string;
}

const PROMPT_TEMPLATES = [
  {
    title: "3D Talking VRM/GLB Companion",
    prompt:
      "Use skills/inob-dev/SKILL.md and create a Vite TypeScript app in a new workspace folder using @inob/runtime and @inob/tools/ui for a 3D talking character defined in skeleton/objects/. Configure Gemini + Ollama fallback and Web Speech / Kokoro fallback.",
  },
  {
    title: "Webcam Gesture & Motion Arena",
    prompt:
      "Read skills/inob-dev/references/camera-vision.md and runtime-api.md. Build a mini interactive game in TypeScript on @inob/runtime using createCameraPipeline (with mouse/keyboard fallback), MotionPromptBuffer, and HP/score state.",
  },
  {
    title: "2D Sprite Pet with Voice STT",
    prompt:
      "Read skills/inob-dev/references/blender-vrm.md and stt-mic.md. Scaffold a 2D sprite object.yaml and TypeScript app using @inob/tools/stt with echo-safe microphone capture.",
  },
];

export default function InobBuilderApp() {
  const api = useAppApi();
  const launcher = useChatLauncher();
  const notify = useNotify();

  const [status, setStatus] = useState<WorkspaceStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);

  const loadStatus = useCallback(async () => {
    setError(null);
    try {
      const data = await api.get<WorkspaceStatus>(`${API}/status`);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const launchBuilderPrompt = (prompt: string) => {
    if (typeof launcher?.openChat === "function") {
      launcher.openChat({
        agent: "inob-builder",
        message: prompt,
        autoSend: false,
      });
      notify("Opened draft chat with inob-builder", "success");
      return;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(prompt);
    }
    notify("Prompt copied to clipboard for @inob-builder", "info");
  };

  const handleCreateObject = async (e: FormEvent) => {
    e.preventDefault();
    const id = newId.trim();
    if (!id) {
      notify("Enter a lowercase kebab-case object id first", "error");
      return;
    }
    setBusy("create");
    try {
      const res = await api.post<{ ok: boolean; file?: string; error?: string }>(`${API}/objects`, {
        id,
        displayName: newName.trim() || undefined,
      });
      if (res?.ok) {
        notify(`Created ${res.file ?? id}`, "success");
        setNewId("");
        setNewName("");
        await loadStatus();
      } else {
        notify(res?.error ?? "Failed to create object", "error");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };

  const runCheck = async (endpoint: "boundaries" | "validate", label: string) => {
    setBusy(endpoint);
    try {
      const res = await api.post<Omit<CheckResult, "label">>(`${API}/${endpoint}`, {});
      setCheckResult({ ...res, label });
      notify(`${label}: ${res.ok ? "passed" : "needs attention"}`, res.ok ? "success" : "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCheckResult({ ok: false, output: msg, label });
      notify(msg, "error");
    } finally {
      setBusy(null);
    }
  };

  const packages = status?.packages ?? [];
  const objects = status?.objects ?? [];
  const builtCount = packages.filter((p) => p.built).length;
  const userObjects = objects.filter((o) => o.kind === "object");

  return (
    <>
      <PageHeader
        title="inob Builder"
        subtitle="Lean skeleton + tools workspace for AI builders creating custom 2D/3D interactive apps"
        actions={
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <Btn variant="secondary" size="sm" onClick={() => void loadStatus()} disabled={loading || busy !== null}>
              Refresh
            </Btn>
            <Btn
              variant="primary"
              size="sm"
              onClick={() =>
                launchBuilderPrompt(
                  "Follow AI.md and skills/inob-dev/SKILL.md to inspect my workspace and help me build a new interactive 2D/3D character app on the inob skeleton.",
                )
              }
            >
              Ask @inob-builder
            </Btn>
          </div>
        }
      />

      <div className="px-6 pb-8 overflow-y-auto flex-1 min-h-0" style={{ display: "grid", gap: "16px" }}>
        {error && <ErrorNotice variant="block" message={error} />}

        <div className="grid gap-3.5 grid-cols-[repeat(auto-fit,minmax(160px,1fr))]">
          <StatCard label="Workspace Packages" value={packages.length} detail={`${builtCount}/${packages.length} compiled`} accent />
          <StatCard label="Custom Objects" value={userObjects.length} detail={`${objects.length} total incl. sample`} />
          <StatCard
            label="TypeScript Build"
            value={status?.distBuilt ? "Compiled" : "Source Only"}
            detail={status?.nodeModulesPresent ? "node_modules ready" : "run npm install && npm run build"}
          />
          <StatCard label="Skill Guides" value={status?.references?.length ?? 7} detail="skills/inob-dev/references" />
        </div>

        <Card>
          <CardTitle>Scaffold New Character (`object.yaml`)</CardTitle>
          <p className="text-sm text-muted" style={{ marginBottom: "12px" }}>
            Creates <code>skeleton/objects/&lt;id&gt;/object.yaml</code> from <code>sample.yaml</code>. Drop your{" "}
            <code>model.glb</code>, <code>model.vrm</code>, or 2D sprite sheet inside that folder, then customize it with{" "}
            <code>@inob-builder</code>.
          </p>
          <form
            onSubmit={handleCreateObject}
            style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}
          >
            <Input
              placeholder="object id (e.g. cyber-fox)"
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
              aria-label="Object id"
              style={{ minWidth: "200px", flex: "1 1 200px" }}
            />
            <Input
              placeholder="Display Name (optional)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              aria-label="Display name"
              style={{ minWidth: "200px", flex: "1 1 200px" }}
            />
            <Btn type="submit" variant="primary" disabled={busy !== null}>
              {busy === "create" ? "Creating..." : "Create Blueprint"}
            </Btn>
            <Btn
              type="button"
              variant="secondary"
              disabled={busy !== null}
              onClick={() => void runCheck("boundaries", "Package Boundaries")}
            >
              {busy === "boundaries" ? "Checking..." : "Check Boundaries"}
            </Btn>
            <Btn
              type="button"
              variant="secondary"
              disabled={busy !== null}
              onClick={() => void runCheck("validate", "Asset Validation")}
            >
              {busy === "validate" ? "Validating..." : "Validate Assets"}
            </Btn>
          </form>

          {checkResult && (
            <div
              style={{
                marginTop: "12px",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1px solid var(--border, rgba(255,255,255,0.12))",
                background: "rgba(0,0,0,0.18)",
                fontFamily: "monospace",
                fontSize: "12px",
                whiteSpace: "pre-wrap",
              }}
            >
              <div style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "6px" }}>
                <strong>{checkResult.label}</strong>
                <Badge variant={checkResult.ok ? "ok" : "warn"}>
                  {checkResult.ok ? "PASS" : "CHECK"}
                </Badge>
              </div>
              {checkResult.output}
            </div>
          )}
        </Card>

        <Card>
          <CardTitle>Objects &amp; Blueprints</CardTitle>
          {objects.length === 0 ? (
            <EmptyState
              title="No objects found"
              description="Use Create Blueprint above or npm run new:object -- <id> to scaffold your first character."
            />
          ) : (
            <table className="w-full border-collapse table-striped">
              <thead>
                <tr>
                  <th className="text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium">
                    Character
                  </th>
                  <th className="text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium">
                    Model
                  </th>
                  <th className="text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium">
                    Voice / AI
                  </th>
                  <th className="text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium">
                    Kind
                  </th>
                  <th className="text-right text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {objects.map((obj) => (
                  <tr key={obj.file}>
                    <td className="px-2.5 py-2 text-sm">
                      <strong>{obj.name}</strong>{" "}
                      <span className="text-muted">({obj.id})</span>
                      <div className="text-[12px] text-muted">{obj.file}</div>
                    </td>
                    <td className="px-2.5 py-2 text-sm">{obj.model}</td>
                    <td className="px-2.5 py-2 text-sm">
                      voice: {obj.voiceProvider} • {obj.brainProviders} brain(s)
                    </td>
                    <td className="px-2.5 py-2">
                      <Badge variant={obj.kind === "object" ? "ok" : "default"}>{obj.kind}</Badge>
                    </td>
                    <td className="px-2.5 py-2" style={{ textAlign: "right" }}>
                      <Btn
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          launchBuilderPrompt(
                            `Customize ${obj.file} (${obj.name}) using skills/inob-dev/SKILL.md and wire it into an interactive @inob/runtime app.`,
                          )
                        }
                      >
                        Customize
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card>
          <CardTitle>Quick Builder Prompts</CardTitle>
          <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]" style={{ marginTop: "8px" }}>
            {PROMPT_TEMPLATES.map((tpl) => (
              <div
                key={tpl.title}
                style={{
                  padding: "12px",
                  borderRadius: "8px",
                  border: "1px solid var(--border, rgba(255,255,255,0.12))",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, marginBottom: "4px" }}>{tpl.title}</div>
                  <p className="text-sm text-muted">{tpl.prompt}</p>
                </div>
                <Btn variant="secondary" size="sm" onClick={() => launchBuilderPrompt(tpl.prompt)}>
                  Draft in Chat
                </Btn>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardTitle>Included Skeleton &amp; Tool Packages</CardTitle>
          <div className="grid gap-2.5 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]" style={{ marginTop: "8px" }}>
            {packages.map((pkg) => (
              <div
                key={pkg.name}
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid var(--border, rgba(255,255,255,0.12))",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <strong>{pkg.name}</strong>
                  <Badge variant={pkg.built ? "ok" : "default"}>
                    {pkg.kind} {pkg.built ? "• built" : ""}
                  </Badge>
                </div>
                <div className="text-[12px] text-muted" style={{ marginTop: "4px" }}>
                  {pkg.path}
                </div>
                {pkg.description && (
                  <p className="text-sm text-muted" style={{ marginTop: "6px" }}>
                    {pkg.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
