import { jsxs, Fragment, jsx } from "react/jsx-runtime";
import { useAppApi, useChatLauncher, useNotify } from "@kirocrew/app-sdk";
import { PageHeader, Btn, ErrorNotice, StatCard, Card, CardTitle, Input, Badge, EmptyState } from "@kirocrew/app-sdk/ui";
import { useState, useCallback, useEffect } from "react";
const API = "/apps/inob-builder/api";
const PROMPT_TEMPLATES = [
  {
    title: "3D Talking VRM/GLB Companion",
    prompt: "Use skills/inob-dev/SKILL.md and create a Vite TypeScript app in a new workspace folder using @inob/runtime and @inob/tools/ui for a 3D talking character defined in skeleton/objects/. Configure Gemini + Ollama fallback and Web Speech / Kokoro fallback."
  },
  {
    title: "Webcam Gesture & Motion Arena",
    prompt: "Read skills/inob-dev/references/camera-vision.md and runtime-api.md. Build a mini interactive game in TypeScript on @inob/runtime using createCameraPipeline (with mouse/keyboard fallback), MotionPromptBuffer, and HP/score state."
  },
  {
    title: "2D Sprite Pet with Voice STT",
    prompt: "Read skills/inob-dev/references/blender-vrm.md and stt-mic.md. Scaffold a 2D sprite object.yaml and TypeScript app using @inob/tools/stt with echo-safe microphone capture."
  }
];
function InobBuilderApp() {
  var _a;
  const api = useAppApi();
  const launcher = useChatLauncher();
  const notify = useNotify();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(null);
  const [checkResult, setCheckResult] = useState(null);
  const loadStatus = useCallback(async () => {
    setError(null);
    try {
      const data = await api.get(`${API}/status`);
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
  const launchBuilderPrompt = (prompt) => {
    if (typeof (launcher == null ? void 0 : launcher.openChat) === "function") {
      launcher.openChat({
        agent: "inob-builder",
        message: prompt,
        autoSend: false
      });
      notify("Opened draft chat with inob-builder", "success");
      return;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(prompt);
    }
    notify("Prompt copied to clipboard for @inob-builder", "info");
  };
  const handleCreateObject = async (e) => {
    e.preventDefault();
    const id = newId.trim();
    if (!id) {
      notify("Enter a lowercase kebab-case object id first", "error");
      return;
    }
    setBusy("create");
    try {
      const res = await api.post(`${API}/objects`, {
        id,
        displayName: newName.trim() || void 0
      });
      if (res == null ? void 0 : res.ok) {
        notify(`Created ${res.file ?? id}`, "success");
        setNewId("");
        setNewName("");
        await loadStatus();
      } else {
        notify((res == null ? void 0 : res.error) ?? "Failed to create object", "error");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };
  const runCheck = async (endpoint, label) => {
    setBusy(endpoint);
    try {
      const res = await api.post(`${API}/${endpoint}`, {});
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
  const packages = (status == null ? void 0 : status.packages) ?? [];
  const objects = (status == null ? void 0 : status.objects) ?? [];
  const builtCount = packages.filter((p) => p.built).length;
  const userObjects = objects.filter((o) => o.kind === "object");
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx(
      PageHeader,
      {
        title: "inob Builder",
        subtitle: "Lean skeleton + tools workspace for AI builders creating custom 2D/3D interactive apps",
        actions: /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: "8px", alignItems: "center" }, children: [
          /* @__PURE__ */ jsx(Btn, { variant: "secondary", size: "sm", onClick: () => void loadStatus(), disabled: loading || busy !== null, children: "Refresh" }),
          /* @__PURE__ */ jsx(
            Btn,
            {
              variant: "primary",
              size: "sm",
              onClick: () => launchBuilderPrompt(
                "Follow AI.md and skills/inob-dev/SKILL.md to inspect my workspace and help me build a new interactive 2D/3D character app on the inob skeleton."
              ),
              children: "Ask @inob-builder"
            }
          )
        ] })
      }
    ),
    /* @__PURE__ */ jsxs("div", { className: "px-6 pb-8 overflow-y-auto flex-1 min-h-0", style: { display: "grid", gap: "16px" }, children: [
      error && /* @__PURE__ */ jsx(ErrorNotice, { variant: "block", message: error }),
      /* @__PURE__ */ jsxs("div", { className: "grid gap-3.5 grid-cols-[repeat(auto-fit,minmax(160px,1fr))]", children: [
        /* @__PURE__ */ jsx(StatCard, { label: "Workspace Packages", value: packages.length, detail: `${builtCount}/${packages.length} compiled`, accent: true }),
        /* @__PURE__ */ jsx(StatCard, { label: "Custom Objects", value: userObjects.length, detail: `${objects.length} total incl. sample` }),
        /* @__PURE__ */ jsx(
          StatCard,
          {
            label: "TypeScript Build",
            value: (status == null ? void 0 : status.distBuilt) ? "Compiled" : "Source Only",
            detail: (status == null ? void 0 : status.nodeModulesPresent) ? "node_modules ready" : "run npm install && npm run build"
          }
        ),
        /* @__PURE__ */ jsx(StatCard, { label: "Skill Guides", value: ((_a = status == null ? void 0 : status.references) == null ? void 0 : _a.length) ?? 7, detail: "skills/inob-dev/references" })
      ] }),
      /* @__PURE__ */ jsxs(Card, { children: [
        /* @__PURE__ */ jsx(CardTitle, { children: "Scaffold New Character (`object.yaml`)" }),
        /* @__PURE__ */ jsxs("p", { className: "text-sm text-muted", style: { marginBottom: "12px" }, children: [
          "Creates ",
          /* @__PURE__ */ jsx("code", { children: "skeleton/objects/<id>/object.yaml" }),
          " from ",
          /* @__PURE__ */ jsx("code", { children: "sample.yaml" }),
          ". Drop your",
          " ",
          /* @__PURE__ */ jsx("code", { children: "model.glb" }),
          ", ",
          /* @__PURE__ */ jsx("code", { children: "model.vrm" }),
          ", or 2D sprite sheet inside that folder, then customize it with",
          " ",
          /* @__PURE__ */ jsx("code", { children: "@inob-builder" }),
          "."
        ] }),
        /* @__PURE__ */ jsxs(
          "form",
          {
            onSubmit: handleCreateObject,
            style: { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" },
            children: [
              /* @__PURE__ */ jsx(
                Input,
                {
                  placeholder: "object id (e.g. cyber-fox)",
                  value: newId,
                  onChange: (e) => setNewId(e.target.value),
                  "aria-label": "Object id",
                  style: { minWidth: "200px", flex: "1 1 200px" }
                }
              ),
              /* @__PURE__ */ jsx(
                Input,
                {
                  placeholder: "Display Name (optional)",
                  value: newName,
                  onChange: (e) => setNewName(e.target.value),
                  "aria-label": "Display name",
                  style: { minWidth: "200px", flex: "1 1 200px" }
                }
              ),
              /* @__PURE__ */ jsx(Btn, { type: "submit", variant: "primary", disabled: busy !== null, children: busy === "create" ? "Creating..." : "Create Blueprint" }),
              /* @__PURE__ */ jsx(
                Btn,
                {
                  type: "button",
                  variant: "secondary",
                  disabled: busy !== null,
                  onClick: () => void runCheck("boundaries", "Package Boundaries"),
                  children: busy === "boundaries" ? "Checking..." : "Check Boundaries"
                }
              ),
              /* @__PURE__ */ jsx(
                Btn,
                {
                  type: "button",
                  variant: "secondary",
                  disabled: busy !== null,
                  onClick: () => void runCheck("validate", "Asset Validation"),
                  children: busy === "validate" ? "Validating..." : "Validate Assets"
                }
              )
            ]
          }
        ),
        checkResult && /* @__PURE__ */ jsxs(
          "div",
          {
            style: {
              marginTop: "12px",
              padding: "10px 12px",
              borderRadius: "8px",
              border: "1px solid var(--border, rgba(255,255,255,0.12))",
              background: "rgba(0,0,0,0.18)",
              fontFamily: "monospace",
              fontSize: "12px",
              whiteSpace: "pre-wrap"
            },
            children: [
              /* @__PURE__ */ jsxs("div", { style: { display: "flex", gap: "8px", alignItems: "center", marginBottom: "6px" }, children: [
                /* @__PURE__ */ jsx("strong", { children: checkResult.label }),
                /* @__PURE__ */ jsx(Badge, { variant: checkResult.ok ? "ok" : "warn", children: checkResult.ok ? "PASS" : "CHECK" })
              ] }),
              checkResult.output
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsxs(Card, { children: [
        /* @__PURE__ */ jsx(CardTitle, { children: "Objects & Blueprints" }),
        objects.length === 0 ? /* @__PURE__ */ jsx(
          EmptyState,
          {
            title: "No objects found",
            description: "Use Create Blueprint above or npm run new:object -- <id> to scaffold your first character."
          }
        ) : /* @__PURE__ */ jsxs("table", { className: "w-full border-collapse table-striped", children: [
          /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("th", { className: "text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium", children: "Character" }),
            /* @__PURE__ */ jsx("th", { className: "text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium", children: "Model" }),
            /* @__PURE__ */ jsx("th", { className: "text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium", children: "Voice / AI" }),
            /* @__PURE__ */ jsx("th", { className: "text-left text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium", children: "Kind" }),
            /* @__PURE__ */ jsx("th", { className: "text-right text-muted text-[12px] uppercase tracking-[.04em] px-2.5 py-2 border-b border-border font-medium", children: "Action" })
          ] }) }),
          /* @__PURE__ */ jsx("tbody", { children: objects.map((obj) => /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsxs("td", { className: "px-2.5 py-2 text-sm", children: [
              /* @__PURE__ */ jsx("strong", { children: obj.name }),
              " ",
              /* @__PURE__ */ jsxs("span", { className: "text-muted", children: [
                "(",
                obj.id,
                ")"
              ] }),
              /* @__PURE__ */ jsx("div", { className: "text-[12px] text-muted", children: obj.file })
            ] }),
            /* @__PURE__ */ jsx("td", { className: "px-2.5 py-2 text-sm", children: obj.model }),
            /* @__PURE__ */ jsxs("td", { className: "px-2.5 py-2 text-sm", children: [
              "voice: ",
              obj.voiceProvider,
              " • ",
              obj.brainProviders,
              " brain(s)"
            ] }),
            /* @__PURE__ */ jsx("td", { className: "px-2.5 py-2", children: /* @__PURE__ */ jsx(Badge, { variant: obj.kind === "object" ? "ok" : "default", children: obj.kind }) }),
            /* @__PURE__ */ jsx("td", { className: "px-2.5 py-2", style: { textAlign: "right" }, children: /* @__PURE__ */ jsx(
              Btn,
              {
                variant: "ghost",
                size: "sm",
                onClick: () => launchBuilderPrompt(
                  `Customize ${obj.file} (${obj.name}) using skills/inob-dev/SKILL.md and wire it into an interactive @inob/runtime app.`
                ),
                children: "Customize"
              }
            ) })
          ] }, obj.file)) })
        ] })
      ] }),
      /* @__PURE__ */ jsxs(Card, { children: [
        /* @__PURE__ */ jsx(CardTitle, { children: "Quick Builder Prompts" }),
        /* @__PURE__ */ jsx("div", { className: "grid gap-3 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]", style: { marginTop: "8px" }, children: PROMPT_TEMPLATES.map((tpl) => /* @__PURE__ */ jsxs(
          "div",
          {
            style: {
              padding: "12px",
              borderRadius: "8px",
              border: "1px solid var(--border, rgba(255,255,255,0.12))",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "10px"
            },
            children: [
              /* @__PURE__ */ jsxs("div", { children: [
                /* @__PURE__ */ jsx("div", { style: { fontWeight: 600, marginBottom: "4px" }, children: tpl.title }),
                /* @__PURE__ */ jsx("p", { className: "text-sm text-muted", children: tpl.prompt })
              ] }),
              /* @__PURE__ */ jsx(Btn, { variant: "secondary", size: "sm", onClick: () => launchBuilderPrompt(tpl.prompt), children: "Draft in Chat" })
            ]
          },
          tpl.title
        )) })
      ] }),
      /* @__PURE__ */ jsxs(Card, { children: [
        /* @__PURE__ */ jsx(CardTitle, { children: "Included Skeleton & Tool Packages" }),
        /* @__PURE__ */ jsx("div", { className: "grid gap-2.5 grid-cols-[repeat(auto-fit,minmax(240px,1fr))]", style: { marginTop: "8px" }, children: packages.map((pkg) => /* @__PURE__ */ jsxs(
          "div",
          {
            style: {
              padding: "10px 12px",
              borderRadius: "8px",
              border: "1px solid var(--border, rgba(255,255,255,0.12))"
            },
            children: [
              /* @__PURE__ */ jsxs("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }, children: [
                /* @__PURE__ */ jsx("strong", { children: pkg.name }),
                /* @__PURE__ */ jsxs(Badge, { variant: pkg.built ? "ok" : "default", children: [
                  pkg.kind,
                  " ",
                  pkg.built ? "• built" : ""
                ] })
              ] }),
              /* @__PURE__ */ jsx("div", { className: "text-[12px] text-muted", style: { marginTop: "4px" }, children: pkg.path }),
              pkg.description && /* @__PURE__ */ jsx("p", { className: "text-sm text-muted", style: { marginTop: "6px" }, children: pkg.description })
            ]
          },
          pkg.name
        )) })
      ] })
    ] })
  ] });
}
export {
  InobBuilderApp as default
};
