import { createFlueClient, createConversation } from "./vendor/flue-sdk.js";

const AGENT_PATH = "/agent/assistant";

const messagesEl = document.getElementById("messages");
const emptyStateEl = document.getElementById("empty-state");
const composerEl = document.getElementById("composer");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("send-btn");
const stopBtn = document.getElementById("stop-btn");
const newChatBtn = document.getElementById("new-chat-btn");
const themeToggleBtn = document.getElementById("theme-toggle");
const chatEl = document.getElementById("chat");

let sessionId = getOrCreateSessionId();
let conversation = null;
let unsubscribe = null;
let isStreaming = false;
let forceStick = true;
const openTools = new Set();
const REPLY_STATE_KEY = "reply_states";
const replyStates = new Map(JSON.parse(sessionStorage.getItem(REPLY_STATE_KEY) || "[]"));

function getOrCreateSessionId() {
  const existing = sessionStorage.getItem("session_id");
  if (existing) return existing;
  const id = crypto.randomUUID();
  sessionStorage.setItem("session_id", id);
  return id;
}

function openConversation() {
  const client = createFlueClient({ url: `${location.origin}${AGENT_PATH}/${sessionId}` });
  conversation = createConversation(client);
  unsubscribe = conversation.subscribe(() => render(conversation.getSnapshot()));
  render(conversation.getSnapshot());
}

function closeConversation() {
  if (unsubscribe) unsubscribe();
  if (conversation) conversation.dispose();
  unsubscribe = null;
  conversation = null;
}

function resetSession() {
  if (conversation && isStreaming) {
    conversation.abort().catch(() => { });
  }
  closeConversation();
  sessionId = crypto.randomUUID();
  sessionStorage.setItem("session_id", sessionId);
  openTools.clear();
  sessionStorage.removeItem(REPLY_STATE_KEY);
  replyStates.clear();
  messagesEl.replaceChildren();
  emptyStateEl.hidden = false;
  setStreamingState(false);
  inputEl.value = "";
  inputEl.style.height = "auto";
  forceStick = true;
  openConversation();
  inputEl.focus();
}

themeToggleBtn.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
});

newChatBtn.addEventListener("click", resetSession);

inputEl.addEventListener("input", () => {
  inputEl.style.height = "auto";
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + "px";
});

inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (!isStreaming) composerEl.requestSubmit();
  }
});

composerEl.addEventListener("submit", (e) => {
  e.preventDefault();
  if (isStreaming) return;
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = "";
  inputEl.style.height = "auto";
  sendText(text);
});

stopBtn.addEventListener("click", () => {
  if (conversation) conversation.abort().catch(() => { });
});

function sendText(text) {
  if (!conversation || isStreaming) return;
  forceStick = true;
  setStreamingState(true);
  conversation.send(text).catch(() => { });
}

function setStreamingState(streaming) {
  isStreaming = streaming;
  inputEl.disabled = streaming;
  sendBtn.hidden = streaming;
  stopBtn.hidden = !streaming;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMarkdown(text) {
  const inlineCodes = [];
  let out = text.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "<em>$1</em>");

  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)]);
  return out;
}

function renderMarkdown(raw) {
  if (!raw) return "";
  const escaped = escapeHtml(raw).replace(/\r\n/g, "\n");

  const codeBlocks = [];
  const withPlaceholders = escaped.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${code.replace(/\n$/, "")}</code></pre>`);
    return `\n\u0000BLOCK${idx}\u0000\n`;
  });

  const lines = withPlaceholders.split("\n");
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const blockMatch = line.trim().match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      html.push(codeBlocks[Number(blockMatch[1])]);
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      html.push("<hr />");
      i++;
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      html.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    if (/^&gt;\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) {
        quoteLines.push(renderInlineMarkdown(lines[i].replace(/^&gt;\s?/, "")));
        i++;
      }
      html.push(`<blockquote><p>${quoteLines.join("<br />")}</p></blockquote>`);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*[-*]\s+/, ""))}</li>`);
        i++;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i++;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\u0000BLOCK\d+\u0000$/.test(lines[i].trim()) &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^&gt;\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(renderInlineMarkdown(lines[i]));
      i++;
    }
    html.push(`<p>${paraLines.join("<br />")}</p>`);
  }

  return html.join("");
}

