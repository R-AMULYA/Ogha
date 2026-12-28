import { defineMcpConnection } from '@flue/runtime';

export const gmailMcp = defineMcpConnection({
    name: 'gmail',
    url: 'https://gmailmcp.googleapis.com/mcp/v1',
    auth: process.env.GMAIL_ACCESS_TOKEN,
    optional: true, // Prevents the whole chatbot from crashing if the token expires or isn't set
});