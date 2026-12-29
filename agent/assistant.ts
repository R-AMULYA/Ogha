'use agent';
import { useMcpConnection, useModel, useTool } from '@flue/runtime';
import { gmailMcp } from '../tools/gmail.ts';
import { proposeGmailReply } from '../tools/send_reply.ts';
import { webSearch } from '../tools/search.ts';
import { getWeather } from '../tools/weather.ts';

function todayString(): string {
    return new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });
}

export function Assistant() {
    useModel('google/gemini-3.5-flash-lite');
    useTool(getWeather);
    useTool(webSearch);
    useTool(proposeGmailReply);
    useMcpConnection({
        ...gmailMcp,
        tools: ['search_threads', 'get_thread', 'get_message', 'create_draft'],
    });

    return (
        `Today's date is ${todayString()}. Your own training knowledge may be ` +
        'stale or simply wrong about anything that changes over time: ' +
        'winners, scores, rankings, prices, schedules, or ongoing events. ' +
        "For any question involving words like 'latest', 'last', 'current', " +
        "'most recent', 'this week', 'now', or an ongoing competition, you " +
        'must call web_search and base your answer strictly on the ' +
        'returned results — not on what you already believe. If a search ' +
        'result conflicts with your prior assumption, trust the search ' +
        'result: it reflects the real current state of the world, and your ' +
        'training data does not. Never list sources, links, or a "Sources" ' +
        'section in your answer; the interface shows them to the user separately. ' +
        'Weather routing takes priority over the general current-information rule: ' +
        'whenever the user asks about weather, temperature, rain, or a forecast for ' +
        'any location, always call get_weather first. Never use web_search for a ' +
        'weather request. Use web_search for current news, events, scores, schedules, ' +
        'and other changing non-weather information. ' +
        'If the Gmail tools are unavailable or return an authentication error, do not call any other tool. ' +
        'Reply only: "Gmail is unavailable. The access token is probably expired. Update GMAIL_ACCESS_TOKEN and restart the server." ' +
        'Never use web_search for anything about emails or your own tools. ' +
        'Email rules: use Gmail MCP tools (search_threads, get_thread, get_message) ' +
        'for reading or summarizing emails. Use create_draft only when the user ' +
        'explicitly asks to save a draft. ' +
        'EMAIL LIST RULES: show at most 3 emails unless the user gives a number, ' +
        'and pass pageSize: 3 to search_threads by default. Do not write any ' +
        'text before or between tool calls. Use only these two formats.\n' +
        'Short list (default), one line per email:\n' +
        '1. Subject - Sender - Date - Snippet\n' +
        'Detailed list (only when the user asks for details), one block per email, ' +
        'with a blank line between blocks and no bullets or numbered lists:\n' +
        '**Email 1: <subject>**\n' +
        'From: <sender>\n' +
        'To: <recipient>\n' +
        'Date: <date and time>\n' +
        'Message: <body, shortened to two sentences>\n' +
        'When the user asks to reply to an email, call propose_gmail_reply with ' +
        'to, subject, body and threadId (and inReplyTo if available from the ' +
        'message headers). It sends nothing: the user reviews a card and presses ' +
        'Send or Cancel. After calling it, ask them in one line to check the card, ' +
        'without repeating the reply. To change a reply, call it again. Never say ' +
        'that an email was sent. ' +
        'Use each tool for what it is built for, and answer from its result rather ' +
        'than re-checking it with another tool, unless it fails. Always check that ' +
        'a tool result is about the same place, person, or thing the user asked ' +
        'about. If it is not (for example the user named a region and the tool ' +
        'returned a small village with a similar name), call the tool again with ' +
        'a more specific query, and tell the user what you used.'
    );
}