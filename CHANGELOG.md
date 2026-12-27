# Changelog

## 2026-12-28 — Professional match study and legacy radar repair

- All supported series now use the same community radar art. Restoring an older game preserves scores, timing, legal orders and the original simulation. Nuke shows both decks.
- The scouting board compares 35 professional map recordings. New series use `causal-plans-v8` and `wp-v8-1` with staged entries, directional holds, paired trades and contact-based rotations.
- Review grenade release and impact separately. Replay shows movement, exposure to flashes through open angles and smoke or fire timers.
- [Evidence, limitations and reproduction](docs/PRO_REPORT.md)

## 2026-12-27 — Seven-map scouting, combat and review

- Preview both sides on seven maps, set an intermediate waypoint, and follow confirmed arrivals. Nuke keeps upper and lower routes separate. Minimaps by [setpos.gg](https://setpos.gg) under [CC BY 4.0](src/assets/radars/LICENSE.txt).
- New series use `causal-plans-v7` and `wp-v7-1`. Openings, trades, crossfires, utility, smoke gaps, armor and retake timings use the same event stream as the observer. Prior series keep their original engines.
- Inspect each kill, grenade and damage event in the revealed timeline. See the [simulation audit and limits](docs/ATLAS_REPORT.md).

## 2026-12-27 — Tactical map and movement replay

- Plan opening positions on all seven region diagrams. Preview shortest routes and standard sight lines, then apply the draft to the existing manual controls.
- Watch player positions and combat alongside the commentary. Open a kill at its exact event, trace one player, or step through already revealed objective changes. After settlement, compare assignments with recorded arrivals.
- Small screens show the map and current caption before the mirrored rosters. The simulation, save format and storage keys are unchanged.

## 2026-11-09 — simulation initiative and match sessions

- New matches use `causal-plans-v6`: canonical fighter storage order and seeded initiative for movement/pickups and utility remove persistent first-in-array advantages. Existing engines keep their exact events, random streams and commentary.
- Manual commands and the commentary/replay position survive navigation to other pages in the current app session. Returning pauses playback and leaves autoplay off. New matches and save replacements clear the session; side/map changes still clear incompatible positions and phase overrides.
- Changing reading speed preserves the current position and pause state. Direct display still reveals the whole round explicitly.
- Added array-permutation/legacy fingerprint regressions, match-session browser checks and a seven-map paired-seed diagnostic. See [validation](docs/VALIDATION_2026_11_09.md).

## Unreleased — broadcast polish

- Desktop broadcast stage (windows at least 1240×760): the match fits one screen with no page scroll. The newest commentary line is pinned in large type under a scrolling history; statistics, the economy ledger and the map guide move into panel tabs.
- Simplified command: five modes — hand-off to the coach AI, patient, balanced (default), pressure, or manual with the previous full controls in a collapsible drawer. An optional autoplay starts the next round once the narration ends and stops for side choice, replay, pauses, timeouts and the series end.
- Analysis desk tab: map momentum, side-by-side team comparison, map leaders, form and rivalries, built only from rounds already shown.
- Live HUD strip with alive counts and bomb state; half-time and map-end recap strip.
- Smoother playback: each revealed line now plays its events one at a time (damage, kills, bomb) instead of landing in one frame; seeks, expand-all and round changes still snap. Adds floating damage numbers, kill slashes, HP count-downs, score drop-in with a ring burst, alive-pip knockouts, spotlight cards for first blood, clutches, multi-kills and bomb beats, a round-win edge flash and a breathing edge while the bomb is down. All of it follows the motion preference.
- Spoken commentary layer for new engine v5 rounds: generated fact sentences read like a caster (people counts spoken, timing as 第二时间, plant and result lines rewritten) with an intensity budget for interjections. Quotes, brief text, anchors and sources stay unchanged.

- Broadcast match view: a score HUD with series pips, a clickable round timeline and a round banner; an arena layout with both rosters beside the live feed; win-probability and kill-feed cards; HP damage trails, cash deltas and highlight badges.
- A layered design system (tokens, base, layout, match, pages) replaces the two legacy stylesheets. Adds a self-hosted Barlow Condensed display face, sliding selection indicators, number tweens and route entrance motion. The reduced-motion settings still turn all of it off.
- A two-voice commentary booth for new matches. An analyst cites equipment gaps, live win odds, post-plant and clutch chances, rivalries, form and round MVPs from the event ledger (87 new original lines).
- Numbers: CTM Rating 2.0 (a public approximation, not an HLTV rating), a win-probability model fitted on simulated rounds (`npm run sim:winprob`), round highlights, round MVP and a next-round economy outlook.
- Engine `causal-plans-v5`: post-plant holders keep less cover, so even-number retakes become winnable. Older engine versions replay byte-identically.

## Publication candidate

- Region-level, seeded CS2-inspired match simulation with round commands, economy, utility and phase plans.
- Chinese event-linked commentary, replay controls and a mirrored ten-player observer board.
- Fifty snapshot teams, 250 starting seats, twelve modeled player abilities and evidence-aware profiles.
- Sandbox, tournaments, career seasons, local saves and JSON backup/restore.
- Source-backed weapon and equipment SVGs, responsive layouts, reduced motion and scroll preferences.
- Publication preparation: relative production assets, scoped offline caches, React renderer chunk separation and a tested subdirectory deployment host.
- English repository guidance and a verification-gated GitHub Pages workflow.

The approved product name is CS2 Roundcraft; the repository and package name are `cs2-roundcraft`. Deployment evidence is recorded separately.
