---
version: 1
slug: "web-src-estate-vue"
primary_target: "web/src/Estate.vue"
related_targets: ["web/src/EstateBoard.vue","web/src/EstateToken.vue","web/src/estate.css","web/src/estate-types.ts"]
---

# 地产大亨 · Operate

## Proportional game zoom · 2026-12-28

- Follow-up: move live turn actions into the board's central free area. User subsequently required no vertical centre scrolling: switch between turn actions and property details, with a native dialog for expanded/long content; overflow presents an explicit expand action instead of clipped interactive controls.
- Independent-board button opens the same match at `?estateBoard=1#estate=N`, rendering only the square board and central controls. Browser popup shares authenticated origin; Electron explicitly allows this same-origin board route with isolated web preferences and blocks nested windows. Main window remains intact.
- Independent-board central typography defaults to120%, with100/120/140/160% controls persisted locally. Inverse board-scale compensation keeps text the same screen-pixel size as the window shrinks; top-layer dialogs reset that compensation. Perimeter geometry stays fixed. Headless checks verify actual text growth, unchanged board size, resize invariance, persistence and real same-match actions;660px large-type capture reviewed.
- Smaller independent windows now use a separate50% board floor (main layout remains80%) and Electron minimum440×480. Below75% board scale, hide secondary tile IDs and use one-row pawn docks; names/prices/owners retain screen-pixel font floors. Headless440×480 and500×600 captures verify full-square fit, stable chosen central typography and no centre scrolling; oversized content uses the existing expand dialog. Browser-native minimum frame dimensions remain browser-controlled.
- Headless acceptance verifies the square popup, absent surrounding panels, centre without vertical scrolling, expanded trade form and existing six social scenarios. Native Electron popup code receives syntax review; no visible desktop acceptance window is launched.

- User requested proportional resizing. The live play table uses a fixed1320px coordinate space, with container-based layout rules so the board, pawns, typography and side columns scale together instead of reflowing at viewport breakpoints.
- Native-size toolbar offers automatic width/height fit,80–150% manual scale, increments and one-click fit reset. Following user feedback, scaling never falls below80%. Compact windows switch to a board/turn-operation focus view, hiding application navigation, player holdings and chat. Full-interface toggle restores auxiliary panels; overflow scrolls inside the game viewport instead of reducing readability further.
- FLIP pawn offsets convert viewport pixels to board pixels to preserve trajectories under scaling.
- Headless real-server checks cover1440×1000,820×600,390×780, square geometry, shared pawn scale,80% floor, compact focus/restore, bounded scrolling, manual controls and actual tile hit testing. Updated compact captures reviewed for visible board labels and native-sized escape controls. No production deployment.

## Bank extension · local

User selected bank panel plus bounded loans, not deposits or stocks. New estate-v3 rooms inherit social rules and add one100–500 loan/player/game, flat10%, due after three personal turns, partial/full early repayment and liability-adjusted net worth. Old rooms retain rules. Bank is an inline service panel accessible from header; quotes explain liquidation rent effects, confirmation explicitly states total debt, and a filtered bank-only cash/loan ledger distinguishes payouts from liabilities. Opening the bank never pauses deadlines. No AI or production deployment.

Bank finish review first required a local unknown-result recovery control and corrected loan-aware net-worth rule text. Both resolved: sticky bank-local original-request retry with visible/uncertain status, inline normal sending, and formula conditioned onestate-v3. Five real-server headless bank scenarios pass, including viewport/hit-test assertions before retries on desktop and390px mobile. Scoped independent verdict: **ship**, both findings resolved; no production release or deployment. Evidence: `dist/verification/estate-bank/`.

## Phase2 social extension · local

