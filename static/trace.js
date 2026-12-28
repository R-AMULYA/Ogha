import { createFlueClient, createConversation } from "./vendor/flue-sdk.js";

const AGENT_PATH = "/agent/assistant";

const FILTERS = [
    { id: "all", label: "All" },
    { id: "web_search", label: "web_search" },
    { id: "get_weather", label: "get_weather" },
    { id: "errors", label: "Errors only" },
];

const convId =
    new URLSearchParams(location.search).get("c") || sessionStorage.getItem("session_id");

const timelineEl = document.getElementById("timeline");
const emptyEl = document.getElementById("trace-empty");
const errorEl = document.getElementById("trace-error");
const filtersEl = document.getElementById("filters");
const rawBtn = document.getElementById("raw-toggle");
const convIdEl = document.getElementById("conv-id");
const copyIdBtn = document.getElementById("copy-id");
const themeToggleBtn = document.getElementById("theme-toggle");

let filter = "all";
let showRaw = false;
let lastSnapshot = null;
const open = new Set();

function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
}

function fmtDuration(ms) {
    if (typeof ms !== "number") return "";
    return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function fmtTime(ts) {
    if (typeof ts !== "number") return "";
    return new Date(ts).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

function pretty(value) {
    if (typeof value === "string") return value;
    try {
        return JSON.stringify(value, null, 2);
    } catch {
        return String(value);
    }
}

function resultText(result) {
    if (!result || !Array.isArray(result.content)) return "";
    return result.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n");
}

function parseResult(result) {
    const text = resultText(result);
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

function argSummary(args) {
    if (!args || typeof args !== "object") return "";
    return Object.entries(args)
        .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
        .join(", ");
}

function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function modelSummary(msg, text) {
    if (msg.stopReason === "error") return msg.errorMessage || "Model call failed";
    if (msg.stopReason === "aborted") return "Stopped by user";
    if (msg.stopReason === "toolUse") {
        const n = (msg.content ?? []).filter((b) => b.type === "toolCall").length;
        return `Requested ${n} tool call${n === 1 ? "" : "s"}`;
    }
    return truncate(text.replace(/\s+/g, " ").trim(), 140);
}

function buildSteps(messages) {
    const steps = [];
    let turn = 0;
    let call = 0;

    for (const m of messages) {
        if (m.type === "user") {
            turn += 1;
            call = 0;
            const body = m.message?.body ?? "";
            steps.push({
                id: m.id,
                kind: "user",
                turn,
                title: "Message",
                summary: truncate(body.replace(/\s+/g, " "), 140),
                body,
                raw: m.message,
            });
        } else if (m.type === "assistant") {
            call += 1;
            const msg = m.message ?? {};
            const text = (msg.content ?? [])
                .filter((b) => b.type === "text")
                .map((b) => b.text)
                .join("");
            const failed = msg.stopReason === "error";
            steps.push({
                id: m.id,
                kind: "model",
                turn,
                failed,
                title: `Model call ${call}`,
                badge: msg.stopReason,
                summary: modelSummary(msg, text),
                model: msg.model,
                tokens: msg.usage?.totalTokens,
                duration: msg.durationMs,
                ts: msg.timestamp,
                body: failed ? msg.errorMessage || "" : text,
                raw: msg,
            });

            for (const t of m.tools ?? []) {
                const result = t.result;
                steps.push({
                    id: `tool:${t.callId}`,
                    kind: "tool",
                    turn,
                    name: t.name,
                    title: t.name,
                    status: t.status,
                    failed: Boolean(result?.isError),
                    summary: argSummary(t.args),
                    args: t.args,
                    parsed: result ? parseResult(result) : undefined,
                    duration: result?.durationMs,
                    ts: result?.timestamp,
                    raw: {
                        call: { callId: t.callId, name: t.name, args: t.args, status: t.status },
                        result,
                    },
                });
            }
        }
    }
    return steps;
}

function visible(step) {
    if (filter === "all") return true;
    if (filter === "errors") return Boolean(step.failed);
    return step.kind === "tool" && step.name === filter;
}

function setText(id, value) {
    document.getElementById(id).textContent = String(value);
}

function updateStats(steps) {
    const tools = steps.filter((s) => s.kind === "tool");
    const failedTools = tools.filter((s) => s.failed).length;
    const retries = steps.filter((s) => s.kind === "model" && s.failed).length;
    setText("stat-turns", steps.filter((s) => s.kind === "user").length);
    setText("stat-tools", tools.length);
    setText("stat-failed", failedTools);
    setText("stat-retries", retries);
    document.getElementById("stat-failed-tile").classList.toggle("stat--bad", failedTools > 0);
    document.getElementById("stat-retries-tile").classList.toggle("stat--bad", retries > 0);
}

function panel(label, text) {
    const wrap = el("div", "panel");
    const bar = el("div", "panel__bar");
    bar.append(el("span", "", label));
    const copy = el("button", "copy-btn", "Copy");
    copy.type = "button";
    copy.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(text);
            copy.textContent = "Copied";
            setTimeout(() => (copy.textContent = "Copy"), 1200);
        } catch { }
    });
    bar.append(copy);
    wrap.append(bar, el("pre", "", text));
    return wrap;
}

