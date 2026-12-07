#!/bin/bash
# Installs the public AI usage collector (every 5 minutes) and retires the old private ChatGPT-site collector.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node || echo /usr/local/bin/node)"
PLIST="$HOME/Library/LaunchAgents/tech.nitish.ai-usage-tracker.plist"
OLD="$HOME/Library/LaunchAgents/tech.ai-usage-monitor.plist"
mkdir -p "$HOME/Library/Logs"
cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>tech.nitish.ai-usage-tracker</string>
<key>ProgramArguments</key><array><string>$NODE</string><string>$HERE/collector/collect.mjs</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin</string></dict>
<key>StartInterval</key><integer>300</integer><key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>$HOME/Library/Logs/ai-usage-tracker.log</string>
<key>StandardErrorPath</key><string>$HOME/Library/Logs/ai-usage-tracker.log</string>
</dict></plist>
EOF
D="gui/$(id -u)"
if [ -f "$OLD" ]; then launchctl bootout "$D" "$OLD" 2>/dev/null || true; mv "$OLD" "$OLD.retired"; echo "Old private collector retired."; fi
launchctl bootout "$D" "$PLIST" 2>/dev/null || true
launchctl bootstrap "$D" "$PLIST"
echo "Collector installed: runs now and every 5 minutes. Log: ~/Library/Logs/ai-usage-tracker.log"
echo "Dashboard: https://nitish-99.github.io/ai-usage-tracker/"
