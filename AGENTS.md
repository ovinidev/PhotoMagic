# AGENTS.md

Foto Mágica 2.0 is a party photobooth: vertical touch TV, webcam on top, operator laptop and a DNP DS-RX1 printer. What the product does is in [docs/PRD.md](docs/PRD.md). How to build it is in [docs/DESIGN.md](docs/DESIGN.md). If the code disagrees with the docs, stop and ask. If you change a rule, update the doc in the same PR.

This file is the canonical agent guide (`CLAUDE.md` points to it via `@AGENTS.md`). This repo's folder structure follows [PilatePay](https://github.com/ovinidev/PilatePay), read on 2026-11-14, with the addition of `src/main` and `src/preload` because here the app is Electron. PilatePay uses ESLint; here the linter is oxlint, by decision of this project.

The foundation scaffold (shell windows, typed IPC, tooling, CI) is in place, plus the dual windows (TV monitor choice and hot-plug), the live camera on the TV, create event (name, mode, per-mode template), the capture round, the montage, the print screen with the simulated printer and a plain status line driven by the real print steps (DESIGN §14, Print progress), with no animations anywhere (DESIGN §14, Motion), printer status and DS-RX1 printing through the Windows PowerShell PrintTicket helper (DESIGN §10; still to be confirmed on the device), the slot editor for both layouts, round framing (RF09), the gallery (RF14), webcam adjustments (RF15) with the TV top bar, the app icon (`assets/brand/icon.ico`, rebuilt with `pnpm icon`), the laptop app zoom and window-sized UI, the editor sheet zoom and pan, the TV two-finger close hold with `Abrir TV` on the laptop (DESIGN §3, §7), the TV attract screen over an idle fresh round (DESIGN §14), offline photo download over the party Wi-Fi with two QR codes on the TV print screen and the event gallery QR on the laptop (DESIGN §17), and build, release and auto-update (RNF09: NSIS installer `FotoMagica-Setup.exe`, a GitHub Release on every merge to `main`, background electron-updater gated on no event and a network, see DESIGN §11 and §12). Not built yet: the camera choice in create-event when there are several cameras and no MX Brio. The commands below are the contract. Do not invent another package manager, another linter or another E2E runner.

## Language and tooling rules (read first)

- **Language.** Code, identifiers, comments, commit messages, branch names, PR titles and descriptions, and documentation are all in **English**. The only exception is end-user UI strings (everything the operator or guests see on screen), which are **pt-BR**.
- **Tooling.** The agent that owns this repo writes the code directly in its own chat with its own shell and file tools. **Never use the Claude Code CLI or Grok models to write code.**

## Session rule

- Each new task = a new PR = a new, clean agent task/chat.
- Start every session with a short plan that names the files it will touch and its done criteria.
- Sonnet is the default model. Use Opus (medium effort) only for a genuinely hard bug, and say why in the PR.
- Auto-compact runs at 30% of context. Never keep a long session that rereads the whole history on every step (it drains the shared usage limit).
- While iterating, run only the affected unit test or spec (`pnpm vitest run <files> --reporter=dot`, `pnpm playwright test <specs> --reporter=dot`). Run the full Playwright E2E at most once, at the end, with `--reporter=line`, and show only failures. The pre-push hook runs the full suite.
- Use Node 24 LTS by default (see `.nvmrc`; Node 22+ is also supported). `vitest.config.mts` disables V8 Maglev on Node 24 so local runs and `git push` work directly on the system Node. Never skip the Husky hooks.

## Area rules

Read the matching doc before you edit files in these areas:

| Files | Read before editing |
| --- | --- |
| `src/**` | [docs/agents/structure.md](docs/agents/structure.md) |
| `**/*.test.ts`, `**/*.test.tsx`, `**/*.spec.ts`, `**/*.spec.tsx`, `e2e/**`, `playwright.config.ts` | [docs/agents/testing.md](docs/agents/testing.md) |
| `src/renderer/**/*.tsx`, `src/renderer/**/*.css` | [docs/agents/ui.md](docs/agents/ui.md) |

## Stack

