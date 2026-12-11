# AntigravityBridge

A self-hosted API gateway that puts the official Antigravity CLI (`agy`) behind per-account API keys: `/ask`, `/jobs`, resume, `jsonSchema`, optional MCP, a web UI and docs. Same flow as ClaudeBridge and CopilotBridge.

## How login works

Antigravity's OAuth login is machine-wide (OS keyring), so it cannot be isolated per account. The host signs in **once** with `agy login`, and every gateway account shares that login. What stays per account: conversation history, API keys and run state (under `.agy-sessions/<id>/home`, used as HOME for `agy`).

## Setup

Requires Node 18+, MySQL and `agy`.

```
# install agy into vendor/agy (or put it on PATH / set AGY_BIN)
irm https://antigravity.google/cli/install.ps1 -OutFile i.ps1; .\i.ps1 -d .\vendor\agy --skip-path --skip-aliases
agy login            # once, on this host
copy .env.example .env   # set MySQL credentials
npm install
npm start            # http://localhost:4580
npm test             # uses a fake agy, no login needed
```

Open the UI, create an API key on the Account page, then:

```
curl -X POST http://localhost:4580/ask -H "Authorization: Bearer agk_..." -H "Content-Type: application/json" -d '{"prompt":"hi"}'
```

See `/docs.html` for the full API.

## Notes

- Prompts go through stdin as stream-json (`-p=`), avoiding the Windows command-line limit.
- Every call runs in a throwaway working directory with a `--settings` file that denies shell, file and URL tools. Without it, headless `agy` runs shell commands. MCP servers are allowed only by name from `MCP_SERVERS_JSON`.
- `model` accepts ids from `GET /auth/models`. Ids ending in `-low/-high/...` already fix the effort, so combining them with `effort` is rejected by `agy`.
- `GET /auth/usage` shows the shared login's remaining quota.