function getWeatherIconSvg(conditionText = "") {
  const c = conditionText.toLowerCase();
  if (/thunder|storm|lightning/.test(c)) {
    return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M6.5 16H17.5a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.2 6.8 4 4 0 0 0 6.5 16Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13 13L10.5 18H13.5L11.5 22" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (/rain|drizzle|shower/.test(c)) {
    return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M6.5 15H17.5a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.2 5.8 4 4 0 0 0 6.5 15Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.5 18.5L7.5 21M12.5 18.5L11.5 21M16.5 18.5L15.5 21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;
  }
  if (/snow|sleet|blizzard/.test(c)) {
    return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 3V21M4.2 7.5L19.8 16.5M19.8 7.5L4.2 16.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;
  }
  if (/fog|mist|haze|smoke/.test(c)) {
    return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M4 9H20M6 13H18M4 17H16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  }
  if (/partly|scattered|few clouds/.test(c)) {
    return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="9.5" cy="9" r="3.2" stroke="currentColor" stroke-width="1.7"/><path d="M9.5 3.5V4.5M4 9H5M5.6 5.1L6.3 5.8M13.4 5.1L12.7 5.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9 18H17.5a3.5 3.5 0 0 0 .3-6.98A4.8 4.8 0 0 0 8.8 10.5 3.2 3.2 0 0 0 9 18Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }
  if (/cloud|overcast/.test(c)) {
    return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M6.5 17H17.5a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.2 7.8 4 4 0 0 0 6.5 17Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.7"/><path d="M12 2.5V4.5M12 19.5V21.5M2.5 12H4.5M19.5 12H21.5M5.3 5.3L6.7 6.7M17.3 17.3L18.7 18.7M18.7 5.3L17.3 6.7M6.7 17.3L5.3 18.7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;
}

function formatTemp(val, unit = "C") {
  if (val == null) return null;
  if (typeof val === "string" && val.includes("°")) return val;
  const num = Number(val);
  if (Number.isNaN(num)) return String(val);
  return `${Math.round(num)}°${unit}`;
}

function formatDaysAhead(days) {
  if (!days || days <= 0) return "Right now";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function extractWeatherData(eventData, toolArgs = {}) {
  const res = eventData.result;

  if (res && typeof res === "object" && res.error) {
    return null;
  }

  if (res && typeof res === "object") {
    const rawTemp =
      res.temperature ??
      res.temperature_c ??
      res.temp_c ??
      res.temp ??
      res.temperature_2m ??
      res.temp_max_c ??
      res.high_c;

    if (rawTemp != null) {
      const extras = [];
      const low = res.temp_min_c ?? res.low_c;
      const high = res.temp_max_c ?? res.high_c;
      if (low != null && high != null) {
        extras.push(`H ${Math.round(Number(high))}° · L ${Math.round(Number(low))}°`);
      }
      const humidity = res.humidity ?? res.humidity_pct ?? res.relative_humidity;
      if (humidity != null) {
        extras.push(`Humidity ${Math.round(Number(humidity))}%`);
      }
      const wind = res.wind_kph ?? res.wind_kmh ?? res.wind_speed_kmh ?? res.wind_speed;
      if (wind != null) {
        extras.push(`Wind ${Math.round(Number(wind))} km/h`);
      }

      const when = res.date || res.when;

      return {
        location: res.location || res.city || res.name || toolArgs.location || "Weather",
        when: when && when !== "now" ? when : formatDaysAhead(toolArgs.days_ahead),
        temp: formatTemp(rawTemp, res.unit || "C"),
        condition: res.condition || res.conditions || res.description || "Current conditions",
        extras: extras.join(" · "),
      };
    }
  }

  const summary = String(eventData.summary || "");
  const tempMatch = summary.match(/(-?\d+(?:\.\d+)?)\s*°\s*([CF])?/i);
  if (!tempMatch) return null;

  const temp = `${Math.round(Number(tempMatch[1]))}°${(tempMatch[2] || "C").toUpperCase()}`;
  const location = toolArgs.location || "Weather";

  const parts = summary
    .replace(tempMatch[0], "")
    .split(/[,\u2022|;—–]+/)
    .map((s) => s.trim())
    .filter((s) => s && s.toLowerCase() !== location.toLowerCase())
    .map((p) =>
      p.replace(new RegExp(`^${location.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:?\\s*`, "i"), "").trim()
    )
    .filter(Boolean);

  return {
    location,
    when: formatDaysAhead(toolArgs.days_ahead),
    temp,
    condition: parts[0] || "Current conditions",
    extras: parts.slice(1, 3).join(" · "),
  };
}

function buildWeatherCard(info) {
  const card = document.createElement("div");
  card.className = "weather-card";
  card.innerHTML = `
    <div class="weather-card__left">
      <div class="weather-card__icon" aria-hidden="true">${getWeatherIconSvg(info.condition)}</div>
      <div class="weather-card__meta">
        <div class="weather-card__location">
          <span>${escapeHtml(info.location)}</span>
          <span class="weather-card__when">${escapeHtml(info.when)}</span>
        </div>
        <div class="weather-card__condition">${escapeHtml(info.condition)}</div>
        ${info.extras ? `<div class="weather-card__extras">${escapeHtml(info.extras)}</div>` : ""}
      </div>
    </div>
    <div class="weather-card__temp">${escapeHtml(info.temp)}</div>
  `;
  return card;
}

function scrollToBottom() {
  chatEl.scrollTop = chatEl.scrollHeight;
}

function isNearBottom() {
  return chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 120;
}

function describeToolCall(tool, args = {}) {
  if (tool === "get_weather") {
    const when = formatDaysAhead(args.days_ahead).toLowerCase();
    return `Checking weather in ${args.location || "location"} (${when})`;
  }
  if (tool === "web_search") {
    return `Searching the web for “${args.query || ""}”`;
  }
  if (tool === "propose_gmail_reply") {
    return "Preparing a reply";
  }
  return `Running ${tool}`;
}

function textOfBlocks(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
}

function userText(m) {
  return textOfBlocks(m.message && m.message.body);
}

function assistantText(a) {
  return textOfBlocks(a.message && a.message.content);
}

function parseToolResult(tool) {
  if (!tool.result) {
    return { hasResult: false, text: "", data: null, isError: false };
  }
  const text = textOfBlocks(tool.result.content);
  let data = null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
  } catch {
    data = null;
  }
  const isError = Boolean(tool.result.isError) || Boolean(data && data.error);
  return { hasResult: true, text, data, isError };
}

function summarizeTool(tool, parsed) {
  const args = tool.args || {};
  if (tool.status !== "done") return describeToolCall(tool.name, args);
  if (!parsed.hasResult) return `${tool.name} was stopped before it returned`;

  const data = parsed.data;
  if (parsed.isError) {
    const message = (data && (data.message || data.error)) || parsed.text || "unknown error";
    return `${tool.name} failed: ${message}`;
  }

  if (tool.name === "get_weather" && data) {
    if (data.when === "now") {
      return `${data.location}: ${data.condition}, ${data.temperature_c}°C`;
    }
    return `${data.location} (${data.when}): ${data.condition}, ${data.temp_min_c}–${data.temp_max_c}°C`;
  }

  if (tool.name === "web_search" && data) {
    const n = Array.isArray(data.results) ? data.results.length : 0;
    return n ? `Found ${n} result(s) for "${data.query}"` : `No results for "${data.query}"`;
  }

  if (tool.name === "propose_gmail_reply" && data) {
    return `Reply to ${data.to} is ready for review`;
  }

  return "Done";
}

const ICON_CHECK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 13L9.5 17.5L19 7.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
const ICON_CROSS = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg>`;

function buildToolStrip(tool) {
  const parsed = parseToolResult(tool);
  const done = tool.status === "done";
  const failed = done && (!parsed.hasResult || parsed.isError);
  const isOpen = openTools.has(tool.callId);

  const strip = document.createElement("div");
  strip.className = isOpen ? "tool tool--open" : "tool";
  strip.dataset.tool = tool.name;

  const status = !done ? `<span class="tool__spinner"></span>` : failed ? ICON_CROSS : ICON_CHECK;

  strip.innerHTML = `
    <button type="button" class="tool__head" aria-expanded="${isOpen}">
      <span class="tool__status">${status}</span>
      <span class="tool__label">${escapeHtml(summarizeTool(tool, parsed))}</span>
      <span class="tool__chevron" aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
          <path d="M9 6L15 12L9 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    </button>
    <div class="tool__body"></div>
  `;

  const detail = { args: tool.args || {} };
  if (parsed.hasResult) detail.result = parsed.data ?? parsed.text;
  strip.querySelector(".tool__body").textContent = JSON.stringify(detail, null, 2);

  const head = strip.querySelector(".tool__head");
  head.addEventListener("click", () => {
    const nowOpen = strip.classList.toggle("tool--open");
    head.setAttribute("aria-expanded", String(nowOpen));
    if (nowOpen) openTools.add(tool.callId);
    else openTools.delete(tool.callId);
  });

  return strip;
}

function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function collectSources(tools) {
  const seen = new Set();
  const sources = [];
  for (const tool of tools) {
    if (tool.name !== "web_search") continue;
    const parsed = parseToolResult(tool);
    if (!parsed.data || parsed.isError || !Array.isArray(parsed.data.results)) continue;
    for (const r of parsed.data.results) {
      if (r && r.url && !seen.has(r.url)) {
        seen.add(r.url);
        sources.push({ title: r.title || r.url, url: r.url });
      }
    }
  }
  return sources;
}

function buildCitations(sources) {
  const row = document.createElement("div");
  row.className = "citations";
  for (const src of sources) {
    const a = document.createElement("a");
    a.className = "citation";
    a.href = src.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";

    const host = getHostname(src.url);
    a.innerHTML = `
      <svg class="citation__icon" width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M14 5H19V10M10 14L19 5M19 14V19H5V5H10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="citation__title">${escapeHtml(src.title || host || src.url)}</span>
      ${host && src.title ? `<span class="citation__host">${escapeHtml(host)}</span>` : ""}
    `;
    row.appendChild(a);
  }
  return row;
}

function setReplyState(callId, state) {
  replyStates.set(callId, state);
  sessionStorage.setItem(REPLY_STATE_KEY, JSON.stringify([...replyStates]));
  if (conversation) render(conversation.getSnapshot());
}

async function sendReply(callId, reply) {
  setReplyState(callId, { status: "sending" });
  try {
    const res = await fetch("/gmail/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reply),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    setReplyState(callId, { status: "sent" });
  } catch (e) {
    setReplyState(callId, { status: "failed", error: e.message });
  }
}

const sendingNow = new Set();

function findReplies(messages) {
  const latest = new Map();
  for (const m of messages) {
    for (const tool of (m.type === "assistant" && m.tools) || []) {
      if (tool.name !== "propose_gmail_reply" || tool.status !== "done") continue;
      const parsed = parseToolResult(tool);
      if (parsed.data && !parsed.isError) latest.set(parsed.data.threadId, tool.callId);
    }
  }
  return new Set(latest.values());
}

function buildReplyCard(callId, data, isLatest) {
  const { to, subject, body, threadId, inReplyTo } = data;
  const state = replyStates.get(callId) || { status: "pending" };
  const notes = {
    pending: isLatest ? "Not sent yet." : "Replaced by a newer draft.",
    sending: sendingNow.has(callId) ? "Sending…" : "Status unknown. Check your Sent folder.",
    sent: "Sent.",
    cancelled: "Cancelled. Nothing was sent.",
    failed: `Couldn't confirm the send: ${state.error}. Check your Sent folder before retrying.`,
  };
  const actionable = state.status === "failed" || (state.status === "pending" && isLatest);

  const card = document.createElement("div");
  card.className = "reply-card";
  card.innerHTML = `
    <div class="reply-card__row"><strong>To:</strong> ${escapeHtml(to)}</div>
    <div class="reply-card__row"><strong>Subject:</strong> ${escapeHtml(subject)}</div>
    <div class="reply-card__body">${escapeHtml(body)}</div>
    <div class="reply-card__footer">
      <span class="reply-card__note">${escapeHtml(notes[state.status])}</span>
      ${actionable ? `<button type="button" class="reply-card__cancel">Cancel</button><button type="button" class="reply-card__send">Send</button>` : ""}
    </div>
  `;

  if (actionable) {
    card.querySelector(".reply-card__send").addEventListener("click", async () => {
      if (sendingNow.has(callId)) return;
      sendingNow.add(callId);
      await sendReply(callId, { to, subject, body, threadId, inReplyTo });
      sendingNow.delete(callId);
    });
    card.querySelector(".reply-card__cancel").addEventListener("click", () => {
      setReplyState(callId, { status: "cancelled" });
    });
  }

  return card;
}

