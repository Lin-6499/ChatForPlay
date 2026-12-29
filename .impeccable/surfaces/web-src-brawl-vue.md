---
version: 1
slug: "web-src-brawl-vue"
primary_target: "web/src/Brawl.vue"
related_targets: ["web/src/BrawlArena.vue", "web/src/brawl.css", "web/src/brawl-renderer.ts", "web/src/brawl-types.ts"]
---

# 火柴人大乱斗

Mode: Operate, extending the existing entertainment surface. Confirmed: online multiplayer, horizontal rectangular stage, a 240×100 content-only mini window, WASD/arrows for movement/jump/crouch and J for attack. Inherit LinChat's theme and authentication.

## Direction contract

THESIS: A playable miniature arena, not a small dashboard. The fight remains the primary content at every size; room setup lives in the main window.

OWN-WORLD: Existing theme-derived canvas, text, semantic state colors and system typography. Player colors are distinct, contrast-adjusted and reinforced with numbered seats. Quiet surfaces fit the existing evening chat workspace; movement belongs to the fighters.

STORY: Enter from entertainment, create or join a room, prepare with friends, then fight. Open the same match in a mini window; clicking the arena transfers keyboard control. Reconnect, finish and rematch remain explicit.

FIRST VIEWPORT: Compact header, a single wide arena with its health strip inside, participants and ready/start controls immediately below. The list view uses room rows and one creation form. Mini mode removes all surrounding application panels and scales the entire 12:5 stage to 240×100 without scrollbars.

FORM: Established entertainment extension, seed: none (pinned) — “场景本身也是长方形”; “在线多人”; “240×100 像素”. Signature: the same live fight can be operated in the miniature window without two windows sending conflicting controls.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

First-version rules: 2–4 friends on one server, three lives, two minutes, server-owned movement, hits and victory. Short-lived rooms are not persistent campaign records. Native browser frames remain OS/browser-controlled. Background verification uses headless Chromium and isolated accounts only.

## Finish evidence

- Isolated real-server checks: separate accounts create/join, ready/start, jump onto a platform with either keyboard scheme, crouch, land a J hit, relinquish control on blur, reconnect, forfeit, rematch and leave. Main/mini control handoff operates one fighter. A four-account run uses a deliberately colliding custom accent.
- `dist/verification/brawl/`: desktop, mobile and lobby captures, plus 480×200, 240×100 and four-seat 240×100 scenes. The 320×140 fit check also passes. The mini route omits chat and workspace chrome entirely. Native Electron sets its minimum in content pixels with frame compensation; no visible desktop acceptance window was opened.
- Review requested clearer landing edges and non-color seat identification. Pixel-aligned, theme-derived platform tops measure at least 6.7:1 in the four-player miniature. Permanent fighter numbers match the HUD and stay readable even for same-color opponents. The reviewer scored both named fixes resolved (`ship` for that correction round).
- Build, Go suite, `go vet`, real-time chat/entertainment regression and mechanical design scan passed. The surface extends the incumbent design system without changing its global files or adding raster assets.

### Platform drops and stamina guards

S/Down drops through the supporting ledge on a fresh press and crouches on the floor. K commits one of three sequentially recharging stamina segments to a 450 ms, one-hit guard; the user confirmed both fighters should take damage, less for the defender (12 reflected / 4 chip). Successful contact shows crossed forearms and a shield mark and pushes the attacker away. The white segmented meter sits directly below each continuous health bar, with lives still shown as dots.

The Go suite covers lower-platform landings, taps between ticks, held/empty presses, recovery, simultaneous contacts and double knockouts. Real-server keyboard acceptance verifies S/Down on both surfaces, K versus J from two accounts, and holding K through recovery in a four-seat 240×100 window. Refreshed `desktop.png`, `mini-240-guard.png` and `mini-240-four-seats.png` show the revised HUD. Web and server builds passed.

### Directional combat feedback

K now covers both sides for its whole 450 ms window. L shares its stamina stock and fires high when standing or low when crouched on the floor. A single extended arm identifies J; two pushed-out palms identify L. Direct hits tilt the victim along the knockback direction. A blocked punch or wave lights only the incoming rim of the shield; flame breaks into cinders without returning to the caster. The camera and HUD stay still. Empty K/L presses briefly outline just the local player's three segments, without filling them. The room hint teaches a high-wave duck and a low-wave answer; the mini keeps the field alone.

The normal and reduced-motion `mini-240-rear-block-*.png` filmstrips capture the same live contact from two clients, from approach to settled state. Pixel checks distinguish the struck rim from the far side; reduced motion retains the static contact mark. `mini-240-low-cast.png`, `mini-240-low-hit.png` and `mini-240-no-stamina.png` cover the low trajectory and local rejection. The motion review approved the incoming-side feedback at 240×100. For the 100 ms input window and the reproducible two- and four-seat balance probes, see `docs/BRAWL.md`.
