export type ToolFailure = {
    error: string;
    message: string;
    [key: string]: unknown;
};

export function ok(payload: unknown): string {
    return JSON.stringify(payload);
}

export function fail(payload: ToolFailure) {
    return {
        output: [{ type: 'text' as const, text: JSON.stringify(payload) }],
        isError: true as const,
    };
}