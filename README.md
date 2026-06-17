# AI Opportunity Diagnostic

A guided intake tool that interviews a business owner (by voice or text) and produces an
internal AI-opportunity diagnosis for the team — where AI can save the business the most time
and money, and what to pitch.

Built for MCO. React + Vite, powered by the Anthropic API.

## How it works

1. **Welcome / confidentiality** → **intake** (business name, industry, description, optional website).
2. If a website is given, the app **scrapes it** for context.
3. Claude runs **research + generates ~7 plain-language discovery questions**.
4. The owner answers (voice or text). Claude **scores 7 business functions**
   (lead gen, sales, fulfillment/ops, customer comms, back office, people/HR, knowledge),
   picks the **highest-leverage area**, and generates **5 deep-dive questions**.
5. After round 2, Claude (Opus) writes an **internal diagnosis / scoping report**, which is
   **emailed to the team** (Resend). The client sees only a thank-you screen; a hidden tap
   target reveals the internal report with copy/download.

## Tech stack

- **Frontend:** React 19 + Vite, Tailwind
- **AI:** Anthropic API (`claudeJSON` helper in `src/api/claude.js`)
- **Email:** Resend (`src/api/notify.js`)
- **Serverless:** `api/` (Vercel functions — Anthropic proxy + site scraper)
- **Deploy:** Vercel

## Local setup

```bash
npm install
cp .env.example .env.local   # then fill in real values (see below)
npm run dev
```

### Environment variables (`.env.local`)

| Variable | Purpose |
|----------|---------|
| `VITE_ANTHROPIC_API_KEY` | Anthropic API key |
| `VITE_RESEND_API_KEY` | Resend API key (team email delivery) |
| `VITE_TEAM_EMAIL` | Where diagnosis reports are sent |
| `VITE_FROM_EMAIL` | Verified Resend sender address |

`.env.local` is gitignored — never commit real keys.

## Build & deploy

```bash
npm run build     # outputs to dist/
npm run preview   # preview the production build locally
```

Deployed on Vercel (push or `vercel --prod`).

## ⚠️ Known issue — start here

The API keys are currently read on the **client** via `import.meta.env.VITE_*`
(`src/api/claude.js`, `src/api/notify.js`). The `VITE_` prefix bundles them into the
**public browser JavaScript**, so they're exposed to anyone who inspects the deployed site.

**First priority for whoever picks this up:** move the Anthropic + Resend calls fully behind the
serverless functions in `api/` (read keys from server-side env **without** the `VITE_` prefix),
and have the frontend call those endpoints. There's already an Anthropic proxy stub at
`api/anthropic/v1/messages.js` to build on. Rotate the existing keys once refactored.

## Project structure

```
api/                      Vercel serverless functions
  anthropic/v1/messages.js  Anthropic proxy (use this to hide the key)
  scrape.js                 Website scraper
src/
  App.jsx                 Whole app flow (intake -> questions -> scoring -> diagnosis)
  api/claude.js           Anthropic request helper
  api/notify.js           Resend email of the diagnosis
  components/             Layout, VoiceInput
  store/session.js        Session state persistence
```
