# AI usage tracker

Public dashboard: **https://nitish-99.github.io/ai-usage-tracker/**. It works on any device and needs no sign-in.

The collector on the Mac reads local usage every 5 minutes and force-pushes one small commit to the `data` branch. The dashboard reads `data/index.json` and `data/machines/*.json` straight from GitHub. Hosting is free and uses no GitHub Actions minutes or AI allowance.

## What it covers

| Source | Tools | Needs |
|---|---|---|
| ccusage `--by-agent` | Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Muse Code and any other agent ccusage supports | nothing; it runs through `npx` |
| CodexBar dashboard | Plan-limit percentages for Claude, Codex, Gemini app, **Grok**, Muse, Qwen, Bedrock | CodexBar installed, with the providers switched on in its settings |
| `collector/sources.json` | Anything in the future: any script that prints usage rows | one JSON entry, no code change |

Web and phone chat apps (Grok, Gemini, ChatGPT) do not publish token counts. For those apps, the tracker shows plan-limit percentages from CodexBar rather than token counts.

## Install / reinstall

```sh
bash ~/Projects/ai-usage-tracker/install.sh
```

The script retires the old private ChatGPT-site collector (`tech.ai-usage-monitor`, its plist renamed `.retired`).

## Adding a future tool

Add an entry to `collector/sources.json` with `enabled: true`, a `command`, and a `format` of `rows` or `ccusage`.

## Multiple machines

Set `TRACKER_LABEL` per machine. The data branch is currently written by one machine. Before adding a second machine, change the push step to rebase.

## Privacy

Only daily token totals, costs and plan-limit percentages are published. Account identities and MCP server lists are never uploaded.