- Electron + React + strict TypeScript, Windows 10/11
- Vite via electron-vite (main, preload and renderer)
- Tailwind CSS + shadcn/ui on the laptop; the TV is designed separately (DESIGN §14)
- Zod on every IPC payload
- Vitest + Testing Library; Playwright on Electron (`_electron.launch`)
- oxlint. No ESLint, no `eslint.config.js`, no `eslint` dependency
- pnpm. No npm, yarn, or `package-lock.json`
- Node `>=22`, `packageManager` field in `package.json`
- Husky with a `pre-push` hook (oxlint, typecheck, unit tests with coverage, build and Playwright), in `.husky/pre-push`

## Language details

- Code, identifiers, comments, test names, commit messages, branch names, PR titles and descriptions: English
- Product docs (`AGENTS.md`, `docs/`): English
- End-user UI strings (all text a person sees in the app, e.g. button labels and messages): pt-BR, quoted verbatim in the docs
- PilatePay also writes docs in English; this repo now matches

## Commands

```bash
pnpm dev                 # electron-vite dev
pnpm typecheck           # tsc --noEmit on tsconfig.node, tsconfig.web and tsconfig.e2e
pnpm lint                # oxlint --deny-warnings .
pnpm test                # vitest run
pnpm test:coverage       # vitest run --coverage
pnpm exec vitest run <file> --reporter=dot
pnpm test:e2e            # playwright test, against Electron (global setup runs electron-vite build)
pnpm exec playwright test <spec> --reporter=dot
pnpm build               # electron-vite build
pnpm dist                # build + electron-builder --win
```

While iterating, run only the tests or specs you touched, with summarized output:

```bash
pnpm vitest run <files> --reporter=dot
pnpm playwright test <specs> --reporter=dot
```

Do not run the full lint, build, unit or Playwright suite yourself. The Husky `pre-push` hook runs oxlint, typecheck, unit tests with coverage, build and Playwright; GitHub Actions runs the same contract once, when the PR is opened (DESIGN §12). On Linux without a display the hook wraps Playwright in `xvfb-run`. Tail only failures; never paste long test or build logs.

E2E does not use the webcam or the DS-RX1. It starts with `FOTOMAGICA_E2E=1` and `FOTOMAGICA_PRINTER=simulated`. The camera is Chromium's fake device (`FOTOMAGICA_FAKE_CAMERA`: unset for its pattern, a `.y4m` path, or `none`) the monitors are a fixture (`FOTOMAGICA_DISPLAYS`: `portrait-tv`, `landscape-tv`, `laptop-only`), and each test gets its own `FOTOMAGICA_USER_DATA` and `FOTOMAGICA_DESKTOP` folders. `FOTOMAGICA_PRINTER_STATUS` (`offline`, `no-paper`, `no-ribbon`) and `FOTOMAGICA_PRINTER_CUT=unsupported` drive simulated print failures. See DESIGN §3, §5, §10 and §12.

## Releasing a version

Every merge to `main` is a release (DESIGN §12). Nothing is published by hand and nothing is committed back to `main`.

1. Merge a PR to `main`. `release.yml` runs typecheck and the unit tests on the merged code, then on `windows-latest` computes the version with `scripts/release/next-version.mjs`:
   - the latest published `v<x.y.z>` tag plus one patch (`v0.2.0` → `0.2.1`), by default;
   - the `package.json` version as is, when a PR bumped it above the latest tag (a manual minor or major).
2. The job writes that version into its own copy of `package.json` (not committed), builds `FotoMagica-Setup.exe`, uploads it as an artifact and publishes the GitHub Release `v<version>` with `FotoMagica-Setup.exe`, its `.blockmap` and `latest.yml`.
   After publishing, a `label` job creates the label `v<version>` if missing and adds it to every PR merged since the previous tag (`scripts/release/label-prs-cli.mjs`).
3. Installed apps pick it up at their next startup with a network and no event, download in the background and install when the operator quits.
4. The stable download address is `https://github.com/ovinidev/PhotoMagic/releases/latest/download/FotoMagica-Setup.exe`.