User chose social-only, explicitly no paid AI commentary. Extend the established table with an inline trade offer/accept flow and shared auction controls inside the persistent decision area. New rooms opt in to spectator access at creation; observers see public state/replay but never group chat or actions. Six stable numbered coloured pawns use a two-row dock. Personal records sit in room list; historical replay is a clearly labelled separate read-only section with no mutation tools. Existing estate-v1 rules remain unchanged; new rooms use estate-v2. Scope/tests and exact rules: docs/ESTATE_SOCIAL.md. No global theme redesign, no production deployment.

### Local finish evidence

Independent review: **ship**, scoped to local phase2. Confirmed transaction/receipt-backed trade and auction actions, participant versus observer authorization, deck-free read-only replay and participant-only capped records. All11 social screenshots inspected;14 source/build hashes matched. Six social headless scenarios and14 incumbent estate scenarios pass, as do campaign, pending-request, pawn-motion and reading-position regressions; Go tests/vet/build pass. Six-player twelve-round completion is a rule-level test, not a full six-player browser-game claim. Evidence: `dist/verification/estate-social/` and incumbent estate reports.

Nonblocking follow-up: the auction heading/countdown can scroll above the visible bid form inside the bounded action panel. Bid controls are reachable; keeping the countdown visible is a subsequent UX improvement. No paid AI, release or cloud update performed.

Confirmed: desktop-first, 2–4 real players, 24 tiles and 12 rounds. Full rule and interaction brief: docs/ESTATE_V1.md.

## Direction contract

THESIS: A shared table keeps the property board, everyone's cash and the current decision visible together; players can chat without losing their turn.

OWN-WORLD: Inherit LinChat's ink canvas, adaptive user themes, system typography and restrained full borders. Property groups use letter and theme-derived colour; user-requested pawns share a circular shape with stable numbers1–4 and independent saturated blue/orange/purple/green fills with white numbers (user rejected the muted inherited pawn colours). Land ownership uses explicit 主1 text, not a second indistinguishable pawn.

STORY: Create or join, choose a pawn and ready, roll and buy, manage assets and debts, then inspect the final asset breakdown.

FIRST VIEWPORT: Player order left, square 7×7 perimeter board centrally, persistent decision above bounded chat at right. On compact windows decision precedes board and chat collapses. The centre is selected-property information, never an unrelated marketing panel.

FORM: seed: none (pinned). User approved desktop-first initial design and requested implementation of that design.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

No generated or third-party raster art. Verify isolated authoritative-server scenarios and desktop/mobile screenshots headlessly; never open a visible client.

## Ownership and compact-layout refinement

User approved prominent owner colours, reserved pawn docks and compact operation/board/chat ordering. Tiles now have separate information and fixed-height four-pawn rows, explicit coloured 地主：N号 labels; player-name buttons filter the holdings list. Solid selection and dashed authoritative landing are labelled separately. Compact action remains sticky, chat expands after the board; internal horizontal board scrolling preserves all tile text at small sizes rather than hiding names/rents.
Six real-server edge scenarios pass, including four occupants non-overlap at1440/1280/820/390 and chat expansion preserving board offset. New evidence: `dist/verification/estate/ownership-*.png`. Go tests/build pass; hop regression passes. Local preview only, not deployed.

## Pending-operation banner correction

Normal in-flight requests persist an idempotency receipt before sending, but must not show that receipt as an unresolved-error banner. Hide the alert while a write/retry is in flight; show inline “正在提交…” on the ready control. Unknown-result failures and recovered pending receipts still show explicit retry. Isolated headless test holds a real committed response open and observes no alert insertion or heading movement; a dropped receipt survives reload and reuses its original request ID with no second version increment. Captures/results: `dist/verification/estate-pending/`. Scoped independent review: ship. Deployed to cloud1.2.16 with asset byte-match and existing33-table data preservation; no desktop installer released for this cloud patch.

## Pawn colour correction

User screenshot rejected muted inherited pawn colours. Replaced with independent blue/orange/purple/green fills and white numbers; measured number contrast5.17/5.18/5.70/5.02. Targeted real-server checks assert actual SVG fill values; desktop/mobile captures visibly distinguish blue1 and orange2. Fresh independent review: ship for visible distinction, numeral readability and separate 主N owner labels; green4, active purple and light-theme visuals require the separate four-user run.

