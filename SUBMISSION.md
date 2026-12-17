# Codegeist 2026 submission pack: RunWell

Deadline: 22 December 2026, 12:00 PM Pacific = 9:00 PM Lagos.
Category: Apps for Specialized Industries (manufacturing and energy).
Bonus prizes to tick: Best Agents (rovo:agent with rovo actions) and Best app with Atlassian MCP (rovo:mcp).

## Checklist (steps that are yours)

1. Register on Devpost for Codegeist 2026 and accept the rules.
2. Open a free Atlassian developer site and an API token; run the deploy steps in README.md.
3. Load the sample plant, then record the demo video (script below) and upload it to YouTube as Public.
4. In the developer console, turn on sharing and copy the installation link.
5. Paste the text below into the Devpost form, add the installation link, the video link and screenshots, pick the category and the two bonus prizes, and submit.

## Devpost text

**Tagline:** Keep your machines running, from Jira. Preventive work that raises itself, breakdowns with real failure codes, and an AI reliability engineer that knows your plant's history.

### Inspiration

In Nigeria, most factories run on their own generators, compressors and pumps, and a single failure can stop a whole line. Yet maintenance in small and mid-sized plants is still tracked on paper, in Excel and in WhatsApp groups. The same fault comes back, the fix that worked last time is in someone's head, and the generator that keeps failing to start is only noticed when the grid goes down. Big maintenance systems such as SAP PM and IBM Maximo cost far too much for these teams.

Many of these companies already use Jira for IT and projects. I study mechatronics engineering, and I wanted to see if Jira could become the maintenance system they are missing, using the same failure language that reliability engineers use in oil and gas (ISO 14224).

### What it does

- **Assets and preventive plans.** Register machines with criticality A, B or C and attach plans such as "every 30 days: clean the compressor cooler", with a checklist. Every day RunWell raises a Jira work order for each plan that is falling due, once. Moving it to Done records the job and schedules the next one.
- **Breakdowns with real failure data.** Report a failure from RunWell or from Rovo Chat, and it becomes a Jira work order. When the job is done, the panel on the work item captures the ISO 14224 failure mode, the mechanism, the cause, downtime, repair time, the fix and the parts, and posts a summary comment.
- **What fixed this before.** On every work order RunWell finds past failures with the same symptom (a TF-IDF text match boosted by failure mode, equipment class and asset) and shows the fixes that worked, with their work item keys. It also shows them while you are typing a new failure report.
- **Reliability figures.** MTBF, MTTR and availability per asset and for critical assets, the bad actors that cost the most downtime weighted by criticality, a failure-mode Pareto, a 12-month trend and preventive work done on time.
- **Plain advice.** Rules turn the numbers into actions: a failure mode that keeps repeating (do a root cause analysis), failures coming faster than the preventive interval, a critical asset with no plan, availability below target.
- **RunWell Reliability Engineer (Rovo agent).** Ask "which assets cost us the most downtime?", "the compressor keeps overheating, what fixed it before?", or "draft a root cause analysis for G-401 fail to start". The agent answers only from the plant's records through six actions, and it can raise a work order when asked.
- **MCP server.** The same six tools are exposed with rovo:mcp, so an approved AI client can work with the plant's maintenance data.
- **Start in minutes.** Import an existing maintenance log from CSV (bad rows are listed, never dropped silently), or load a sample beverage plant with 14 assets and a year of history.

### How we built it

- Atlassian Forge with a Custom UI (React and Vite) for the RunWell page and the Jira work item panel, styled with Atlassian design tokens so it follows the Jira theme, including dark mode.
- Forge hosted storage (KVS) for assets, plans, failures and preventive jobs. The app calls only the Jira REST API and sends no data outside Atlassian.
- A scheduled trigger raises preventive work orders, and a product trigger on work item updates records completed jobs.
- rovo:agent with six action modules, and rovo:mcp exposing the same actions.
- The reliability engine, failure matcher, scheduler and CSV importer are pure JavaScript with no Forge imports, covered by 22 automated tests that also run the full flow against a fake Jira.
- I built it with an AI coding assistant, directing the design and reviewing the work.

### Challenges

- Getting the reliability maths right with messy real-world data: open work orders with no downtime yet, minor problems that are not functional failures, and plans that have never been done.
- Making "what fixed this before" useful without sending data to an outside AI service, which led to a small matcher that runs inside the app.
- Keeping the agent honest: every action returns facts only, and the prompt tells it to mark guesses as guesses and to put safety first.

### Accomplishments

- A complete maintenance loop inside Jira: plan, raise, do, record, learn.
- Standard ISO 14224 failure codes, so the data is comparable with industry practice.
- One set of tools that serves the screens, Rovo and MCP.

### What we learned

Most maintenance teams do not need more dashboards. They need the fix that worked last time, at the moment the machine stops.

### What's next

Meter-based plans (run hours from the generator controller), spare parts stock, and a pilot with a plant in Northern Nigeria.

### Built with

atlassian-forge, jira, rovo, mcp, react, vite, javascript, node.js

## Demo video script (about 3 minutes, under 5)

Record in Jira with the sample plant loaded. Speak slowly; show, do not tell.

1. **0:00 to 0:20, the problem.** Over the Overview page: "When the grid goes down in a Nigerian factory, the generator has to start. At our sample plant it failed to start six times this year. Maintenance lived on paper and in WhatsApp, so nobody saw the pattern. RunWell makes Jira the maintenance system."
2. **0:20 to 0:50, the overview.** Point at critical availability, MTBF, MTTR and preventive work on time. Click the generator G-401 in Bad actors: the drawer shows seven failures, mostly fail to start, and the fixes. Point at "Where to focus".
3. **0:50 to 1:30, a breakdown.** Press Report a failure. Choose C-301 air compressor, Overheating, type "Compressor tripped on high temperature, cooler looks dusty". The box "This has happened before" appears with past fixes. Raise it, open the Jira work item, show the RunWell panel: likely mechanism Blockage, three past fixes with keys. Fill the close-out and save; show the comment Jira received.
4. **1:30 to 2:00, preventive work.** Open the Preventive plans tab: overdue plans already have work orders. Open one, tick the checklist, Mark as done; show that the next due date moved. Mention that moving a work item to Done does the same, and that a daily job raises new ones.
5. **2:00 to 2:40, the agent.** Open Rovo Chat, choose RunWell Reliability Engineer. Ask "Which assets cost us the most downtime this year?" then "Draft a root cause analysis for G-401 fail to start". Show that it cites work items and dates.
6. **2:40 to 3:00, close.** "Every bit of data stays in Atlassian. The same tools are an MCP server. RunWell: keep your machines running, from Jira."

## Screenshots to add on Devpost

1. Overview with KPIs, bad actors and Pareto.
2. Asset drawer for G-401 with its history.
3. Work item panel with "What fixed this before" and the close-out form.
4. Rovo Chat answering the downtime question.
