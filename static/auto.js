const enabledEl = document.getElementById("enabled");
const sendersEl = document.getElementById("senders");
const emailsEl = document.getElementById("emails");
const moreBtn = document.getElementById("more");
const errorEl = document.getElementById("error");
const untilEl = document.getElementById("until");
const logEl = document.getElementById("log");

let settings = null;
let emails = [];
let nextPageToken = null;
let saving = false;

function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
}

async function api(path, options) {
    const res = await fetch(path, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
}

async function save(next) {
    if (saving) return;
    saving = true;
    errorEl.textContent = "";
    try {
        settings = await api("/auto/settings", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
        });
    } catch (e) {
        errorEl.textContent = e.message;
        saving = false;
        render();
        return false;
    }
    saving = false;
    render();
    return true;
}

function senderRow(sender) {
    const row = el("div", "row");
    const mode = el("select");
    mode.append(new Option("Draft only", "draft"), new Option("Send automatically", "send"));
    mode.value = sender.mode;
    mode.addEventListener("change", () => {
        const senders = settings.senders.map((s) => (s.address === sender.address ? { ...s, mode: mode.value } : s));
        save({ ...settings, senders });
    });

    const remove = el("button", "", "Remove");
    remove.type = "button";
    remove.addEventListener("click", () => {
        save({ ...settings, senders: settings.senders.filter((s) => s.address !== sender.address) });
    });

    row.append(el("div", "info", sender.address), mode, remove);
    return row;
}

const openGroups = new Set();
const scrollTops = new Map();
let sentIds = new Set();

function groupBy(items, key) {
    const groups = new Map();
    for (const item of items) {
        if (!groups.has(item[key])) groups.set(item[key], []);
        groups.get(item[key]).push(item);
    }
    return groups;
}

function groupBox(id, title, count, rows, action) {
    const box = el("details", "group");
    box.dataset.id = id;
    box.open = openGroups.has(id);

    const summary = el("summary");
    summary.append(el("span", "info", title), el("span", "muted", String(count)));
    if (action) summary.append(action);

    const list = el("div", "group-list");
    list.append(...rows);
    list.addEventListener("scroll", () => scrollTops.set(id, list.scrollTop));

    box.append(summary, list);
    box.addEventListener("toggle", () => {
        if (box.open) openGroups.add(id);
        else openGroups.delete(id);
    });
    return box;
}

function restoreScroll(container) {
    for (const box of container.querySelectorAll("details")) {
        box.querySelector(".group-list").scrollTop = scrollTops.get(box.dataset.id) || 0;
    }
}

function itemRow(title, detail) {
    const row = el("div", "item");
    row.append(el("div", "", title), el("div", "muted", detail));
    return row;
}

function addButton(address, latestId) {
    const added = settings.senders.some((s) => s.address === address);
    const wrap = el("span", "actions");
    const sent = sentIds.has(latestId);
    const now = el("button", "primary", sent ? "Reply sent" : "Reply now");
    now.disabled = sent;
    const later = el("button", "", added ? "Added" : "Later only");
    now.type = later.type = "button";
    later.disabled = added;

    later.addEventListener("click", async (event) => {
        event.preventDefault();
        later.disabled = true;
        await save({ ...settings, senders: [...settings.senders, { address, mode: "send", addedAt: Date.now() }] });
    });

    now.addEventListener("click", async (event) => {
        event.preventDefault();
        now.disabled = true;
        now.textContent = "Sending…";
        errorEl.textContent = "";
        try {
            await api("/auto/reply-now", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: latestId }),
            });
        } catch (e) {
            errorEl.textContent = e.message;
        }
        await loadLog();
        render();
    });

    wrap.append(now, later);
    return wrap;
}

function emailGroups() {
    return [...groupBy(emails, "address")].map(([address, list]) =>
        groupBox(
            `email:${address}`,
            address,
            list.length,
            list.map((email) => itemRow(email.subject || "(no subject)", new Date(email.receivedAt).toLocaleString())),
            addButton(address, list[0].id)
        )
    );
}

function render() {
    if (!settings) return;
    enabledEl.disabled = false;
    enabledEl.checked = settings.enabled;
    sendersEl.replaceChildren(
        ...(settings.senders.length ? settings.senders.map(senderRow) : [el("p", "muted", "No senders yet.")])
    );
    emailsEl.replaceChildren(...emailGroups());
    restoreScroll(emailsEl);
    moreBtn.hidden = !nextPageToken;
}

async function loadEmails() {
    moreBtn.disabled = true;
    try {
        const query = nextPageToken ? `?pageToken=${encodeURIComponent(nextPageToken)}` : "";
        const page = await api(`/auto/emails${query}`);
        emails = emails.concat(page.emails);
        nextPageToken = page.nextPageToken;
        render();
    } catch (e) {
        errorEl.textContent = e.message;
    }
    moreBtn.disabled = false;
}

async function loadLog() {
    try {
        const entries = await api("/auto/log");
        const ids = entries.filter((e) => e.result === "Reply sent" && e.id).map((e) => e.id);
        if (ids.some((id) => !sentIds.has(id))) {
            sentIds = new Set([...sentIds, ...ids]);
            render();
        }
        logEl.replaceChildren(
            ...(entries.length
                ? [...groupBy(entries, "from")].map(([from, list]) =>
                    groupBox(
                        `log:${from}`,
                        from,
                        list.length,
                        list.map((entry) =>
                            itemRow(entry.result, `${entry.subject} · ${new Date(entry.time).toLocaleString()}`)
                        )
                    )
                )
                : [el("p", "muted", "Nothing yet.")])
        );
        restoreScroll(logEl);
    } catch (e) {
        errorEl.textContent = e.message;
    }
}

loadLog();
setInterval(loadLog, 15000);

enabledEl.addEventListener("change", () => save({ ...settings, enabled: enabledEl.checked }));
moreBtn.addEventListener("click", loadEmails);

try {
    settings = await api("/auto/settings");
    render();
    untilEl.textContent = `Received up to ${new Date().toLocaleString()}. Reload for newer ones.`;
    await loadEmails();
} catch (e) {
    errorEl.textContent = e.message;
}