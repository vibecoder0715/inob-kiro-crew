// Reusable browser UI helpers: accessible input box (chat + optional mic toggle) and safe display-span rendering.
import type { DisplaySpan } from "@inob/core";

export interface ChatBoxOptions {
  placeholder?: string;
  sendLabel?: string;
  micLabel?: string;
  showMic?: boolean;
  maxLength?: number;
  onSend(text: string): void;
  onMicToggle?(nextOn: boolean): void;
}

export interface ChatBoxHandle {
  readonly element: HTMLFormElement;
  readonly input: HTMLInputElement;
  readonly micButton: HTMLButtonElement | null;
  setMicActive(on: boolean): void;
  setPlaceholder(text: string): void;
  dispose(): void;
}

/** Render sanitized @inob/core DisplaySpans using text nodes only (never innerHTML). */
export function appendDisplaySpans(el: HTMLElement, spans: readonly DisplaySpan[]): void {
  const doc = el.ownerDocument;
  for (const s of spans) {
    if (s.br) {
      el.appendChild(doc.createElement("br"));
      continue;
    }
    const node = doc.createElement(s.bold ? "strong" : s.italic ? "em" : "span");
    node.textContent = s.text;
    el.appendChild(node);
  }
}

/** Create a lightweight framework-free input box form for talking to inob characters. */
export function createChatBox(doc: Document, opts: ChatBoxOptions): ChatBoxHandle {
  const form = doc.createElement("form");
  form.className = "inob-chatbox";
  form.setAttribute("aria-label", "Message input");

  const input = doc.createElement("input");
  input.type = "text";
  input.className = "inob-chatbox__input";
  input.placeholder = opts.placeholder ?? "Say something...";
  input.maxLength = opts.maxLength ?? 300;
  input.autocomplete = "off";
  input.setAttribute("aria-label", input.placeholder);

  const send = doc.createElement("button");
  send.type = "submit";
  send.className = "inob-chatbox__send";
  send.textContent = opts.sendLabel ?? "Send";

  let micOn = false;
  let micBtn: HTMLButtonElement | null = null;
  if (opts.showMic) {
    micBtn = doc.createElement("button");
    micBtn.type = "button";
    micBtn.className = "inob-chatbox__mic";
    micBtn.textContent = opts.micLabel ?? "Mic";
    micBtn.setAttribute("aria-pressed", "false");
    micBtn.addEventListener("click", () => opts.onMicToggle?.(!micOn));
  }

  const onSubmit = (e: Event) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    opts.onSend(text);
  };
  form.addEventListener("submit", onSubmit);

  if (micBtn) form.append(input, send, micBtn);
  else form.append(input, send);

  return {
    element: form,
    input,
    micButton: micBtn,
    setMicActive(on) {
      micOn = on;
      micBtn?.setAttribute("aria-pressed", String(on));
    },
    setPlaceholder(text) {
      input.placeholder = text;
    },
    dispose() {
      form.removeEventListener("submit", onSubmit);
      form.remove();
    },
  };
}