function buildError(message, onRetry) {
  const el = document.createElement("div");
  el.className = "error";
  el.innerHTML = `
    <span class="error__text">${escapeHtml(message)}</span>
    ${onRetry ? `<button type="button" class="error__retry">Retry</button>` : ""}
  `;
  if (onRetry) {
    el.querySelector(".error__retry").addEventListener("click", onRetry);
  }
  return el;
}

function buildUserBubble(text) {
  const el = document.createElement("div");
  el.className = "msg msg--user";
  el.innerHTML = `<div class="msg__bubble"></div>`;
  el.querySelector(".msg__bubble").textContent = text;
  return el;
}

function buildTurns(messages) {
  const turns = [];
  let current = null;
  for (const m of messages) {
    if (m.type === "local" || m.type === "user") {
      current = { user: m, assistants: [] };
      turns.push(current);
    } else if (m.type === "assistant") {
      if (!current) {
        current = { user: null, assistants: [] };
        turns.push(current);
      }
      current.assistants.push(m);
    }
  }
  return turns;
}

function buildAssistantTurn(turn, running, retry, latestReplies) {
  const tools = turn.assistants.flatMap((a) => a.tools || []);
  const text = turn.assistants.map(assistantText).filter(Boolean).join("\n\n");
  const last = turn.assistants[turn.assistants.length - 1];
  const stopReason = last && last.message ? last.message.stopReason : undefined;
  const failed = !running && stopReason === "error";
  const stopped = !running && stopReason === "aborted";

  const el = document.createElement("div");
  el.className = "msg msg--assistant";
  el.innerHTML = `
    <div class="tool-slot"></div>
    <div class="weather-slot"></div>
    <div class="msg__bubble markdown"></div>
    <div class="reply-slot"></div>
    <div class="citations-slot"></div>
  `;

  const toolSlot = el.querySelector(".tool-slot");
  const weatherSlot = el.querySelector(".weather-slot");
  const bubble = el.querySelector(".msg__bubble");
  const citationsSlot = el.querySelector(".citations-slot");

  for (const tool of tools) {
    toolSlot.appendChild(buildToolStrip(tool));

    if (tool.name === "get_weather" && tool.status === "done") {
      const parsed = parseToolResult(tool);
      if (parsed.data && !parsed.isError) {
        const info = extractWeatherData(
          { result: parsed.data, summary: summarizeTool(tool, parsed) },
          tool.args || {}
        );
        if (info) weatherSlot.appendChild(buildWeatherCard(info));
      }
    }
  }

  const replySlot = el.querySelector(".reply-slot");
  for (const tool of tools) {
    if (tool.name !== "propose_gmail_reply" || tool.status !== "done") continue;
    const parsed = parseToolResult(tool);
    if (parsed.data && !parsed.isError) {
      replySlot.appendChild(buildReplyCard(tool.callId, parsed.data, latestReplies.has(tool.callId)));
    }
  }

  if (text) {
    bubble.innerHTML = renderMarkdown(text);
    if (stopped) bubble.insertAdjacentHTML("beforeend", `<span class="msg__stopped">Stopped</span>`);
  } else if (running) {
    bubble.innerHTML = `<span class="thinking"><span></span><span></span><span></span></span>`;
  } else if (stopped) {
    bubble.innerHTML = `<span class="msg__stopped">Generation stopped.</span>`;
  } else {
    bubble.remove();
  }

  if (text) {
    const sources = collectSources(tools);
    if (sources.length) citationsSlot.appendChild(buildCitations(sources));
  }

  if (failed) {
    const message = (last.message && last.message.errorMessage) || "The agent encountered an error.";
    el.appendChild(buildError(message, retry));
  }

  return el;
}

