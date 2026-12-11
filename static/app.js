// ---------------------------------------------------------------------------
// Tool-Using Agent — frontend
// Vanilla HTML/CSS/JS, zero build step.
// ---------------------------------------------------------------------------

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
let activeController = null;
let isStreaming = false;

function getOrCreateSessionId() {
  const existing = sessionStorage.getItem("session_id");
  if (existing) return existing;
  const id = crypto.randomUUID();
  sessionStorage.setItem("session_id", id);
  return id;
}

function resetSession() {
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
  sessionId = crypto.randomUUID();
  sessionStorage.setItem("session_id", sessionId);
  messagesEl.innerHTML = "";
  emptyStateEl.hidden = false;
  setStreamingState(false);
  inputEl.value = "";
  inputEl.style.height = "auto";
  inputEl.focus();
}

// ---------------------------------------------------------------------------
// Theme toggle & Header actions
// ---------------------------------------------------------------------------

themeToggleBtn.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
});

newChatBtn.addEventListener("click", resetSession);

emptyStateEl.querySelectorAll(".prompt-card").forEach((btn) => {
  btn.addEventListener("click", () => {
    const prompt = btn.dataset.prompt;
    if (prompt && !isStreaming) {
      sendMessage(prompt);
    }
  });
});

// ---------------------------------------------------------------------------
// Composer: auto-grow, enter-to-send, stop button
// ---------------------------------------------------------------------------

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
  sendMessage(text);
});

stopBtn.addEventListener("click", () => {
  if (activeController) {
    activeController.abort();
  }
});

function setStreamingState(streaming) {
  isStreaming = streaming;
  inputEl.disabled = streaming;
  sendBtn.hidden = streaming;
  stopBtn.hidden = !streaming;
}

// ---------------------------------------------------------------------------
// Minimal, XSS-safe Markdown renderer
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Weather Card parsing & SVG icons
// ---------------------------------------------------------------------------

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

function extractWeatherData(eventData, toolArgs = {}) {
  const res = eventData.result;

  // Never render a weather card if the tool returned an error (e.g., bad_response, not_found)
  if (res && typeof res === "object" && res.error) {
    return null;
  }

  // 1. Prefer the real result dict now sent on tool_end (#9)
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

      return {
        location: res.location || res.city || res.name || toolArgs.location || "Weather",
        when: res.date || res.when || formatDaysAhead(toolArgs.days_ahead),
        temp: formatTemp(rawTemp, res.unit || "C"),
        condition: res.condition || res.conditions || res.description || "Current conditions",
        extras: extras.join(" · "),
      };
    }
  }

  // 2. Fallback: parse temperature & condition from evt.data.summary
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

