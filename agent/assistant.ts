'use agent';
import { useModel, useTool } from '@flue/runtime';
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
        'section in your answer; the interface shows them to the user separately.'
    );
}