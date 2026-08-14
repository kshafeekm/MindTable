# Security Policy

## Supported versions

This project is under active development. Please report issues against the latest `main` branch.

## Reporting a vulnerability

Do **not** open a public GitHub issue for security problems.

Email the maintainers or use GitHub's private vulnerability reporting on the repository.

Include:

- A description of the issue
- Steps to reproduce
- Impact
- Any suggested fix

## Notes for operators

- `LLM_API_KEY` and other provider keys must never be committed. Use `.env` locally and your host's secret store in production.
- Session databases under `backend/sessions/` can contain decision topics and uploaded document text. Treat them as sensitive.
- The default setup is a single-user local tool. There is no authentication layer. Do not expose the API to the public internet without adding auth and tighter CORS.
