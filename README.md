# Edvido MCP Server

Remote [Model Context Protocol](https://modelcontextprotocol.io) server for [Edvido](https://www.edvido.com), a marketplace of verified digital agencies in Turkey, the UAE and worldwide. It lets an AI assistant search agencies, read profiles, compare agencies side by side, look up advertising award winners and prepare a quote request.

| | |
|---|---|
| Endpoint | `https://mcp.edvido.com/mcp` |
| Transport | Streamable HTTP (stateless, `POST`) |
| Authentication | None |
| Price | Free |
| Guide | https://www.edvido.com/mcp |

The server is hosted by Edvido. There is nothing to install or run locally: add the endpoint to your MCP client. This repository contains the source code of the server (TypeScript, Node.js) and its documentation. The same code also serves [mcp.dijitalajanslar.com](https://github.com/Edvido/dijitalajanslar-mcp), where it answers with the Turkish directory's data only.

## Connect

**Claude (web, desktop, mobile)**: open [Connectors](https://claude.ai/customize/connectors) → Add → Add custom connector → paste `https://mcp.edvido.com/mcp` → Continue → No sign-in → Add. Then turn it on from the plus button in a chat.

**Claude Code**

```bash
claude mcp add --transport http edvido https://mcp.edvido.com/mcp
```

**ChatGPT (web; Business, Enterprise and Edu workspaces)**: open [chatgpt.com/plugins](https://chatgpt.com/plugins) → plus → Add custom MCP server → Server URL `https://mcp.edvido.com/mcp` → No authentication → Create as a plugin.

**Gemini CLI**

```bash
gemini mcp add --transport http edvido https://mcp.edvido.com/mcp
```

**Cursor and other clients that read `mcp.json`**

```json
{
  "mcpServers": {
    "edvido": {
      "url": "https://mcp.edvido.com/mcp"
    }
  }
}
```

**VS Code**: Command Palette → `MCP: Add Server` → HTTP → paste the endpoint.

## Tools

| Tool | What it does | Writes anything? |
|---|---|---|
| `search_agencies` | Finds verified agencies by service category and city. Returns name, rating, services, city, awards and profile URL. | No |
| `get_agency` | Full profile of one agency: description, sectors, portfolio highlights, rating, awards. | No |
| `compare_agencies` | Compares 2 or 3 agencies: services, sectors, team size, experience, location, ratings and a neutral summary. Returns the comparison page URL. | No |
| `list_categories` | Lists every service category with its slug and listing page URL. | No |
| `search_awards` | Finds advertising award winners by award, year, result, agency, brand or country (Cannes Lions, Effie, Clio, One Show, Webby, Eurobest, Epica, Dubai Lynx, Felis, Kristal Elma and more). | No |
| `get_agency_quotes` | Takes a need in plain language, picks the category, returns up to 5 matching agencies and a private link with the brief filled in. | Saves a draft only |
| `prepare_project_request` | Saves a project brief as a draft and returns a private link to submit it. | Saves a draft only |
| `prepare_agency_signup` | For agency owners: saves a registration draft and returns a private link to finish it. | Saves a draft only |

### The `site` parameter

Every agency tool takes `site`, which selects the market:

| Value | Market | Language |
|---|---|---|
| `edvido-global` | [edvido.com](https://www.edvido.com), worldwide | English |
| `edvido-tr` | [edvido.com/tr](https://www.edvido.com/tr), Turkey | Turkish |
| `edvido-ae` | [edvido.ae](https://www.edvido.ae), United Arab Emirates | English |
| `dijitalajanslar` | [dijitalajanslar.com](https://www.dijitalajanslar.com), Turkish agency directory | Turkish |

### Main parameters

| Tool | Required | Optional |
|---|---|---|
| `search_agencies` | `site`, `category` (slug or plain words such as `seo`) | `city` (city or country), `budget` (monthly, TRY), `page`, `pageSize` (max 25) |
| `get_agency` | `site`, `slug` | |
| `compare_agencies` | `site`, `slugs` (2 or 3) | |
| `list_categories` | `site` | |
| `search_awards` | `region` (`turkey`, `us`, `europe`, `france`, `uae`) | `award`, `year`, `result`, `agency`, `brand`, `country`, `query`, `include_shortlist`, `page`, `pageSize` |
| `get_agency_quotes` | `site`, `need` | `category`, `city`, `budget`, `company_name`, `full_name`, `email`, `phone` |
| `prepare_project_request` | `site`, `category`, `project_detail` | `budget`, `company_name`, `full_name`, `email`, `phone` |
| `prepare_agency_signup` | `site`, `company_name` | `website`, `short_description`, `description`, `country`, `full_name`, `email`, `phone` |

The live schema is always available from the server with `tools/list`.

## Example prompts

- "Find SEO agencies in London and give me their profile links."
- "Compare these three agencies side by side."
- "Which Turkish agencies won a Cannes Lions award in 2025?"
- "I need a social media agency in Dubai for a restaurant chain. Get me matching agencies and a quote link."
- "I run an agency and want to be listed on Edvido. Prepare the registration with me."

## Example request

```bash
curl -s -X POST https://mcp.edvido.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_agencies","arguments":{"site":"edvido-global","category":"seo","city":"london","pageSize":1}}}'
```

Response (the text content of the tool result, shortened):

```json
{
  "agencies": [
    {
      "name": "Earleads",
      "slug": "earleads",
      "url": "https://www.edvido.com/agency/earleads",
      "city": "London",
      "country": "United Kingdom",
      "services": ["SEO", "Digital Marketing", "Content"],
      "employeeRange": "10-24",
      "verified": true
    }
  ],
  "total": 17,
  "page": 1,
  "totalPages": 17,
  "category": "seo-agencies",
  "city": "london"
}
```

List the tools:

```bash
curl -s -X POST https://mcp.edvido.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Drafts and personal data

- The five search and read tools only read public directory data.
- `get_agency_quotes`, `prepare_project_request` and `prepare_agency_signup` create no account and send nothing to any agency. They save a draft and return a private link that is valid for 7 days. The user opens the link, checks the details and verifies their phone number; only then is the request submitted.
- The assistant never needs a password or an SMS code. Do not type them into a chat.

## Account connection

Agencies and brands that have an Edvido account can connect it to their assistant. They create a connection key in their panel and add `https://mcp.edvido.com/account/<key>` as the server address. The key is valid for 90 days, works only for that account and can be revoked in the panel. Treat the address like a password.

- Agencies: profile setup (description, services, portfolio, team, addresses), matched projects and the project pool, messages, proposal drafts and sending.
- Brands: create, pause and resume projects, see matched agencies, messages and received proposals.
- Closed to this connection: wallet payments, accepting or rejecting a proposal, password and login changes, account deletion. The tools return a panel link instead and the user confirms there. The API enforces this list for every request.

## How it works

```
MCP client  ──Streamable HTTP──▶  this server  ──HTTPS──▶  Edvido API
```

- Stateless: every `POST` creates a new server and transport, so no session is kept and several replicas can run behind a load balancer.
- The brand (Edvido or DAX) is chosen by the host name of the request.
- Error bodies of the API are passed to the model as tool errors, so it can correct a wrong category slug and retry.
- Signup and project request tools create a draft through the API and return a single-use link; nothing is submitted by the server itself.

| Path | Purpose |
|---|---|
| `POST /mcp` | Public tools, no authentication |
| `POST /account/<key>` or `POST /account` with `Authorization: Bearer <key>` | Account tools |
| `GET /account/<key>` | Setup instructions for an assistant that reads the link (Markdown, not indexed) |
| `GET /health` | Health check |

## Development

Requires Node.js 20 or newer.

```bash
npm ci
npm run build
cp .env.example .env    # pass the values as environment variables
npm start               # POST http://localhost:3000/mcp
npm test                # unit tests for the free-text category and location matching
```

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `EDVIDO_API_ROOT` | `https://api.edvido.com/public/v1` | Public search API root |
| `EDVIDO_API_BASE` | `https://api.edvido.com` | API root for drafts and account tools |
| `ONBOARD_SERVER_KEY` | empty | Shared secret with the API. Without it only the search tools work. |
| `MCP_PUBLIC_BASE` | `https://mcp.edvido.com` | Base URL used in returned links |
| `EDVIDO_API_TIMEOUT_MS` | `15000` | Upstream timeout |

A `Dockerfile` is included (`docker build -t edvido-mcp . && docker run -p 3000:3000 edvido-mcp`).

## Related

- [Dijital Ajanslar (DAX) MCP Server](https://github.com/Edvido/dijitalajanslar-mcp): the same tools, fixed to the Turkish directory dijitalajanslar.com, plus `submit_news_release` for sending a news item to the DAX editorial desk.

## Contact

Questions and feedback: open an issue in this repository or use the contact page on [edvido.com](https://www.edvido.com).

© Edvido. The server and its data are operated by Edvido.
