import { createFlueClient, createConversation } from "./vendor/flue-sdk.js";

const AGENT_PATH = "/agent/assistant";

const FILTERS = [
    { id: "web_search", label: "web_search" },
    { id: "get_weather", label: "get_weather" },
    { id: "gmail", label: "All Gmail" },
    { id: "search_threads", label: "search_threads" },
    { id: "get_thread", label: "get_thread" },
    { id: "get_message", label: "get_message" },
    { id: "create_draft", label: "create_draft" },
    { id: "propose_gmail_reply", label: "propose_gmail_reply" },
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

const selected = new Set();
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

function matches(step, id) {
    if (step.kind !== "tool") return false;
    if (id === "gmail") return step.name.startsWith("mcp__gmail__") || step.name === "propose_gmail_reply";
    return step.name === id || step.name === `mcp__gmail__${id}`;
}

function visible(step) {
    if (selected.has("errors") && !step.failed) return false;
    const tools = [...selected].filter((id) => id !== "errors");
    return tools.length === 0 || tools.some((id) => matches(step, id));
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

const FILTER_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 5H21L14 13V19L10 21V13L3 5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /></svg>`;

function buildFilters() {
    const wrap = el("div", "filter");
    const toggle = el("button", "chip filter__toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.innerHTML = FILTER_ICON;
    const label = el("span", "", "Filter");
    toggle.append(label);

    const menu = el("div", "filter__menu");
    menu.hidden = true;

    const setOpen = (isOpen) => {
        menu.hidden = !isOpen;
        toggle.setAttribute("aria-expanded", String(isOpen));
    };

    const options = [{ id: "all", label: "All" }, ...FILTERS].map((f) => {
        const item = el("button", "filter__item");
        item.type = "button";
        item.setAttribute("role", "checkbox");
        item.append(el("span", "filter__tick", "✓"), el("span", "", f.label));
        item.addEventListener("click", () => {
            if (f.id === "all") selected.clear();
            else if (selected.has(f.id)) selected.delete(f.id);
            else selected.add(f.id);
            sync();
            if (lastSnapshot) render(lastSnapshot);
        });
        menu.append(item);
        return { id: f.id, item };
    });

    const sync = () => {
        for (const { id, item } of options) {
            const on = id === "all" ? selected.size === 0 : selected.has(id);
            item.setAttribute("aria-checked", String(on));
        }
        label.textContent = selected.size ? `Filter (${selected.size})` : "Filter";
    };

    toggle.addEventListener("click", () => setOpen(menu.hidden));
    document.addEventListener("click", (event) => {
        if (!wrap.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") setOpen(false);
    });

    sync();
    wrap.append(toggle, menu);
    filtersEl.append(wrap);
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