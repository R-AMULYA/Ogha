# Requirements
Node.js 22.19.0 or newer
A Gemini API key
A Brave Search API key
Gmail access token 

# Setup
Install dependencies:
$ npm install

Create a .env file in the project root:
GEMINI_API_KEY=your_gemini_key
BRAVE_API_KEY=your_brave_key
GMAIL_ACCESS_TOKEN=your_gmail access_token 

Build the browser copy of the Flue SDK (only needed if static/vendor/flue-sdk.js is missing or you change the SDK version):
$ npm run build:sdk

If this fails with an install-script error, run 
$ npm install-scripts approve esbuild 
and try again.

# Run
$ npm run dev

Open the URL printed in the terminal (usually http://localhost:5173).


## To connect Gmail with an MCP (Model Context Protocol) server, you generally need Google OAuth 2.0 credentials.

There are two important tokens to understand:
- Access Token: Used by your MCP server to access Gmail APIs. Usually expires after approximately 1 hour.
- Refresh Token: Used to generate new access tokens without asking the user to log in again.
For a persistent MCP connection, you should obtain a Refresh Token, not just an Access Token.

## Step 1: Create a Google Cloud project
1. Open Google Cloud Console
2. Sign in with your Gmail account.
3. Create a new project.
4. Give it a name, such as `gmail-mcp-server`.
5. Select the newly created project.

## Step 2: Enable Gmail API
1. Navigate to Gmail API
2. Select your project.
3. Click **Enable**.

## Step 3: Configure OAuth consent screen
1. Open Google Auth Platform
2. Configure your application:
   - App name: `Gmail MCP`
   - User support email: Your Gmail address
   - Audience: External (if using a personal Gmail account).
   - Developer contact email: Your Gmail address.
3. Save the configuration.
For an app in Testing mode, add your Gmail account under Test users.

## Step 4: Create OAuth Client ID and Client Secret
1. Go to Google Cloud Credentials
2. Click Create Credentials → OAuth client ID.
3. Choose application type: Web application.
4. Enter a name: `Gmail MCP Client`.
5. Under Authorized redirect URIs, add: https://developers.google.com/oauthplayground
6. Click Create.
7. Copy and securely save:
   - Client ID
   - Client Secret
These credentials will be used to generate your refresh token.

## Step 5: Generate the Gmail Refresh Token
Open Google's OAuth 2.0 Playground
1. Click the settings icon ().
2. Enable **Use your own OAuth credentials**.
3. Enter your OAuth Client ID.
4. Enter your OAuth Client Secret.
5. Make sure these settings are selected:
   - OAuth flow: Server-side
   - Access type: Offline
   - Force prompt: Consent Screen
6. Close the settings.

## Step 6: Authorize Gmail permissions
In Step 1 of OAuth Playground, enter the Gmail scopes you need.
Choose based on what your MCP server should do
Then:
1. Click Authorize APIs.
2. Select your Gmail account.
3. Review the requested permissions.
4. Click Allow.

## Step 7: Exchange authorization code for tokens
1. After authorization, OAuth Playground will return you to Step 2.
2. Click Exchange authorization code for tokens.
3. You should receive:
   - Access Token
   - Refresh Token
   - Token Type
   - Expires In

Important - Copy and save the Refresh Token. This is the important credential for persistent MCP authentication.

## Step 8: Configure your Gmail MCP server

Your MCP server will generally need these credentials:
GOOGLE_CLIENT_ID=your_client_id
GOOGLE_CLIENT_SECRET=your_client_secret
GOOGLE_REFRESH_TOKEN=your_refresh_token
Your MCP implementation should use the refresh token to obtain fresh access tokens automatically.

# Description
This is a browser-based AI assistant built with Flue. It supports
conversational chat, web search, and weather lookups. The extended
MCP implementation adds Gmail integration and automated email
replies.

# Key Implementations

Flue Framework
- Integrated the Flue SDK into the vanilla HTML, CSS, and JavaScript frontend.
- Used createFlueClient() and createConversation() to establish and manage chat sessions.
- Implemented session-based conversations using browser sessionStorage.
- Connected the frontend to a server-side Flue agent through a Hono backend route.
- Configured a Gemini-powered agent with instructions and tools for web search and weather.
- Used conversation subscriptions to update the chat interface as messages, tool calls, and responses arrive.
- Bundled the browser SDK with esbuild so it could be loaded by the frontend.

MCP Integration
- Integrated the Gmail MCP server with the Flue agent to enable Gmail thread search and email reading.
- Exposed selected Gmail MCP tools for searching threads, retrieving messages, and creating drafts.
- Implemented a reply-proposal flow where users can review and confirm an email before it is sent.
- Added Gmail API routes for sending confirmed replies, viewing inbox emails, and managing auto-reply settings.
- Developed a background email watcher that generates replies for approved senders.
- Added configurable draft-only and automatic-send modes, with safeguards such as sender allow-lists, duplicate prevention, and reply limits.

# Summary: 
Flue provides the agent and conversation infrastructure,
while MCP extends the assistant's capabilities by connecting it to
Gmail. This keeps the frontend focused on the user interface and allows
the backend agent to manage reasoning, tool selection, and integrations.