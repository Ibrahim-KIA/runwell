# RunWell: maintenance and reliability for Jira

RunWell turns Jira into a maintenance system for plants and factories. Preventive
work orders raise themselves, every breakdown is recorded with ISO 14224 failure
codes, and the team sees which machines cost the most downtime and what fixed
them before. A Rovo agent, the RunWell Reliability Engineer, answers questions
from the plant's own history, and the same tools are exposed as an MCP server.

Built on Atlassian Forge for Codegeist 2026 (category: Apps for Specialized Industries).

## What is in the app

| Part | Forge module | What it does |
| --- | --- | --- |
| RunWell page | `jira:globalPage` (Custom UI) | Overview (availability, MTBF, MTTR, preventive work on time, bad actors, failure-mode Pareto, monthly trend, what is due), assets, preventive plans, failure log with CSV import, settings |
| Work item panel | `jira:issuePanel` | On a work order: the asset's reliability, "what fixed this before", and a close-out form (mode, mechanism, cause, downtime, repair time, fix, parts). On a preventive job: the checklist and "Mark as done". On any other work item: link it to an asset |
| Daily preventive work | `scheduledTrigger` | Raises a Jira work order for each plan that falls due, with its checklist, once |
| Done in Jira | `trigger` on `avi:jira:updated:issue` | Moving a preventive work order to Done records it and schedules the next one |
| RunWell Reliability Engineer | `rovo:agent` + 6 `action`s | Plant health, asset reliability, similar past failures, due maintenance, raise a work order, root cause evidence |
| RunWell Maintenance MCP server | `rovo:mcp` | The same 6 tools for any MCP client the site admin allows |

All data lives in Forge hosted storage (KVS). The app calls only the Jira REST API
and sends nothing outside Atlassian.

## Code layout

```
manifest.yml               Forge modules, functions, scopes
src/domain/                Pure logic, no Forge imports (fully unit tested)
  iso14224.js              Failure modes, mechanisms, causes, equipment classes
  analytics.js             MTBF, MTTR, availability, bad actors, Pareto, PM compliance, insights
  similarity.js            TF-IDF matcher for "what fixed this before"
  pm.js                    Preventive plan scheduling
  csv.js                   Maintenance log import
  sample.js                Invented sample plant (Zaria Springs Beverages)
src/store.js               Storage over Forge KVS (or memory in tests)
src/jira.js                Jira REST client (work orders, comments)
src/service.js             Business logic used by the screens, agent and triggers
src/resolvers.js           Methods the screens call
src/actions.js             Rovo actions and MCP tools
src/index.js               Forge entry points
static/app/                Custom UI (React + Vite), uses Atlassian design tokens, dark mode
dev/                       Fake Jira, local preview server, in-browser preview
test/                      Node test runner tests (22 tests)
```

## Run the tests

```
npm install
npm test
```

## Deploy to your Atlassian site

You need Node.js 22, a free Atlassian Cloud developer site (Jira, with Rovo turned on)
and an Atlassian API token from https://id.atlassian.com/manage/api-tokens.

```
npm install -g @forge/cli
forge login                      # your Atlassian email and API token
cd runwell
npm install
cd static/app && npm install && npm run build && cd ../..
forge register                   # gives the app your own app id
forge deploy --environment production
forge install --product jira --site YOUR-SITE.atlassian.net --environment production
```

Then in Jira: Apps, RunWell, Settings. Choose the project for work orders and press
"Load sample plant". For Codegeist judges, share an installation link from the
developer console (Distribution, enable sharing) as described at
https://developer.atlassian.com/platform/forge/distribute-your-apps/.

The Rovo agent appears in Rovo Chat as "RunWell Reliability Engineer". The MCP server is
off for outside AI clients until a site or org admin turns it on.

## Preview without Jira

```
cd static/app && npx vite build --mode standalone --outDir ../../dev/standalone-build
```

Open `dev/standalone-build/index.html` from a local web server. It runs the real backend
code in the browser with in-memory storage, a fake Jira and the sample plant.
Add `#panel` or `#panel-pm` to the address to see the work item panel.
