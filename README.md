# TestMaster

A practice CBT platform. Its exam screen copies the TCS iON software used for GATE, JEE Main and other Indian computer-based tests.

It has these parts:

- **Student panel.** Sign up, take tests, resume an attempt in progress, and see results with a section-wise, topic-wise and question-wise review and solutions.
- **Exam screen.** A faithful TCS iON layout. It has a question palette with the 5 statuses, Save & Next, Mark for Review & Next and Clear Response. It also has the GATE virtual scientific calculator, a virtual keypad for NAT questions, the Question Paper view, a server-side timer with auto-submit, sectional timing, and the exam summary shown before submit.
- **Admin panel.** Create and edit tests with every option, and add questions of three types: MCQ, MSQ and NAT. Questions support Markdown, LaTeX and images. Each test can use marking presets (JEE Main, GATE, JEE Advanced partial marking), shuffling, "attempt any N" sections and availability windows. The admin panel also lists attempts and users.
- **AI import.** Upload sample papers (PDF or images). The AI (Claude, or any OpenAI-compatible API) either copies the full paper into a draft test, or builds a short topic test from it. Diagrams are cropped from the pages automatically; only a figure it cannot crop, and answers it solved itself, are flagged for review.

The repository is laid out as follows:

| Folder | Contents |
|---|---|
| `shared/` | API types, scoring and palette state machine, shared by both sides. Has tests. |
| `backend/` | Express 5, Prisma 7 and PostgreSQL. |
| `frontend/` | React 19 and Vite. |
| `docs/tcs-ui-reference.md` | Layout and behaviour measured from the live GATE 2026 mock. |

## Run locally

Install [Node 22+](https://nodejs.org), [pnpm](https://pnpm.io) and Docker. Then run these commands in order:

```powershell
pnpm install
```

```powershell
pnpm db:up
```

```powershell
copy backend\.env.example backend\.env
```

Next, edit `backend/.env`: set `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `SECRETS_KEY` (the file shows how to generate one). Then continue:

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

Open http://localhost:5173. Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. That account is created or updated on every server start, so if you change the password in `.env`, the next start applies it.

## AI import

Open **Admin > Settings** and pick a provider:

- **Anthropic Claude**: paste a key from https://console.anthropic.com. The default model is `claude-opus-5-5`.
- **OpenAI-compatible**: any chat-completions API (OpenAI, OpenRouter, Google Gemini, Groq, or a local Ollama / LM Studio). Set the base URL, model and key. The model must support images and tool calling.

You can instead set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in `backend/.env`.

The server renders each PDF page to an image and sends it with the page text. The model calls a `crop_figure` tool to cut each diagram out of the page, checks the crop, and puts it in the question. It then calls `submit_paper` with the whole paper. Up to 60 pages per import.

The key is stored encrypted (AES-256-GCM) with `SECRETS_KEY`.

## Deploy (Neon + any Node host)

1. Create a Neon project. Copy its **direct** (non-pooled) connection string; it includes `sslmode=require`. Prisma migrations need the direct connection, and this small app doesn't need the pooler.
2. On the host (Render, Railway, Fly.io, a VPS and so on), set these environment variables: `DATABASE_URL`, `JWT_SECRET` (a long random string), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SECRETS_KEY` (keep a copy: without it, saved AI keys cannot be read), and optionally `TRUST_PROXY=1`, `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`.
3. Use this build command:
   ```
   pnpm install --prod=false && pnpm build && pnpm --filter backend db:deploy
   ```
   Use this start command:
   ```
   pnpm start
   ```
   The backend serves the built frontend on the same port. `--prod=false` matters because hosts often set `NODE_ENV=production`, which would skip the build tools.

Use a host with a long-running process, not serverless functions. AI imports run in the background inside the server process and can take several minutes.

## Security

- Passwords: bcrypt (cost 12), 8 to 72 bytes. Login errors are identical for unknown email and wrong password.
- Sessions: JWT (HS256, 7 days). The user is re-read from the database on every request, so deleting or demoting a user takes effect at once. Production refuses to start with a `JWT_SECRET` under 32 characters or an `ADMIN_PASSWORD` under 12.
- AI API keys are encrypted at rest with `SECRETS_KEY`.
- Headers: helmet with a strict CSP (same-origin only, no framing), HSTS in production, no CORS.
- Rate limits: login/register 10 per 15 min per IP, AI import 20 per hour, API 600 per minute. Set `TRUST_PROXY=1` behind a proxy.
- Uploads: PNG, JPEG, WebP and GIF only, checked by file signature (SVG is rejected). Assets are served with `nosniff` and a locked-down CSP.
- Database: use the Neon connection string with `sslmode=require` (TLS). Neon encrypts data at rest and offers point-in-time restore for backups.
- Keep `SECRETS_KEY` and `JWT_SECRET` only in the host's secret environment variables. Rotate by changing them: a new `JWT_SECRET` logs everyone out; a new `SECRETS_KEY` means re-entering AI keys.

Known limits: the login token lives in localStorage, so an XSS bug would expose it (the CSP is the mitigation). Rate limits are in memory, per instance.

## Tests

```powershell
pnpm test
```

Tests that need the local database (`pnpm db:up` first):

```powershell
pnpm test:db
```
