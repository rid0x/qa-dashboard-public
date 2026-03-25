# QA Dashboard

Internal QA dashboard for managing testing sessions, bug reporting, and project monitoring. Vanilla JS SPA integrating **Teamwork**, **Qase.io**, and **Anthropic Claude AI**.

Built with Claude Code (AI-assisted development).

---

## Features

### Testing & Bug Management
- **Testing Sessions** — select a task, run test cases, report bugs with AI-generated reports
- **Bug Report Generator** — AI creates structured bug reports from description + screenshot
- **All Bugs View** — global defect list from Qase, filterable by project/status/severity, with bulk close
- **Test Case Generator** — AI generates test cases (happy path, edge cases, negative) from task description
- **Test Runs** — checklist-based test execution with results sent to Qase
- **Qase ↔ Teamwork Sync** — two-way bug status synchronization

### Project Management
- **Projects Overview** — flip cards with project info, Qase connection status, bug counts
- **Kanban Board** — tasks grouped by workflow stage with collapsible columns
- **My Tasks** — personal task list from Teamwork with one-click session entry
- **Project Monitoring** — real-time violation detection (SLA breaches, stuck tasks)

### AI Tools (Claude API)
- **Bug Report Generator** — structured reports with screenshots and environment tags
- **Test Case Generator** — generates categorized test cases from task descriptions
- **Weekly Report** — AI summary of testing activity (bugs, test runs, insights)
- **Text Proofreader** — polishes QA documentation text
- **Work Hour Estimator** — PERT-based estimation calculator
- **LinkedIn Post Generator** — content creation for QA/accessibility topics

### Productivity
- **Time Tracking** — log hours to Teamwork, view daily/weekly/monthly summaries
- **Timer** — stopwatch for active tasks with direct TW logging
- **Session Notes** — per-task notepad with auto-save
- **Notifications** — Teamwork alerts (comments, mentions, task updates)
- **Google Calendar** — sidebar widget with today's events
- **Security Patch Tracker** — spreadsheet-style tracker for Magento security patches

---

## Tech Stack

- **Frontend:** Vanilla JS ES Modules — zero dependencies, zero bundler
- **Hosting:** Netlify (free tier)
- **CORS Proxy:** Netlify Functions (Node.js serverless)
- **AI:** Claude Sonnet 4.6 (Anthropic API) — called directly from browser
- **Storage:** localStorage + GitHub API for shared team data

---

## Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (for Netlify CLI)
- API tokens for: Teamwork, Qase.io, Anthropic, GitHub

### Local Development

```bash
npx netlify dev
```

This starts a local server with the Netlify Functions proxy (required for API calls).

### Configuration

Open the dashboard → **Settings** and fill in:

| Field | Description |
|-------|-------------|
| Teamwork API Token | From your Teamwork instance settings |
| Teamwork Domain | `https://your-domain.teamwork.com` |
| Qase API Token | From `app.qase.io/user/api` |
| Anthropic API Key | From `console.anthropic.com` |
| GitHub Token | `ghp_...` with `repo` permission |
| GitHub Repo | `user/repo` for shared team data |

All settings are stored in browser `localStorage`.

### Deploy

```bash
git push origin main
```

Netlify auto-deploys on every push to `main`.

---

## Architecture

```
qa-dashboard/
├── index.html              ← HTML shell (all view containers)
├── css/style.css           ← All styles
├── js/
│   ├── config.js           ← Global cfg & state objects
│   ├── main.js             ← Entry point, window.* globals, boot sequence
│   ├── navigation.js       ← View switching & breadcrumbs
│   ├── storage.js          ← localStorage helpers
│   ├── modal.js            ← Bug report modal
│   ├── report.js           ← AI report generation & submission
│   ├── pills.js            ← Environment/platform tag system
│   ├── api/
│   │   ├── teamwork.js     ← Teamwork API wrapper (via proxy)
│   │   ├── qase.js         ← Qase.io API wrapper (via proxy)
│   │   └── github.js       ← GitHub API for shared data sync
│   └── views/              ← One file per view (16 views)
├── netlify/functions/
│   └── proxy.js            ← Serverless CORS proxy
├── mappings.json           ← TW↔Qase project mappings (GitHub-synced)
├── envlinks.json           ← Environment URLs per project (GitHub-synced)
└── sp-defaults.json        ← Security patch defaults
```

### Key Patterns

- **No build step** — ES Modules loaded directly by the browser
- **All HTML handlers are `onclick="fn()"`** — functions exposed via `window.*` in `main.js`
- **Global mutable state** — `cfg` (config) and `state` (runtime) from `config.js`
- **CORS proxy** — all Teamwork/Qase API calls go through `/.netlify/functions/proxy`
- **AI calls** — made directly from browser to Anthropic API (no proxy needed)
- **Shared data** — `mappings.json` and `envlinks.json` synced via GitHub API

---

## Author

Łukasz Tumiel — QA Engineer