function formatDaysAhead(days) {
  if (!days || days <= 0) return "Right now";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function addWeatherCard(weatherSlot, info) {
  if (!info) return;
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
  weatherSlot.appendChild(card);
  scrollToBottom();
}

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------

function scrollToBottom() {
  chatEl.scrollTop = chatEl.scrollHeight;
}

function addUserMessage(text) {
  emptyStateEl.hidden = true;
  const el = document.createElement("div");
  el.className = "msg msg--user";
  el.innerHTML = `<div class="msg__bubble"></div>`;
  el.querySelector(".msg__bubble").textContent = text;
  messagesEl.appendChild(el);
  scrollToBottom();
  return el;
}

function startAssistantMessage() {
  const el = document.createElement("div");
  el.className = "msg msg--assistant";
  el.innerHTML = `
    <div class="tool-slot"></div>
    <div class="weather-slot"></div>
    <div class="msg__bubble markdown"><span class="thinking"><span></span><span></span><span></span></span></div>
    <div class="citations-slot"></div>
  `;
  messagesEl.appendChild(el);
  scrollToBottom();
  return {
    root: el,
    toolSlot: el.querySelector(".tool-slot"),
    weatherSlot: el.querySelector(".weather-slot"),
    bubble: el.querySelector(".msg__bubble"),
    citationsSlot: el.querySelector(".citations-slot"),
    rawText: "",
    textStarted: false,
  };
}

function describeToolCall(tool, args = {}) {
  if (tool === "get_weather") {
    const when = formatDaysAhead(args.days_ahead).toLowerCase();
    return `Checking weather in ${args.location || "location"} (${when})`;
  }
  if (tool === "web_search") {
    return `Searching the web for “${args.query || ""}”`;
  }
  return `Running ${tool}`;
}

function addToolActivity(toolSlot, tool, args) {
  const safeArgs = args || {};
  const strip = document.createElement("div");
  strip.className = "tool";
  strip.dataset.tool = tool;
  strip.innerHTML = `
    <button type="button" class="tool__head" aria-expanded="false">
      <span class="tool__status"><span class="tool__spinner"></span></span>
      <span class="tool__label">${escapeHtml(describeToolCall(tool, safeArgs))}</span>
      <span class="tool__chevron" aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
          <path d="M9 6L15 12L9 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    </button>
    <div class="tool__body">${escapeHtml(JSON.stringify({ args: safeArgs }, null, 2))}</div>
  `;
  const head = strip.querySelector(".tool__head");
  head.addEventListener("click", () => {
    const isOpen = strip.classList.toggle("tool--open");
    head.setAttribute("aria-expanded", String(isOpen));
  });
  toolSlot.appendChild(strip);
  scrollToBottom();
  return { strip, args: safeArgs };
}

function finishToolActivity(entry, { label, result, fallbackDetail }) {
  const isError = Boolean(result && typeof result === "object" && result.error);
  const statusEl = entry.strip.querySelector(".tool__status");

  statusEl.innerHTML = isError
    ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
         <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
       </svg>`
    : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
         <path d="M5 13L9.5 17.5L19 7.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
       </svg>`;

  entry.strip.querySelector(".tool__label").textContent = label;

  // Combine saved call args with the real tool result dict (#9)
  const detailPayload =
    result !== undefined
      ? { args: entry.args, result }
      : { args: entry.args, note: fallbackDetail || label };

  entry.strip.querySelector(".tool__body").textContent = JSON.stringify(detailPayload, null, 2);
}

function appendTextDelta(assistantMsg, delta) {
  assistantMsg.textStarted = true;
  assistantMsg.rawText += delta;
  assistantMsg.bubble.innerHTML = renderMarkdown(assistantMsg.rawText);
  scrollToBottom();
}

function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function addCitations(assistantMsg, sources) {
  if (!sources || sources.length === 0) return;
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
  assistantMsg.citationsSlot.appendChild(row);
  scrollToBottom();
}

function showError(message, onRetry) {
  const el = document.createElement("div");
  el.className = "error";
  el.innerHTML = `
    <span class="error__text">${escapeHtml(message)}</span>
    ${onRetry ? `<button type="button" class="error__retry">Retry</button>` : ""}
  `;
  if (onRetry) {
    el.querySelector(".error__retry").addEventListener("click", () => {
      el.remove();
      onRetry();
    });
  }
  messagesEl.appendChild(el);
  scrollToBottom();
}

// ---------------------------------------------------------------------------
// Core: send a message, stream SSE response with Stop & Retry support
// ---------------------------------------------------------------------------

async function sendMessage(text, { reuseUserBubble = false } = {}) {
  if (!reuseUserBubble) {
    addUserMessage(text);
  }

  const assistantMsg = startAssistantMessage();
  const controller = new AbortController();
  activeController = controller;
  setStreamingState(true);

  // FIFO queue per tool name: tool_start pushes, tool_end shifts the oldest
  // entry off. Relies on the backend's current sequential dispatch order (#8).
  const openToolQueues = {};
  let hadErrorEvent = false;

  const retryTurn = () => {
    assistantMsg.root.remove();
    sendMessage(text, { reuseUserBubble: true });
  };

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, message: text }),
      signal: controller.signal,
    });

    if (!response.ok || !response.body) {
      throw new Error(`Server returned ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split("\n\n");
      buffer = parts.pop();

      for (const part of parts) {
        const evt = parseSseEvent(part);
        if (!evt) continue;
        if (evt.type === "error") hadErrorEvent = true;
        handleEvent(evt, assistantMsg, openToolQueues, retryTurn);
      }
    }

    if (!assistantMsg.textStarted && !hadErrorEvent) {
      assistantMsg.bubble.innerHTML = "";
    }
  } catch (err) {
    if (err.name === "AbortError") {
      Object.values(openToolQueues).flat().forEach((entry) => {
        finishToolActivity(entry, {
          label: "Stopped",
          fallbackDetail: "Cancelled by user.",
        });
      });
      if (!assistantMsg.textStarted) {
        assistantMsg.bubble.innerHTML = `<span class="msg__stopped">Generation stopped.</span>`;
      } else {
        assistantMsg.bubble.insertAdjacentHTML(
          "beforeend",
          `<span class="msg__stopped">Stopped</span>`
        );
      }
    } else {
      if (!assistantMsg.textStarted) {
        assistantMsg.root.remove();
      }
      showError(`Couldn't reach the agent (${err.message}).`, retryTurn);
    }
  } finally {
    if (activeController === controller) {
      activeController = null;
    }
    setStreamingState(false);
    inputEl.focus();
  }
}

function parseSseEvent(rawBlock) {
  let type = "message";
  let dataLine = "";
  for (const line of rawBlock.split("\n")) {
    if (line.startsWith("event:")) type = line.slice(6).trim();
    if (line.startsWith("data:")) dataLine += line.slice(5).trim();
  }
  if (!dataLine) return null;
  try {
    return { type, data: JSON.parse(dataLine) };
  } catch {
    return null;
  }
}

function handleEvent(evt, assistantMsg, openToolQueues, retryTurn) {
  switch (evt.type) {
    case "tool_start": {
      const entry = addToolActivity(assistantMsg.toolSlot, evt.data.tool, evt.data.args);
      if (!openToolQueues[evt.data.tool]) openToolQueues[evt.data.tool] = [];
      openToolQueues[evt.data.tool].push(entry);
      break;
    }
    case "tool_end": {
      const queue = openToolQueues[evt.data.tool];
      const entry = queue && queue.shift();
      if (entry) {
        finishToolActivity(entry, {
          label: evt.data.summary,
          result: evt.data.result,
          fallbackDetail: evt.data.summary,
        });
      }
      if (evt.data.tool === "get_weather") {
        const weatherInfo = extractWeatherData(evt.data, entry?.args);
        addWeatherCard(assistantMsg.weatherSlot, weatherInfo);
      }
      break;
    }
    case "text_delta":
      appendTextDelta(assistantMsg, evt.data.delta);
      break;
    case "citations":
      addCitations(assistantMsg, evt.data.sources);
      break;
    case "error":
      if (!assistantMsg.textStarted) {
        assistantMsg.root.remove();
      }
      showError(evt.data.message || "The agent encountered an error.", retryTurn);
      break;
    case "done":
      break;
  }
}
