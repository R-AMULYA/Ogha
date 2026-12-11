
cd into the parent folder

# install requirements
$>pip install -r requirements.txt
Gemini and Brave browser APIs are required

# open the server
$>uvicorn main:app --reload
* server will be opened on localhost port 8000
* launch any browser and type http://localhost:8000 and use the app.

# Description
A lightweight, full-stack AI chat agent powered by gemini-3.5-flash-lite that dynamically decides when to answer directly, fetch real-time weather forecasts, or search the web—streaming.
Built as a single-process Python application with zero frontend build tooling, it pairs a modular FastAPI backend with a dependency-free HTML/CSS/vanilla JavaScript interface.

# How It Works:

Startup & Routing (main.py, agent/config.py)
On boot, main.py loads .env and validates that GEMINI_API_KEY and BRAVE_API_KEY are set, failing fast with a clear message if either is missing. It registers POST /api/chat before mounting static/ at / so Starlette routes API calls before the catch-all static files, keeping the entire app on one process and one port.

Request Validation & Session History (api/chat.py)
The browser sends the user's message to /api/chat. FastAPI validates the request, retrieves that session's isolated in-memory conversation history (enabling follow-ups like "What about tomorrow?"), and streams the agent's events back as SSE.

Hand-Written Agent Loop (agent/loop.py)
The backend passes the conversation history, the two tool schemas (get_weather and web_search), and a system instruction containing today's date (so the model trusts fresh search results) to gemini-3.5-flash-lite.
Autonomous routing: In a single pass, Gemini decides whether to reply directly, invoke one tool, or invoke multiple tools.
Sequential execution & iteration cap: Requested tool calls are dispatched sequentially, their structured results are appended to the conversation, and the loop continues until Gemini finishes or reaches a 5-round safety cap.
# error handling 
Atomic rollback on failure: Before each turn, the loop snapshots start_len = len(history). If a model or stream error occurs, it rolls back del history[start_len:] before emitting the error event so a failed turn never leaves an unpaired user message that corrupts later turns.

Tools (agent/tools.py, agent/weather.py, agent/search.py)
get_weather (Open-Meteo, no API key required): Geocodes the city and fetches either current conditions or a 1–2 day forecast.
web_search (Brave Search API): Fetches up to 5 structured search results (title, url, snippet).
Safe dispatch: tools.py validates arguments and catches unexpected exceptions, returning structured error dictionaries to Gemini rather than crashing the loop.

Zero-Dependency Streaming UI (static/)
A plain HTML/JS/CSS chat page. It streams the reply as it arrives, shows a collapsible strip for each tool call, adds source links after web searches, and shows error banners.

# Automated tests

test_weather.py: current weather, the 1- and 2-day forecasts, out-of-range day values, unknown cities, timeouts, connection and HTTP errors, empty current/forecast data, and unknown weather codes.
test_search.py: successful searches, the 5-result cap, missing fields, empty results, rate limits (429), other HTTP errors, timeouts and connection errors.
test_agent_loop.py: Gemini is replaced by a fake that returns scripted replies. It checks the three example prompts from the brief (weather only, search only, and both tools in one turn), several tools called in a row, the 5-round cap, the model being unreachable, the stream breaking halfway, tool errors being passed back to the model, follow-ups like "what about tomorrow?", sources being sent, both tools and today's date being given to the model, and that unknown tools or bad arguments are caught.
test_api.py: the order of streamed events, conversation history being kept per session and kept separate between sessions, crashes turning into error events, rejection of invalid requests (blank, too long, missing fields), the frontend files being served, and startup failing when an API key is missing.
conftest.py: sets dummy API keys and provides fake HTTP helpers.

All of these use fakes, so they run offline with no keys. The 3 skipped tests are live checks that the real model picks the right tool for the three example prompts. They run only when you set RUN_LIVE_TESTS=1 and have real keys.

# Suggested improvements 
The frontend pairs tool_end with tool_start using a first-in, first-out queue for each tool name. tool_start adds a strip to that tool's queue, and tool_end updates the oldest open strip. I chose this because it was simpler to implement, contained in one file(app.js).

Problem: The queue only works because loop.py runs tool calls one at a time, so tool_end events arrive in the same order as their tool_start events. That ordering is assumed, not guaranteed. If tools ever ran concurrently (for example with asyncio.gather), a slow first web_search could finish after a faster second one. Its result would then go to the wrong strip, with no error to show it happened.

suggestion: loop.py gives each tool call a unique id (a counter or a short UUID) and sends it in both tool_start and tool_end, e.g. {"id": 3, "tool": "web_search", ...}. app.js tracks open strips by that id (openToolStrips[id]), not by tool name.

It is better because starts and ends are paired by an explicit id, not by arrival order, so it stays correct for sequential, concurrent or retried calls. The event format says which call each result belongs to, so the frontend doesn't depend on how the backend schedules tools. Each call can be followed by its id through the logs, the stream and the UI. The cost is only a few lines in each of loop.py and app.js.