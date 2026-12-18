# LeetGate — Daily Coding Roadmap & Focus Blocker

A Manifest V3 Chrome extension that keeps you consistent with daily coding practice by locking distracting browsing until you complete your daily problem.

## Features

- **24 IDLE Warm-Up Programs (`W1`–`W24`)**: Loops, math, arrays, strings, maps, recursion, binary search, and stack fundamentals to rebuild coding fluency in your local editor (no external links required).
- **NeetCode 150 Roadmap (`150` problems)**: Ordered from **Basics → Patterns → Advanced** (`Easy → Medium → Hard` within each topic), with Blind 75 tags, search, filters, topic skipping, and custom problem queue support.
- **Verified LeetCode Submission Detection**:
  - Syncs previously solved problems via LeetCode GraphQL so solved problems are automatically skipped.
  - Detects live `Accepted` verdicts via GraphQL/submission response interception and Submit-gated DOM checks.
- **Daily Gatekeeper & Focus Modes**:
  - Resets daily at a configurable hour (default `5:00 AM`).
  - **Strict Mode** (blocks all sites except LeetCode + Allowlist) or **Blocklist Mode** (blocks distracting sites only).
  - Frictioned 15-minute daily emergency pass.
  - Optional anti-spoiler guard (blocks `/solutions` and `/editorial` while locked).
- **Interactive KineticGrid Console**: Translucent obsidian dashboard with cursor-warping grid, click ripples, and Blue/Monochrome theme toggle.

## Local Installation (Chrome)

1. Open `chrome://extensions/` in Google Chrome.
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select this repository folder.
4. Open the extension popup → **Open Console ↗** → click **Sync Solved History** if you already have solved problems on LeetCode.