function stepBody(step) {
    const body = el("div", "step__body");
    if (showRaw) {
        body.append(panel("Raw", pretty(step.raw)));
        return body;
    }
    if (step.kind === "user") {
        body.append(panel("Message", step.body));
    } else if (step.kind === "model") {
        if (step.body) body.append(panel(step.failed ? "Error" : "Response text", step.body));
        const info = [
            step.model ? `model: ${step.model}` : "",
            typeof step.tokens === "number" ? `tokens: ${step.tokens}` : "",
        ]
            .filter(Boolean)
            .join("  ·  ");
        if (info) body.append(el("div", "step__note", info));
    } else {
        body.append(panel("Arguments", pretty(step.args ?? {})));
        if (step.parsed !== undefined) {
            body.append(panel(step.failed ? "Error" : "Result", pretty(step.parsed)));
        } else {
            body.append(el("div", "step__note", "No result yet."));
        }
    }
    return body;
}

function statusGlyph(step) {
    if (step.kind !== "tool") return "";
    if (step.failed) return "✕";
    if (step.status === "done") return "✓";
    return "…";
}

function renderStep(step) {
    const li = el("li", `step step--${step.kind}${step.failed ? " step--bad" : ""}`);
    const isOpen = open.has(step.id);

    const head = el("button", "step__head");
    head.type = "button";
    head.setAttribute("aria-expanded", String(isOpen));
    head.addEventListener("click", () => {
        if (open.has(step.id)) open.delete(step.id);
        else open.add(step.id);
        if (lastSnapshot) render(lastSnapshot);
    });

    head.append(el("span", "step__kind", step.kind));
    const glyph = statusGlyph(step);
    if (glyph) head.append(el("span", "step__status", glyph));
    head.append(el("span", "step__title", step.title));
    if (step.badge) head.append(el("span", "step__badge", step.badge));
    head.append(el("span", "step__summary", step.summary));

    const meta = [fmtDuration(step.duration), fmtTime(step.ts)].filter(Boolean).join("  ·  ");
    if (meta) head.append(el("span", "step__meta", meta));

    li.append(head);
    if (isOpen) li.append(stepBody(step));
    return li;
}

function render(snapshot) {
    lastSnapshot = snapshot;
    const steps = buildSteps(snapshot.messages);
    updateStats(steps);

    const shown = steps.filter(visible);
    timelineEl.replaceChildren(...shown.map(renderStep));

    if (steps.length === 0) {
        emptyEl.textContent = "No activity yet. Send a message in the chat.";
        emptyEl.hidden = false;
    } else if (shown.length === 0) {
        emptyEl.textContent = "No steps match this filter.";
        emptyEl.hidden = false;
    } else {
        emptyEl.hidden = true;
    }

    if (snapshot.status === "error") {
        errorEl.textContent = "Lost connection to the server. The trace may be out of date.";
        errorEl.hidden = false;
    } else {
        errorEl.hidden = true;
    }
}

function buildFilters() {
    for (const f of FILTERS) {
        const btn = el("button", "chip", f.label);
        btn.type = "button";
        btn.dataset.filter = f.id;
        btn.setAttribute("aria-pressed", String(f.id === filter));
        btn.addEventListener("click", () => {
            filter = f.id;
            for (const b of filtersEl.children) {
                b.setAttribute("aria-pressed", String(b.dataset.filter === filter));
            }
            if (lastSnapshot) render(lastSnapshot);
        });
        filtersEl.append(btn);
    }
}

themeToggleBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("theme", next);
});

rawBtn.addEventListener("click", () => {
    showRaw = !showRaw;
    rawBtn.setAttribute("aria-pressed", String(showRaw));
    if (lastSnapshot) render(lastSnapshot);
});

copyIdBtn.addEventListener("click", async () => {
    if (!convId) return;
    try {
        await navigator.clipboard.writeText(convId);
        copyIdBtn.textContent = "Copied";
        setTimeout(() => (copyIdBtn.textContent = "Copy"), 1200);
    } catch { }
});

buildFilters();

if (!convId) {
    emptyEl.textContent = "No conversation found. Open the chat and send a message first.";
} else {
    convIdEl.textContent = `${convId.slice(0, 8)}…`;
    convIdEl.title = convId;
    const client = createFlueClient({ url: `${location.origin}${AGENT_PATH}/${convId}` });
    const conversation = createConversation(client);
    conversation.subscribe(() => render(conversation.getSnapshot()));
    render(conversation.getSnapshot());
}