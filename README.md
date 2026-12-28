# Requirements
Node.js 22.19.0 or newer
A Gemini API key
A Brave Search API key

# Setup
Install dependencies:
$ npm install
Create a .env file in the project root:
GEMINI_API_KEY=your_gemini_key
BRAVE_API_KEY=your_brave_key

Build the browser copy of the Flue SDK (only needed if static/vendor/flue-sdk.js is missing or you change the SDK version):
$ npm run build:sdk

If this fails with an install-script error, run 
$ npm install-scripts approve esbuild 
and try again.

# Run
$ npm run dev

Open the URL printed in the terminal (usually http://localhost:5173).