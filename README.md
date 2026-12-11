# TestMaster

A practice CBT platform. Its exam screen copies the TCS iON software used for GATE, JEE Main and other Indian computer-based tests.

It has these parts:

- **Student panel.** Sign up, take tests, resume an attempt in progress, and see results with a section-wise, topic-wise and question-wise review and solutions.
- **Exam screen.** A faithful TCS iON layout. It has a question palette with the 5 statuses, Save & Next, Mark for Review & Next and Clear Response. It also has the GATE virtual scientific calculator, a virtual keypad for NAT questions, the Question Paper view, a server-side timer with auto-submit, sectional timing, and the exam summary shown before submit.
- **Admin panel.** Create and edit tests with every option, and add questions of three types: MCQ, MSQ and NAT. Questions support Markdown, LaTeX and images. Each test can use marking presets (JEE Main, GATE, JEE Advanced partial marking), shuffling, "attempt any N" sections and availability windows. The admin panel also lists attempts and users.
- **AI import.** Upload sample papers (PDF or images). Claude either copies the full paper into a draft test, or builds a short topic test from it. Questions that need a figure or that were solved by the AI are flagged for review.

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

Next, edit `backend/.env`: set `JWT_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Then continue:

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

Open **Admin > Settings** and paste an Anthropic API key from https://console.anthropic.com. You can instead set `ANTHROPIC_API_KEY` in `backend/.env`. The default model is `claude-opus-5-5`.

The key is stored in the database in plain text. Anyone with database access can read it.

## Deploy (Neon + any Node host)

1. Create a Neon project. Copy its **direct** (non-pooled) connection string; it includes `sslmode=require`. Prisma migrations need the direct connection, and this small app doesn't need the pooler.
2. On the host (Render, Railway, Fly.io, a VPS and so on), set these environment variables: `DATABASE_URL`, `JWT_SECRET` (a long random string), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ANTHROPIC_API_KEY`.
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

## Tests

```powershell
pnpm test
```