For a minor or major, bump on the branch: `pnpm version minor --no-git-tag-version` (or `major`), commit (`Release 0.3.0`) and merge. Do not create a tag; the release job creates `v<version>`. Patch bumps need no PR change. The `package.json` version on `main` therefore lags behind the released one; the tags are the source of truth.

Why tags and not a bump commit: the job never pushes to `main`, so it cannot retrigger itself (no `[skip ci]` needed), it does not depend on `GITHUB_TOKEN` being allowed past branch protection, and two merges cannot race on a `package.json` commit. The workflow has a single `release` concurrency group that is never cancelled midway; if merges queue up, GitHub keeps the newest pending run, which contains every queued commit, so one release covers them. If `v<version>` already exists as a tag or a release, the job builds the artifact only and never touches it; a `workflow_dispatch` from a branch other than `main` never publishes.

Never delete or re-upload assets of a published release, and never push a `v*` tag by hand: installed apps compare against its `latest.yml`, and the next release is computed from the highest tag. To sign, set the repository secrets `CSC_LINK` (base64 `.pfx`) and `CSC_KEY_PASSWORD`; without them the installer is unsigned and the job stays green. Update errors on a machine are in `%APPDATA%\Foto Mágica\logs\updater.log`.

## Folders

Feature-based, like PilatePay. Detail and tree in [docs/DESIGN.md](docs/DESIGN.md) §13.

- `src/main/`: main process. Windows, IPC, disk, printing, auto-update
- `src/preload/`: `contextBridge`. The only bridge from the renderer to Node
- `src/shared/`: Zod schemas, channel names and pure functions. No React and no Electron. Main, preload and renderer import from here
- `src/renderer/app/`: routes and shells of the two windows
- `src/renderer/features/<name>/`: one area, exported only through `index.ts`
- `src/renderer/shared/`: ui, hooks and screen utils. Does not import a feature or `app`
- `e2e/`: Playwright. One spec per flow, not per implementation file. `fixtures.ts` launches the built app with the E2E env
- `docs/`: PRD, DESIGN, briefing figures
- `assets/brand/`: transparent logo, symbol and icon

A feature imports `src/renderer/shared/`, `src/shared/` and another feature's `index.ts`. Never its internals. New code is born in the feature that owns the subject. It only moves to `src/renderer/shared/` when a second feature needs it. Pure rules go to `src/shared/`.

Tests of pure rules sit next to the file (`snap.test.ts`).

## Conventions

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. No `remote`, no `window.require`
- Every IPC channel has a stable name, a Zod schema and a type in the preload. The renderer does not build channel strings by hand
- Pure business rules (snap, crop, file name, monitor choice, space geometry) do not import Electron or React. This way Vitest covers them without opening a window
- Laptop UI uses a shadcn component from `shared/components/ui/` before creating another. The TV is not a shadcn dialog with another theme: it is the camera surface, drawn in `features/camera`
- Visible text in pt-BR, with the PRD labels (`Iniciar evento`, `Encerrar evento`, `Imprimir`, `Cancelar`, `Mais`, `Menos`, `Nova rodada`, `Imprimir novamente`)
- Laptop button, checkbox and select carry `cursor-pointer` and a touch target of at least 44 px. On the TV the minimum is 64 px. Exceptions, dense desktop tools: the slot editor's controls and the header zoom buttons are 32 px (`Button size="sm"`)

## Easy-to-break rules

