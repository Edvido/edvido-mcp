# Edvido MCP Server

Remote [Model Context Protocol](https://modelcontextprotocol.io) server for [Edvido](https://www.edvido.com), a marketplace of verified digital agencies in Turkey, the UAE and worldwide. It lets an AI assistant search agencies, read profiles, compare agencies side by side, look up advertising award winners and prepare a quote request.

| | |
|---|---|
| Endpoint | `https://mcp.edvido.com/mcp` |
| Transport | Streamable HTTP (stateless, `POST`) |
| Authentication | None |
| Price | Free |
| Guide | https://www.edvido.com/mcp |

The server is hosted by Edvido. There is nothing to install or run locally: add the endpoint to your MCP client. This repository holds the public documentation of the server; it contains no source code.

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

## Related

- [Dijital Ajanslar (DAX) MCP Server](https://github.com/Edvido/dijitalajanslar-mcp): the same tools, fixed to the Turkish directory dijitalajanslar.com.

## Contact

Questions and feedback: open an issue in this repository or use the contact page on [edvido.com](https://www.edvido.com).

© Edvido. The server and its data are operated by Edvido.
