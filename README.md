<div align="center">

<img src="docs/logo.svg" width="96" height="96" alt="TestMaster logo">

# TestMaster

**Practice for GATE, JEE and other Indian CBT exams on a screen that looks and behaves like the real TCS iON exam software.**

[![Node 24](https://img.shields.io/badge/Node-24-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![Prisma + PostgreSQL](https://img.shields.io/badge/Prisma-PostgreSQL-4169E1?logo=postgresql&logoColor=white)](https://www.prisma.io)
[![Docker Compose](https://img.shields.io/badge/Deploy-Docker_Compose-2496ED?logo=docker&logoColor=white)](#deploy-with-docker)

</div>

<table>
  <tr>
    <td><img src="docs/screenshots/exam-mcq.png" alt="Exam screen with the question palette"></td>
    <td><img src="docs/screenshots/exam-nat-calculator.png" alt="Numerical answer question with the virtual keypad and calculator"></td>
  </tr>
  <tr>
    <td align="center"><sub>Question palette with all five statuses</sub></td>
    <td align="center"><sub>NAT keypad and the GATE virtual calculator</sub></td>
  </tr>
</table>

## Features

- **Exam screen.** The TCS iON layout, measured from the live GATE 2026 mock. Question palette with the 5 statuses, Save & Next, Mark for Review & Next, Clear Response, Question Paper view, sectional timing, server-side timer with auto-submit, and the exam summary before submit.
- **GATE virtual calculator.** Reproduces the real one key for key: checked against 83 key sequences recorded on the official calculator.
- **Student panel.** Take tests, resume an attempt, and review results by section, topic and question, with solutions.
- **Admin panel.** Build tests with MCQ, MSQ and NAT questions in Markdown and LaTeX, with images. Marking presets (JEE Main, GATE, JEE Advanced partial marking), shuffling, "attempt any N" sections, attempt limits and availability windows.
- **Invite-only accounts.** There is no public sign-up. Admins add students on **Admin > Users** (with a generated password to hand out) and can reset passwords there.
- **AI import.** Upload sample papers (a PDF, or an image for a one-page paper), each with its official answer key if that is a separate file. The AI copies the full paper into a draft test, or builds a short topic test from one or more papers. Diagrams are cropped from the pages automatically. Works with Claude or any OpenAI-compatible API.
- **AI from the web.** Describe the paper you want (exam, subjects, difficulty, number of questions) and the AI searches the internet for real questions and builds a draft test, with a source link in each solution.
- **Secure by default.** Encrypted API keys, bcrypt passwords, strict CSP, rate limits and upload checks. See [Security](#security).

## Deploy with Docker

You need Docker with Compose and a PostgreSQL database. [Neon](https://neon.tech) works well: use its **direct** (non-pooled) connection string.

1. Clone the repository:
   ```bash
   git clone https://github.com/ShambaC/TestMaster.git
   cd TestMaster
   ```
2. Create the settings file and fill it in:
   ```bash
   cp .env.example .env
   nano .env
   ```
   Generate the two secrets with `openssl rand -base64 48` (for `JWT_SECRET`) and `openssl rand -hex 32` (for `SECRETS_KEY`).
3. Build and start:
   ```bash
   docker compose up -d --build
   ```

Two services start:

| Service | Port (from `.env`) | What it does |
|---|---|---|
| `frontend` | `FRONTEND_PORT` (default 8080) | nginx serving the app and proxying `/api` to the backend. **Open this one.** |
| `backend` | `BACKEND_PORT` (default 4000) | The API. Applies database migrations on every start. |

Open the site and create the admin account. Until an admin exists, every page leads to this setup screen, and whoever opens it first becomes the admin. So finish setup right after the first deploy.

To add a sample GATE-style test:

```bash
docker compose exec backend pnpm seed
```

To update after a `git pull`, run `docker compose up -d --build` again.

> [!IMPORTANT]
> Back up `SECRETS_KEY`. Without it, saved AI API keys cannot be decrypted and must be re-entered.
>
> Browsers only need the frontend port. If you don't need direct API access, block `BACKEND_PORT` in your firewall: requests that skip nginx can fake their client IP and dodge the rate limits.
>
> For HTTPS, put a reverse proxy such as Caddy in front of the frontend port and set `TRUST_PROXY=2`.

## Configuration

All settings live in `.env` (see [`.env.example`](.env.example)).

| Variable | Required | Description |
|---|---|---|
| `FRONTEND_PORT`, `BACKEND_PORT` | | Host ports. Defaults 8080 and 4000. |
| `DATABASE_URL` | yes | PostgreSQL connection string, with `sslmode=require` for Neon. |
| `JWT_SECRET` | yes | Signs login tokens. At least 32 characters. |
| `SECRETS_KEY` | yes | 64 hex characters. Encrypts AI API keys in the database. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | | Fallback AI keys if none is saved in Admin > Settings. |
| `TRUST_PROXY` | | Proxy hops in front of the backend. Default 1 (nginx). |

## AI import

Open **Admin > Settings** and pick a provider:

- **Anthropic Claude.** Paste a key from [console.anthropic.com](https://console.anthropic.com). The default model is `claude-opus-5-5`.
- **OpenAI-compatible.** Any chat-completions API: OpenAI, OpenRouter, Google Gemini, Groq, or a local Ollama or LM Studio. Set the base URL, model and key. The model must support images and tool calling.

After entering a key, click **Fetch available models** to pick the model from the provider's list. One model is used for every AI task.

The server renders each PDF page to an image and sends it with the page text. The model calls a `crop_figure` tool to cut each diagram out of the page, checks the crop, and puts it in the question. It finishes by calling `submit_paper` with the whole paper. Only a figure it cannot crop is flagged for you to upload. Up to 100 pages per import, answer keys included (two GATE papers with their keys fit).

### Papers with a separate answer key

Some papers publish the official key as its own PDF (GATE does, with one key per paper and set). On **Admin > AI Import**, add the key in the **Answer key** slot next to its paper. The AI takes the answers, question types and marks from the key instead of solving the questions, and marks them as from the key. A question the key gives marks to all (MTA) is solved by the AI and noted in its solution.

**FULL** takes one paper. **TOPIC** takes up to 10: add them one at a time with **Add another paper**, each with its own key, so every key stays with the right paper.

### Generate a paper from the web

On **Admin > AI Import**, choose **WEB**, describe the paper and set the question count. The AI searches the web, copies questions with their published answers where it can, and writes a solution with a source link for each. Questions are text only (no figures). The result is an unpublished draft for you to review.

Web search works with **Anthropic Claude** (built-in web search and page fetch), **OpenAI** with a search model (its name contains `search`), and **OpenRouter** (any model, through its web plugin). Other OpenAI-compatible providers have no web search.

## Local development

Install [Node 24](https://nodejs.org), [pnpm](https://pnpm.io) and Docker. Then run these commands in order:

```powershell
pnpm install
```

```powershell
pnpm db:up
```

```powershell
copy backend\.env.example backend\.env
```

Edit `backend/.env`: set `JWT_SECRET` and `SECRETS_KEY`. Then:

```powershell
pnpm --filter backend db:deploy
```

```powershell
pnpm --filter backend build
```

```powershell
pnpm --filter backend seed
```

```powershell
pnpm dev
```

Open http://localhost:5173. On a fresh database it asks you to create the admin account.

### Tests

```powershell
pnpm test
```

Tests that need the local database (run `pnpm db:up` first):

```powershell
pnpm test:db
```

### Project layout

| Folder | Contents |
|---|---|
| `shared/` | API types, scoring and the palette state machine, used by both sides. |
| `backend/` | Express 5, Prisma 7, PostgreSQL, the AI import pipeline. |
| `frontend/` | React 19 and Vite. The exam screen is in `src/exam`. |
| `docs/tcs-ui-reference.md` | Layout and behaviour measured from the live GATE 2026 mock. |

## Security

- **Passwords.** bcrypt (cost 12), 8 to 72 bytes (admin: at least 12). No password is kept in env files: the first admin is created on the setup screen. Login errors are the same for an unknown email and a wrong password.
- **Sessions.** JWT (HS256, 7 days). The user is re-read from the database on every request, so deleting or demoting a user takes effect at once. The server refuses to start with a short `JWT_SECRET`.
- **API keys.** Encrypted at rest with AES-256-GCM using `SECRETS_KEY`.
- **Headers.** Strict CSP (same origin only, no framing), `nosniff`, HSTS in production.
- **Rate limits.** Login and setup: 10 per 15 minutes per IP. AI import: 20 per hour. API: 600 per minute.
- **Uploads.** PNG, JPEG, WebP and GIF only, checked by file signature. SVG is rejected. Images no test uses any more (deleted tests, replaced images) are deleted automatically once they are a day old. Uploaded papers for AI import are never stored: they stay in memory for the job only.
- **Database.** Use TLS (`sslmode=require`). Neon encrypts data at rest and offers point-in-time restore.
- **Secrets.** Keep `SECRETS_KEY` and `JWT_SECRET` only in `.env` on the server. Changing `JWT_SECRET` logs everyone out; changing `SECRETS_KEY` means re-entering AI keys.

Known limits: the login token lives in localStorage, so an XSS bug would expose it (the CSP is the mitigation). Rate limits are kept in memory, per instance.