- The event folder is `app.getPath('desktop') + '\\' + name`. The `HH-mm-ss.jpg` montages go inside it, plus `Originais/<HH-mm-ss>_1.jpg` … `_3.jpg`, the round's original captures, and `Fotos/` with the same names, each capture cut as its slot shows it, which guests download (client, 2026-11-28 and 2026-12-03; DESIGN §17). No template, no JSON
- The Logitech is mounted horizontally. The saved photo is the image the person saw. Preview and file use the same function: rotate by `CAMERA_ROTATION_DEG` (initial 90) and then mirror horizontally. No second "similar" path, and no rotating the camera in hardware
- There are two saved layouts, editable and independent. The 2-strip one has 5 slots: top 1, 2 and 3 and bottom 1 and 2, all with Angle 270 (the bottom cards stand over lying gray boxes; `SEED_BOXES` keeps the boxes apart from the cards). The 1-strip one has 3 slots, photos 1, 2 and 3, covering the whole sheet, with no cut. The event uses the layout of the mode chosen before starting. The position does not change per event; the background does
- The briefing table is approximate and only applies to the 2-strip layout. Cima 3 with Angle 0 and Top 194 is a leftover of the demonstration. The 2-strip seed is the client's measured artwork and the default photo boxes (PRD §6.2); photos are clipped to the boxes' rounded corners. Each template has its own gray boxes: the operator moves them in the slot editor (`boxes:save`, per mode in `config.json`, dropped when a new template is imported). The gray boxes are fixed masks: the montage, the laptop framing preview and the TV preview draw exactly one photo per fixed box (`photoInBox`), planned on the box so it always covers it, clipped to its rounded corners; the card's size and position never leave a gap or a second copy, it only turns the photo (DESIGN §6). The cut line y = 620 sits in the gap between the strips and is still to be confirmed on a test sheet. The 1-strip seed is still pending validation
- In 2-strip mode the bottom two photos turn 90° counterclockwise before they are fitted to the sheet, so they stand upright when the cut strip is held vertically. The operator adjusts each slot of the round (move, rotate, zoom) without recapturing
- The 2-inch cut is the operator's choice per mode on the printer screen (home page, `Impressora` · `Configurar`; client, 2026-11-28), on in 2-strip mode and off in 1-strip mode by default. That screen also chooses whether the app puts the queue's Windows printing preferences back after each print (default on) and reads the saved preferences without printing. The 1-strip mode fills the 1844×1240 sheet with the three photos. Do not leave half blank and do not ask for 6×2 paper. Only `src/main/print/` talks to the driver. The simulated mode exists since the first PR that prints
- Silent printing, on the DS-RX1, with no Windows dialog
- If the webcam or the printer drops mid-round, the round stays in memory. The TV window keeps responding
- The home screen only creates an event. It does not list old events
- No network at the event. Auto-update does not run with an event open and does not hold up startup when offline
- The Windows build signs if `CSC_LINK` and `CSC_KEY_PASSWORD` exist. Without those secrets the installer comes out unsigned and the job stays green
- The accepted template is exactly 1844×1240 px. The montage too. DPI 300
- The file name uses Windows local time, 24 h, hyphens: `21-45-08.jpg`. Two files in the same second get `-2`, `-3`
- Dragging or rotating a slot in the editor does not write to disk and does not call IPC. The Left/Top/Angle panel updates in the same frame. The write happens on release. Snap to edges and centers applies during the gesture; rotation snaps to 0°, 90°, 180° and 270°. Alt turns snap off
- More copies stops at 10. Every push to `main` publishes a new GitHub Release: the latest `v*` tag plus one patch, or the `package.json` version when it is higher. An existing tag or release is never overwritten, and CI never commits back to `main`

## What not to do

- Do not create an account, backend or cloud gallery, and do not save the three loose photos outside the event folder (they go only to `Originais/` and `Fotos/` inside it, DESIGN §17)
- Do not reopen the print dialog "just this once"
- Do not hardcode the monitor index. The TV is chosen by the `screen` API
- Do not treat the demo numbers, or the 1-strip seed, as the measurement of an approved artwork
- Do not call the driver from a React component
- Do not add ESLint next to oxlint
- Do not make a phone layout. The laptop is the main window; the TV is 1080×1920 in portrait
- Do not put the logo over the live image. The one exception is the small brand mark in the capture screen's top-right corner, on the top bar's glass, which is a second shutter (DESIGN §14)
- Do not let the TV see the file system
- Do not implement video, portrait mode, front camera or the current app's settings screen (camera wizard, resolution, audio, rotation). The printer screen (DESIGN §10) is the one settings panel the client asked for
- Do not write the round to disk "for safety" before print. Until print, the round is memory. If the process dies before that, the round is lost; that is the rule