## Finish evidence · 2026-11-26

- Local implementation includes authoritative Go rules, persistent deadlines, operation receipts, member-only snapshots, embedded group chat and desktop-first Vue board. No release or production deployment performed.
- Go tests and vet pass. Four actual users complete twelve rounds through the real server; eight end-to-end scenarios cover ready/start, chat, reload, responsive keyboard access, lost-response retry, complete results, custom light appearance and rematch.
- Four additional edge checks verify exact-balance110/220 redemption, real debt payment via demolition/mortgage with all affected group/station rents, and accessible authoritative pawn positions.
- Independent first review: fix (redemption float rounding, accessible occupant locations, debt consequences and metadata order). Server integer quotes and UI disclosures corrected all four. Scoped verdict: **ship**, all four resolved; not an assistive-technology certification or economic-balance claim.
- Current captures and both passing reports: `dist/verification/estate/`; source/server/web checksums recorded in `build-binding.json` and both reports. General UI captures were refreshed after the fixes. Desktop1440/1280, compact820, mobile390, management/debt/redemption/results and light appearance inspected.
- Mechanical findings are limited to deliberately custom light-theme colours in the isolated test fixture. Established DESIGN.md remains the visual authority; no global theme or shipping raster changes.

## Pawn motion refinement · 2026-11-26

- User reported that dice-driven pawn jumps were too fast to perceive. Preserve the established board, palette, numbered pieces and authoritative accessible position labels.
- Normal motion waits for the existing800ms dice reveal, then uses300ms per tile: continuous transform arc, modest14px lift and brief landing compression. Duplicate snapshots do not cancel the journey. A changed authoritative location, room switch or deactivation cancels stale work.
- Reduced motion displays the final authoritative position immediately without a spatial animation. No dependency, decorative board animation or server-rule change.
- `node scripts/estate-motion-check.cjs --capture` validates eight visible steps through a corner under100ms snapshot refreshes, interruption,390px layout and reduced motion. Actual component wall-clock frames and reports: `dist/verification/estate-motion/realtime-normal/` and `realtime-reduced/`. Skill recorder evidence is also retained in `normal/` and `reduced/`, but replay of separately created WAAPI effects cannot establish the timer-driven total journey; use wall-clock frames for trajectory and timing.
- Motion review was performed inline using the skill's degraded reviewer because nested-agent depth prevented an independent reviewer. Scoped component verdict: ship; low-end hardware performance and complete multiplayer motion sequencing were not measured. Web/server builds and real-server estate edge checks pass. Detector only reports pre-existing isolated light-theme fixture colours.

## Chance-event reel · 2026-11-27

- User reported that random events vanished before they could read them. Preserve the Operate board and adaptive ink palette; one vertical name reel is the focal moment, not a workspace entrance.
- Server-persisted `chance_draw` waits800ms plus300ms per dice step for the existing board journey, spins2400ms with deceleration, then reserves6000ms for the event title/effect before applying money, relocation or subsequent decisions. No client-side randomness, extra action, dependency, or sound. Refresh retains the same card and timestamps.
- Reduced motion uses a stationary drawing message, then the same result and reading countdown. The current action panel carries the sequence and remains ahead of the board on compact screens.
- Three isolated real-server headless scenarios cover1440px desktop,390px mobile, reduced motion, unscrolled result visibility, refresh, six-second dwell and single settlement. All12 cards exercise deferred/persisted resolution in Go tests. Evidence: `dist/verification/estate-chance/`.
- Skill motion captures are supplemental: their frozen-animation playback cannot prove timer-driven result replacement; `realtime-normal/` and `realtime-reduced/` show actual wall-clock spin, reveal and continued reading. Nested-agent depth prevented an independent motion reviewer; inline degraded review is scoped to these captures, not low-end performance or assistive-technology certification. No cloud deployment or installer release.
