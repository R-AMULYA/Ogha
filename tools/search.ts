import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { fail, ok } from './result.ts';

const SEARCH_URL = 'https://api.search.brave.com/res/v1/web/search';
const TIMEOUT_MS = 8000;
const MAX_RESULTS = 5;

export const webSearch = defineTool({
    name: 'web_search',
    description:
        'Search the web for current information: news, facts, events, scores, schedules, or anything ' +
        "else that may have happened or changed recently. Always use this for questions containing words " +
        "like 'latest', 'last', 'current', 'most recent', or about any ongoing competition or event — " +
        'your own training knowledge is frequently stale or wrong about these, even when it feels ' +
        'confident. Once you have results, answer from them directly rather than falling back on what ' +
        'you already believed.',
    input: v.object({
        query: v.pipe(
            v.string(),
            v.description('A focused search query capturing what the user wants to know.'),
        ),
    }),
    async run({ data, context }) {
        const query = data.query.trim();
        if (!query) {
            return fail({ error: 'bad_arguments', message: 'Search query was empty.' });
        }

        const apiKey = process.env.BRAVE_API_KEY;
        if (!apiKey) {
            return fail({
                error: 'config_error',
                message: 'Search is not configured: BRAVE_API_KEY is missing on the server.',
            });
        }

        const url = new URL(SEARCH_URL);
        url.searchParams.set('q', query);
        url.searchParams.set('count', String(MAX_RESULTS));

        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        const signal = context.abortSignal ? AbortSignal.any([context.abortSignal, timeout]) : timeout;

        let res: Response;
        try {
            res = await fetch(url, {
                headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
                signal,
            });
        } catch (e) {
            if (timeout.aborted) {
                return fail({ error: 'timeout', message: 'The search service timed out.' });
            }
            return fail({ error: 'upstream_error', message: `Search service failed: ${(e as Error).message}` });
        }

        if (res.status === 429) {
            return fail({ error: 'rate_limited', message: 'Search service rate limit hit. Try again shortly.' });
        }
        if (res.status === 401 || res.status === 403) {
            return fail({ error: 'auth_error', message: 'Search service rejected the API key.' });
        }
        if (!res.ok) {
            return fail({
                error: 'upstream_error',
                message: `Search service returned status ${res.status}.`,
            });
        }

        let body: unknown;
        try {
            body = await res.json();
        } catch {
            return fail({ error: 'bad_response', message: 'Search service returned an unreadable response.' });
        }

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
            return fail({ error: 'bad_response', message: 'Search service returned an unexpected response.' });
        }

        const webResults = (body as { web?: { results?: unknown } }).web?.results;
        if (!Array.isArray(webResults) || webResults.length === 0) {
            return ok({ query, results: [], note: 'No results found for this query.' });
        }

        const results = webResults
            .slice(0, MAX_RESULTS)
            .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
            .map((r) => ({
                title: typeof r.title === 'string' ? r.title : '',
                url: typeof r.url === 'string' ? r.url : '',
                snippet: typeof r.description === 'string' ? r.description : '',
            }));

        return ok({ query, results });
    },
});