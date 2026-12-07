# CraftSite — AI Website Builder & Static Hosting Platform

CraftSite is a production-oriented, browser-first AI website builder and static slug hosting platform powered by React, Vite, Monaco Editor, JSZip, Firebase Authentication, and Firebase Realtime Database (RTDB).

## Architecture Overview

- **Frontend**: React 19 + Vite + Tailwind CSS v4 (White & Black / Black & White switchable theme)
- **Authentication**: Firebase Authentication (Email/Password, Google Sign-In, Password Reset)
- **Database**: Firebase Realtime Database ONLY (no Firestore, no Firebase Storage, no SQL)
- **Hosting**: Static Vercel deployment (`vercel.json`) with zero serverless functions
- **AI Providers (BYOK)**: Google Gemini (with High Thinking mode), OpenAI, OpenRouter, and Anthropic Claude
- **Code Editor & Bundler**: Monaco Editor (`@monaco-editor/react`), JSZip, and sandboxed multi-page `srcDoc` iframe bundler
- **Standalone Editions**: `SHTML/User.html` and `SHTML/Admin.html`

## Local Setup & Installation

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

Run core unit tests:

```bash
npx --yes tsx --test src/utils/craftsite.test.ts
```

## Firebase Setup

1. Open the [Firebase Console](https://console.firebase.google.com/) for project `craftsite-e7780` (or create your own project).
2. Enable **Authentication → Sign-in method**:
   - Email/Password
   - Google (optional)
3. Enable **Realtime Database** (`https://craftsite-e7780-default-rtdb.firebaseio.com`).
4. Verify or update `src/config/firebase.js` (and the inline `firebaseConfig` in `SHTML/User.html` and `SHTML/Admin.html`) with your Firebase Web Config object.

## Security Rules Deployment

### Development Rules (Isolated Testing Only)

Use `database.rules.dev.json` **only** in a disposable development Firebase project:

```json
{
  "rules": {
    ".read": "auth != null",
    ".write": "auth != null"
  }
}
```

### Production Rules (`database.rules.json`)

1. Register your initial owner account in CraftSite (the first registered account is automatically bootstrapped into `/administrators/{uid}` if no administrators exist).
2. Copy your Firebase Authentication UID from `/account` or the Firebase Console.
3. Replace `REPLACE_WITH_ROOT_SUPER_ADMIN_UID` in `database.rules.json` with your exact Firebase UID.
4. Paste `database.rules.json` into **Firebase Console → Realtime Database → Rules** and click **Publish**.

Production rules enforce:
- Private projects, files, memory, chats, and versions are readable/writable only by `auth.uid === $uid`.
- Users cannot grant themselves Premium or Admin roles, modify plans, or alter audit logs.
- Only `/publishedSites/{slug}` snapshots are publicly readable.

## Static Vercel Deployment

1. Push the repository to GitHub/GitLab/Bitbucket.
2. Import into Vercel as a **Vite** static project (`Build Command: npm run build`, `Output Directory: dist`).
3. `vercel.json` routes all platform paths and `/:siteSlug/:pagePath` requests to `/index.html` without any Vercel Serverless or Edge Functions.

## AI Provider API Keys (BYOK)

Users connect their own API keys in **Settings → API Keys**:
- Keys are held strictly in browser session memory (RAM) and cleared immediately on sign-out or page reload.
- Keys are never written to Firebase RTDB, URLs, logs, or exported ZIP archives.
- Models are discovered dynamically from each provider's live API.

## Manual Telegram Subscription Workflow

1. Sign in as Super Admin and open `/admin/settings`.
2. Configure your **Super Admin Telegram DM URL** (e.g., `https://t.me/yourusername`) and **Payment Instruction Message**.
3. Users select Premium on `/pricing`, click **Contact Super Admin on Telegram** (or use **Copy Message**), and send their email.
4. After manual payment verification, grant Premium in `/admin/subscriptions` with the desired duration.

## Standalone SHTML Usage

`SHTML/User.html` and `SHTML/Admin.html` are self-contained single-file HTML applications connected to the same Firebase project.

**Important `file://` Browser Limitation**:
Modern browsers restrict `localStorage`/IndexedDB Firebase Auth persistence and cross-origin operations when HTML files are opened directly via `file:///...`. When opened over `file://`, both files display a warning banner. To run them cleanly in Chrome, serve the directory over local HTTP:

```bash
npx serve .
# or
python3 -m http.server 8080
```

Then open `http://localhost:8080/SHTML/User.html` or `http://localhost:8080/SHTML/Admin.html`.

## Known Browser-Only Limitations

- **API Key Protection**: Without a backend proxy, browser-side BYOK calls expose the API key in the user's own browser network inspector during the active session.
- **CORS Restrictions**: Providers like Anthropic require `anthropic-dangerous-direct-browser-access` headers; restrictive corporate proxies or browsers may block direct calls without a backend relay.
- **Public Site Hosting**: Because Vercel static hosting serves `index.html` for all dynamic slugs, published sites load client-side from Firebase RTDB; search engine crawlers without JS execution will see the SPA shell rather than SSR HTML.

## CraftSite Companion & Remote MCP Server

CraftSite exposes a stateless Streamable HTTP Remote MCP Server and REST API authenticated with OAuth 2.0 + PKCE (`S256`) so ChatGPT and external AI agents can build, edit, version, and publish websites on an authorized user's account.

- **Remote MCP URL**: `<baseUrl>/mcp`
- **OAuth Protected Resource Metadata**: `<baseUrl>/.well-known/oauth-protected-resource`
- **OAuth Authorization Server Metadata**: `<baseUrl>/.well-known/oauth-authorization-server`
- **OpenAPI 3.1 Schema**: `<baseUrl>/.well-known/openapi.json` (and `/api/companion/v1/openapi.json`)
- **OAuth Authorize UI**: `<baseUrl>/oauth/authorize`
- **OAuth Token Endpoint**: `<baseUrl>/api/oauth/companion/token`
- **Companion Setup & Grants Dashboard**: `<baseUrl>/settings/integrations/companion`

In production, configure `COMPANION_SESSION_SECRET` (or `OAUTH_SESSION_SECRET`) in your environment secrets so issued Companion tokens remain valid across server restarts.