function render(snapshot) {
  const stick = forceStick || isNearBottom();
  forceStick = false;

  const wasStreaming = isStreaming;
  const busy = snapshot.status === "sending" || snapshot.status === "running";
  setStreamingState(busy);

  emptyStateEl.hidden = snapshot.messages.length > 0;

  const turns = buildTurns(snapshot.messages);
  const latestReplies = findReplies(snapshot.messages);
  const fragment = document.createDocumentFragment();

  turns.forEach((turn, index) => {
    const isLast = index === turns.length - 1;
    const text = turn.user ? userText(turn.user) : "";
    const retry = isLast && text ? () => sendText(text) : null;

    if (turn.user && text) fragment.appendChild(buildUserBubble(text));

    if (turn.user && turn.user.type === "local" && turn.user.status === "failed") {
      const reason = turn.user.error ? turn.user.error.message : "unknown error";
      fragment.appendChild(buildError(`Couldn't send your message (${reason}).`, retry));
      return;
    }

    const running = isLast && busy;
    if (!turn.assistants.length && !running) return;
    fragment.appendChild(buildAssistantTurn(turn, running, retry, latestReplies));
  });

  if (snapshot.status === "error" && snapshot.error) {
    fragment.appendChild(buildError(`Lost connection to the agent (${snapshot.error.message}).`, null));
  }

  messagesEl.replaceChildren(fragment);

  if (stick) scrollToBottom();
  if (wasStreaming && !busy) inputEl.focus();
}

openConversation();