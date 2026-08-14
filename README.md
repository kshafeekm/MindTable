# MindTable

**Where AI minds meet to decide.**

MindTable is an open-source decision room. You describe a high-stakes choice, optionally upload supporting documents, and a table of AI participants debates it across simulated weeks of meetings. You can interject, inject external events, then leave with a decision summary and a written report.

[Features](#features) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Configuration](#configuration)

## Features

- **Decision rooms** — validate, debate, brainstorm, review, or advise
- **Document-aware setup** — PDF, Markdown, and TXT are parsed and used to suggest real names and context
- **Time-compressed meetings** — simulate a week or a quarter in minutes
- **Per-agent models** — assign OpenAI, Claude, Gemini, DeepSeek, Qwen, Kimi, Groq, or local Ollama
- **Live relationship graph** — watch agreement and tension evolve
- **Interjection and events** — step into the meeting or queue news for the next session
- **Summary and report** — consensus, dissent, action items, stance shifts, and a markdown export

## Quick start

### Prerequisites

- Node.js 18+
- Python 3.11+
- An OpenAI API key, or any OpenAI-compatible provider

### Setup

```bash
git clone https://github.com/kshafeekm/MindTable.git
cd mindtable

cp .env.example .env
# Set LLM_API_KEY (and optionally LLM_BASE_URL / LLM_MODEL_NAME)

npm run setup:all
```

`setup:all` installs root tools, the Next.js app, and Python dependencies from `backend/requirements-dev.txt`.

### Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The Next.js app proxies `/api/*` to the FastAPI server on port 5001.

API docs: [http://localhost:5001/docs](http://localhost:5001/docs)

### Docker

```bash
cp .env.example .env
# Set LLM_API_KEY

docker compose up --build
```

Then open [http://localhost:3000](http://localhost:3000).

## How it works

```
Describe decision + upload docs
        ↓
AI suggests participants
        ↓
Configure the room (edit people, models, knowledge)
        ↓
Run meetings (interject / inject events)
        ↓
Summary + markdown report
```

Sessions are stored as SQLite files under `backend/sessions/`. No cloud database is required.

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `LLM_API_KEY` | Yes | API key for the default model |
| `LLM_BASE_URL` | No | OpenAI-compatible base URL (default: OpenAI) |
| `LLM_MODEL_NAME` | No | Default model (default: `gpt-4o-mini`) |
| `CORS_ORIGINS` | No | Allowed origins if the browser calls the API directly |
| `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, … | No | Extra keys for per-agent model assignment |

Copy `.env.example` to `.env` in the repo root. The backend loads that file on startup.

## Project structure

```
mindtable/
├── frontend/               # Next.js 16 UI
├── backend/                # FastAPI + debate engine
│   ├── api/                # HTTP routes
│   ├── services/           # Debate, memory, model registry
│   └── tests/
├── .env.example
├── docker-compose.yml
└── LICENSE                 # MIT
```

## Development

```bash
npm run dev          # backend + frontend together
npm test             # backend pytest
npm run lint         # frontend eslint
```

## Security

This is a local, single-user tool. There is no login. Do not expose it to the public internet without adding authentication. See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Experimental extras

An older public-opinion simulation (knowledge graph + OASIS social platforms) still lives in the repo but is **not enabled**. Those routes return stub status responses. Optional dependencies:

```bash
cd backend && pip install -e ".[simulation]"
```

That path needs Zep Cloud and is not part of the supported product.

## License

MIT — see [LICENSE](LICENSE).
