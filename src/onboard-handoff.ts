// Setup instructions for the "AI quick setup" flow. The short prompt copied from the panel only says
// "read GET https://mcp.edvido.com/account/<key> and do the task in it"; for an MCP
// client (POST) this address is the connector; for a browser or web fetch (GET) it is this document. The document explains
// how to connect for the user's client: coding agents add the connector themselves, in chat apps the assistant shows
// the user the one-click "Add to Claude" link.
import type { OnboardSession } from "./onboard.js";

/** Connector name shown in the assistant: DAX for a DAX account. */
const connectorName = (project: string) => (project === "DijitalAjanslar" ? "DAX" : "Edvido");

export function claudeAddUrl(mcpUrl: string, project: string) {
  return (
    "https://claude.ai/customize/connectors?modal=add-custom-connector" +
    `&connectorName=${encodeURIComponent(connectorName(project))}&connectorUrl=${encodeURIComponent(mcpUrl)}`
  );
}

const siteName = (project: string) =>
  project === "EdvidoGlobal" ? "Edvido Global" : project === "DijitalAjanslar" ? "DijitalAjanslar.com" : "Edvido";

export function buildHandoff(session: OnboardSession, mcpUrl: string): string {
  const isGlobal = session.project === "EdvidoGlobal";
  const lang = isGlobal ? "English" : "Turkish";
  const company = session.companyName ? ` (${session.companyName})` : "";
  const name = connectorName(session.project);
  const key = name.toLowerCase();
  const addUrl = claudeAddUrl(mcpUrl, session.project);

  return `# Set up the user's agency profile on ${siteName(session.project)}${company}

You are helping the owner of this agency account. Talk to the user in ${lang}.
This link is private to their account. Do not show the full URL in public places.

## Step 1 — make sure the ${name} tools are available

If tools such as \`get_setup_checklist\` and \`prefill_from_website\` are already available in this chat, skip to Step 2.

Otherwise connect the MCP server below (remote, Streamable HTTP, no sign-in needed — the key is in the URL):

\`\`\`text
${mcpUrl}
\`\`\`

Use the option that fits the client you are running in:

- **Claude Code** — run this yourself, then ask the user to start a new session (or run \`/mcp\`) and continue:
  \`claude mcp add --scope user --transport http ${key} '${mcpUrl}'\`
- **Codex CLI** — add to \`~/.codex/config.toml\` yourself:
  \`[mcp_servers.${key}]\` with \`url = "${mcpUrl}"\`, then ask the user to restart Codex.
- **Cursor / other coding agents** — add a remote MCP server named \`${key}\` with this URL to the client's MCP config
  (for Cursor: \`~/.cursor/mcp.json\` → \`{"mcpServers":{"${key}":{"url":"${mcpUrl}"}}}\`).
- **Claude (web, desktop, mobile)** — you cannot add connectors yourself. Show the user this one-click link and these steps:
  [Add ${name} to Claude](${addUrl})
  1. The link opens the connector form already filled in. Choose **Add**.
  2. Turn **${name}** on in this chat's tools menu (or start a new chat).
  3. Come back and say "done".
- **ChatGPT** — you cannot add connectors yourself. Tell the user:
  Settings → Apps & Connectors → Advanced → turn on Developer mode → Create → name "${name}",
  paste the URL above, no authentication → Create. Then start a new chat, select it under the + menu, and paste the same prompt again.

Keep it short: one step at a time, and wait for the user to say it is done.

## Step 2 — set up the profile

- Call \`get_setup_checklist\` first and follow it.
- Call \`prefill_from_website\` with the agency website and use the result as a draft (it writes nothing).
- Fill everything missing: display name, website, founded year, logo, short description, about text,
  team size, office address, services (with skills), portfolio, social links.
${
  isGlobal
    ? `- Pick listing categories and cities with \`get_listing_options\` and \`set_listing\`. Free listing is only allowed in
  the country written on the agency website; cities in other countries stay pending until the user uploads a proof of
  address in the panel (Listing page) or e-mails it to the \`documentEmail\` returned by \`get_listing_options\`.
`
    : ""
}- If the user wants: banner, presentation, team members, awards, other offices, billing details, notification
  settings and lead webhooks, opportunity preferences, review requests and replies.
- A clickable website link (backlink) on the profile is a paid add-on: the user buys it in the panel
  (Settings → About → Profile link). It cannot be bought here.
- Before each change, show the user exactly what you will write and wait for their OK. Ask before anything that
  e-mails someone. Never invent facts (addresses, years, clients, reviews, numbers).
- At the end, call \`get_setup_checklist\` again and show what is still missing.

${
  session.kind === "agency"
    ? `## After the setup

Tell the user this same connection stays valid for 90 days and also covers daily work: matched projects, the opportunity
pool, client messages and proposals. They do not need another key.

`
    : ""
}Not possible with this connection (send the user to the panel): password, account deletion, login e-mail / phone,
inviting or removing panel users, subscriptions, and paying from the wallet.
`;
}

export const HANDOFF_INVALID = `# This link is no longer valid

The key is invalid, expired or revoked. Ask the user to open their Edvido panel and create a new
connection, then use the new link. Do not retry this link.
`;

/** Brand key: no profile to set up, only the connection steps. */
export function buildClientHandoff(session: OnboardSession, mcpUrl: string): string {
  return `# Connect the user's ${siteName(session.project)} account

Talk to the user in ${session.project === "EdvidoGlobal" ? "English" : "Turkish"}. This link is private to their account.
Add this remote MCP server (Streamable HTTP, no sign-in, the key is in the URL):

${mcpUrl}

- Claude (web, desktop, mobile): [Add ${connectorName(session.project)} to Claude](${claudeAddUrl(mcpUrl, session.project)}), choose Add, then turn it on in the chat.
- ChatGPT: Settings → Apps & Connectors → Advanced → Developer mode → Create, paste the URL, no authentication.
- Coding agents: add it to the MCP config yourself.

Then the user can create projects, message agencies and review proposals. Accepting a proposal is done in the panel.
`;
}
