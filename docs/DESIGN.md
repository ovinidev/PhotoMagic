# Foto Mágica 2.0 — Technical and visual design

> How the app is built. What it does is in [PRD.md](./PRD.md). If the two disagree, the PRD wins and this file changes in the same PR.
>
> **Language note.** This document is written in English. End-user UI strings (labels, messages, empty states) stay in pt-BR and are quoted verbatim.

The folder layout follows [PilatePay](https://github.com/ovinidev/PilatePay), read on 2026-11-14 (`src/app`, `src/features/<name>`, `src/shared`, `e2e/`, `docs/PRD.md`, `docs/DESIGN.md`). PilatePay is a PWA with Supabase. Here there is no backend: Electron's main process takes the place of the server, and the renderer repeats the feature-based core. Its linter is ESLint; this repo's is oxlint.

## 1. Stack

| Area | Choice |
| --- | --- |
| Shell | Electron, two `BrowserWindow`s |
| UI | React + strict TypeScript |
| Bundle | electron-vite (main, preload, renderer) |
| Laptop | Tailwind CSS + shadcn/ui, Inter bundled with `@fontsource/inter` |
| TV | Own surface in `features/camera`, frosted glass, no form skin |
| Validation | Zod at the edge of every IPC channel and when reading local JSON |
| Image | `sharp`, isolated in `src/main/compose/` |
| Printing | Module `src/main/print/`, with a Windows implementation and a simulated implementation |
| Update | electron-updater, GitHub provider |
| Installer | electron-builder, NSIS target, on GitHub Actions |
| Tests | Vitest + Testing Library; Playwright with `_electron.launch` |
| Lint | oxlint (`.oxlintrc.json`). No ESLint |
| Packages | pnpm, Node `>= 22` |

## 2. Processes

```mermaid
flowchart LR
  subgraph main [Main]
    Win[Windows and screen]
    Ipc[IPC]
    Disk[userData and Desktop]
    Comp[sharp]
    Prn[print]
    Up[electron-updater]
  end
  subgraph pre [Preload]
    Bridge[contextBridge]
  end
  subgraph op [Laptop renderer]
    Home[Create event and editor]
    Round[Round and framing]
  end
  subgraph tv [TV renderer]
    Cam[getUserMedia and shutter]
    PrintUI[Printing and gallery]
  end
  op --> Bridge
  tv --> Bridge
  Bridge --> Ipc
  Cam -->|one JPEG per photo| Ipc
  Ipc --> Comp
  Comp --> Disk
  Ipc --> Prn
  Win --> op
  Win --> tv
```

- `nodeIntegration` off, `contextIsolation` on, `sandbox` on in both windows
- The renderer imports neither `electron` nor `fs`. Everything goes through the single object exposed by the preload
- The live preview stays in the TV window. At the shutter, the TV sends the captured photo to main as a JPEG `Uint8Array`
- Main is the source of truth for the round. Both renderers receive the same state

## 3. Windows and the TV monitor

`src/shared/displays.ts` exports a pure function. `src/main/windows/` only reads `screen.getAllDisplays()` and hands over the list:

```ts
type DisplayInfo = {
  id: number
  primary: boolean
  x: number
  y: number
  width: number
  height: number
}

type GuestChoice =
  | { kind: 'portrait'; display: DisplayInfo }
  | { kind: 'landscape-external'; display: DisplayInfo }
  | { kind: 'missing' }
```

The choice, in order:

1. Among the monitors that are not the primary, the portrait one (`height > width`) whose aspect ratio is closest to 9:16
2. If there is only a landscape external, `landscape-external`
3. If there is only the primary, `missing`

The module that reads `screen.getAllDisplays()` is thin and hands `DisplayInfo[]` to this function. The unit test covers the three outputs without Electron. With `FOTOMAGICA_E2E=1`, the list comes from a fixture: primary 1920×1080 and a secondary 1080×1920. This way E2E does not depend on two physical monitors. `FOTOMAGICA_DISPLAYS` picks another fixture (`portrait-tv`, the default, `landscape-tv` or `laptop-only`), and under E2E main exposes a test hook that swaps the fixture at runtime to simulate plugging and unplugging the TV.

Monitors change at runtime (`display-added`, `display-removed`, `display-metrics-changed`). A second pure function, `placeGuestWindow`, decides what the open TV window does, and `src/main/windows/guestWindowController.ts` applies it:

- The window stays on its current monitor while that monitor is still an eligible TV, so another screen plugged in mid-party does not steal it. A monitor event that leaves the TV unchanged does not touch the window
- If the TV goes away (or turns landscape), the window is hidden, never moved onto the laptop screen and never destroyed: the camera and the round stay in memory. The laptop shows that the TV was disconnected
- When an eligible TV comes back, the window covers it again on its own
- A landscape TV is never eligible (RF04): the booth TV always stands upright, so there is no override

`event:start` opens the TV window through this controller and `event:end` closes it; there is no separate IPC to open the TV, so the TV never shows without an event. The create-event form shows the TV state; with a landscape TV it asks to rotate the screen and `Iniciar evento` stays disabled (RF04). The TV window closing for any reason ends the event.

The operator window opens on the primary monitor, with a frame, at 1280×800 or the work area if smaller (minimum 1024×640, so it fits a 1366×768 laptop), and maximized when the screen is at least 1366 px wide. E2E keeps a fixed 1280×800.

Laptop zoom is pure, in `src/shared/zoom.ts`, and applied by `src/main/windows/operatorZoom.ts` with `webContents.setZoomFactor` on the laptop window only: `autoZoom(content size)` (1 up to 1280×760, growing with the smaller of the width and height ratios up to 2, so a maximized 1920×1080 window is about 1.34) times the operator's zoom. The operator's zoom steps like a browser (67% to 200%) with Ctrl + / Ctrl − / Ctrl 0, and Ctrl + wheel (there are no zoom buttons in the header), and is saved as `zoom` in `config.json` on that computer. The TV window is never zoomed by this: its factor is the logical-frame scale below, and its visual (pinch) zoom is locked to 1. The TV window has no frame, ignores accidental close and covers the `bounds` of the chosen monitor. Main closes it, on `Encerrar evento` or when quitting the app.

On the TV, two fingers held still for 2 s hide the TV window (`display:hide-tv`, accepted only from the TV). The rule is pure, in `src/shared/closeHold.ts`: exactly two fingers, each within 40 px of where it landed; one finger, a third finger, a quick tap, a swipe or a pinch never fire, and every finger must lift before another hold. After 300 ms a pt-BR hint, `Continue segurando com dois dedos para fechar a tela`, shows a filling bar. Hiding is not closing: the TV window state becomes `hidden`, the event, the camera and the round stay, and a monitor change does not bring it back. The laptop TV line says `Tela da TV fechada` with an `Abrir TV` button (`display:show-tv`, accepted only from the laptop), which puts it back on the TV, or reports it detached if no TV is eligible.

The reference TV is 1080×1920. If Windows reports another portrait height (for example 2160×3840 at different DIPs), the TV UI scales from a logical frame of 1080×1920 to keep the same 64 px targets proportional to the screen. The computation of that scale is a pure function, with a test.

Samsung UN49MU6120, equipment label:

![Figure 3 — TV label](assets/briefing/image8.png)

## 4. IPC

The preload exposes `window.fotomagica`. Each method validates input and output with Zod. Channel names and schemas live in `src/shared/ipc/`, with no React and no Electron, imported by main, preload and renderer. The renderer only calls the typed object.

| Direction | Channel | Role |
| --- | --- | --- |
| invoke | `template:get-all` | Each mode's stored template (name, size and a small JPEG preview), or `null` |
| invoke | `template:import` | Mode, file name and bytes. Stores a 1844×1240 PNG or JPEG for that mode only, or returns `format`, `size` (with the size read) or `unreadable` |
| invoke | `event:start` | Name and mode (`two-strips` or `one-strip`). Checks the name, reads that mode's stored template (none means the plain white 1844×1240 sheet), opens the TV, then creates or reuses the Desktop folder. Returns the session or the reason (`invalid-name`, `missing`, `landscape`, `folder-failed`, `already-open`) |
| invoke | `event:end` | Closes the TV and forgets the unprinted round |
| invoke | `session:get-state` | The event and its round (`idle`, or name, mode, timer, copies, photos taken, preview revision, slots and phase) |
| invoke | `session:get-preview` | The current montage preview JPEG and its revision |
| invoke | `session:get-photo` | One capture of the current round (index), as the JPEG the TV delivered, or `null`. The laptop draws the framing drag with it |
| invoke | `session:set-timer` / `session:set-copies` | Timer (0, 5, 10) and copies (1 to 10), shared by both windows |
| invoke | `session:new-round` | `Nova rodada`, after a print |
| invoke | `layout:get` / `layout:save` | Reads both layouts (five slots in `two-strips`, three in `one-strip`) and writes one mode's layout. `layout:save` returns both layouts, or `event-open` (refused while an event runs) or `failed` |
| invoke | `boxes:get` / `boxes:save` | Reads each mode's fixed boxes for its current template (`boxes`) and what `Restaurar padrão` returns to (`defaults`: the template's detected dark boxes, else the seed), and writes one mode's boxes. `boxes:save` returns `ok`, `event-open` or `failed` |
| send | `session:request-shutter` | The laptop requests the capture. Main forwards it to the TV |
| send | `session:photo` | The TV delivers the already rotated and mirrored JPEG |
| invoke | `session:set-framing` | Pan, zoom and rotation of one slot of the round |
| invoke | `session:cancel` | Discards the round |
| invoke | `session:print` | No input: the copies live in the session. Composes, saves, prints; after a failed send, resends the file already saved |
| invoke | `session:reprint` | `Imprimir novamente`: resends the round's JPG with the current copies |
| invoke | `gallery:list` | The open event folder's montages (only `HH-mm-ss.jpg` names the app writes), newest first. Names only, never a path |
| invoke | `gallery:get` | One montage by name, as the file (`full`) or a 480 px JPEG (`thumb`); `null` when it is gone |
| invoke | `gallery:reprint` | `Imprimir novamente` from the gallery menu: resends that file, one copy, in the event's mode. No new file |
| invoke | `webcam:get` / `webcam:set` | Saved values, the controls the camera last advertised, and `live` (the TV has the camera open). `set` saves and pushes `webcam:state` |
| send | `webcam:report` | TV → main: the open camera's capabilities, or `null` with no camera. Ignored from other windows |
| event | `webcam:state` | Main → both windows, on every change of the adjustments |
| event | `gallery:changed` | Main → both windows, after a montage is written |
| invoke | `printer:status` | A fresh read of the printer state (`PrinterStatus`, §10) |
| event | `session:state` | Main → both windows, on every round change |
| event | `printer:status-changed` | Main → laptop and TV, when the polled state changes |
| invoke | `update:get-status` | Background auto-update state (`UpdateStatus`, §11): `idle`, `downloading` with version and percent, or `ready` (installs on quit) |
| event | `update:status` | Main → both windows, on every update status change; only the laptop shows it |
| invoke | `zoom:get` | Laptop zoom state `{ user, auto, effective }` (§3) |
| invoke | `zoom:step` | `in`, `out` or `reset` of the operator's zoom; saved in `config.json` |
| event | `zoom:state` | Main → laptop, when the zoom changes (step or window resize) |
| invoke | `display:get-state` | TV monitor choice (`GuestChoice`) and TV window state (`closed`, `open` on a monitor, `detached` because the TV went away, or `hidden` by the two-finger hold) |
| invoke | `display:hide-tv` | TV → main: the two-finger hold hides the TV window; the event goes on (§3) |
| invoke | `display:show-tv` | Laptop → main: `Abrir TV` puts a hidden TV window back on the TV |
| event | `display:state` | Main → both windows, on every monitor change and every TV window change |
| send | `camera:report` | TV → main, the state of its `MediaStream`. Main ignores it from any other window |
| invoke | `camera:get-status` | Last camera state reported by the TV (`idle` while the TV window is closed) |
| event | `camera:status` | Main → both windows, on every camera state change |
| event | `session:shutter` | Main → TV only, when the laptop asked for a photo |

Binary payloads (captures, previews, templates) are checked as `Uint8Array` by tag, not `instanceof`, because the preload's isolated world has its own globals, and each has a size ceiling.

Every `send` and `event` payload has a Zod schema too: the preload validates before sending and before calling a listener, main validates on arrival and before broadcasting.

The TV is the sole owner of the `MediaStream`. The laptop's shutter does not capture on its own: it asks main, and main tells the TV to run the same path (timer included).

## 5. Capture

The MX Brio is mounted horizontally, on top of the TV. The sensor delivers landscape. Software stands the person upright, like the 90° rotation of Webcam Photobooth. There is no physical rotation of the camera.

Fixed order, a single function, used by the preview and by the file:

1. Raw frame, ideally 1920×1080, 30 fps, no audio
2. Rotation to portrait. The angle lives in `CAMERA_ROTATION_DEG`, initial value `90`, in a single file. Flipping the sign of this constant turns the image over if the first test on the hardware shows the person upside down
3. Horizontal mirroring

`getUserMedia` asks for ideal `width` and `height` of 1920 and 1080 (the webcam is not used at 4K in practice). These are ideals, not requirements: whatever mode the camera delivers is accepted. The preferred device is the one whose label contains `MX Brio`. Without it, the first `videoinput`. With more than one camera and no Brio, create-event shows a select. Labels are empty before the camera permission exists: the camera is then opened blind, the list is read again and, if the Brio shows up, it replaces the one opened.

Only the TV window gets the camera permission, video only; every other permission request is denied. The geometry lives in `src/shared/capture/orientation.ts` (`frameTransform`), the only drawing call in `features/camera/utils/drawFrame.ts`: the preview passes its canvas size (cover fit), the still passes nothing (full resolution). Both go through the same matrix.

Camera states on the TV, floating on glass over the black surface, reported to the laptop:

| State | Message |
| --- | --- |
| opening | Abrindo a câmera… |
| permission denied | Sem permissão para usar a câmera |
| no camera | Nenhuma câmera encontrada |
| in use by another program | A câmera está em uso por outro programa |
| unplugged | A câmera foi desconectada |
| other | Não foi possível abrir a câmera |

The error states offer `Tentar novamente` (64 px target). A device plugged in while in error reopens the camera on its own. Under E2E, Chromium's fake device replaces the webcam: its moving pattern by default, a `.y4m` file with `FOTOMAGICA_FAKE_CAMERA=<path>`, or no camera at all with `FOTOMAGICA_FAKE_CAMERA=none`.

The camera opens once, in the TV window. The TV draws the live preview when the video supplies a new frame via `requestVideoFrameCallback`. The laptop receives camera status and shows the round montage. The full-resolution JPEG goes to main at the shutter.

At the shutter the TV waits (up to 3 s) for a decoded video frame, so a tap right after the camera opens still takes the photo, then exports a quality-95 JPEG of the already transformed frame (portrait, mirrored) and sends the bytes. Main keeps the three captures in the round. It does not write those three to disk.

### Constraints

The panel reads `track.getCapabilities()` and only draws what exists:

| Control | Constraint |
| --- | --- |
| Brightness | `brightness` |
| Contrast | `contrast` |
| Saturation | `saturation` |
| Sharpness | `sharpness` |
| White balance | `whiteBalanceMode` and, in manual, `colorTemperature` |
| Gain | `gain`, or whatever name the capability uses for the gain in figure 8 |
| Backlight | `backlightCompensation`, only if it exists |

`applyConstraints` runs on the TV. The saved value goes along in `webcam:set`. When the event opens, the TV reapplies the JSON. `powerLineFrequency`, if it exists, is fixed at 60, with no control on screen.

The pure rules are in `src/shared/webcam.ts`: `readWebcamCapabilities` keeps only the controls above that have a usable `{ min, max }` range (gain is `gain`, else `iso`), and `webcamConstraintSet` clamps each saved value to its range and step, under the capability's own name, as one `advanced` set. Color temperature only applies, and is only drawn, in manual white balance. The TV reports what its track advertises with `webcam:report`; main stores those controls in `config.json` next to the values, so the panel still opens with the saved controls when there is no camera (RF15 fixture mode), with the note `A câmera não está aberta. Os ajustes ficam salvos e são aplicados quando ela abrir.` A camera that advertises no control at all (Chromium's fake device) does not erase the controls saved from the real one. The panel saves 200 ms after a slider rests, so a drag is one write.

The numbers visible in figure 8 (brightness 145, contrast 111, and the rest) are the state of that Windows on the day of the photo. The app does not copy them as factory defaults: it shows what the camera reports and persists what the operator changes.

## 6. Montage

The logical sheet is 1844×1240 px, 300 DPI. It is the "print extent" of the current app. The 1800×1200 that also appears in the dialog is the inner area: 1844 − 22 − 22 and 1240 − 20 − 20.

![Figure 10 — DS-RX1, 300 DPI, 6×4", extent 1844×1240, margins 22 and 20, Portrait orientation](assets/briefing/image12.png)

The geometry is pure and unit-tested without sharp; the sharp shell is tested with real images (the golden test below).

For each slot, in this order:

1. The capture of the indicated photo (1, 2 or 3), already upright and mirrored
2. Pre-rotate the portrait before fitting it by the desired sheet orientation minus the nearest quarter turn of the slot. The top row and 1-strip photos are upright on the sheet. The bottom row in 2-strip mode turns 90 degrees counterclockwise, with the head at the left edge.
3. `cover` fit into the unrotated rectangle (`width` × `height`), with that slot's pan (-1 to 1 on each axis) and zoom (1 to 3). At zoom 1 and pan 0, the fit crops around the center of the oriented portrait. With a framing rotation, the photo covers the bounds of the box turned by that rotation (plus 2 px), is turned clockwise by it, and the centered `width` × `height` is kept, so no corner of the slot ever shows the template (RF09)
4. If the slot has a `radius`, the tile is clipped to a rounded rectangle of that radius (a `dest-in` SVG mask), in the box's own axes; a rounded rectangle turns into itself, so this works at any angle. Then rotation of the result by the slot's `angle`, clockwise around the center
5. Exactly one photo per **fixed box** (`photoInBox`, `src/shared/layout/guides.ts`): the tile is planned on the box itself, never on the card, so it always covers the whole box, centered on it and clipped to its rounded corners, then composed over that mode's template (or, with none imported, a plain white 1844×1240 sheet). The card only turns the photo: its nearest quarter turn orients it and the rest of its angle is added to the framing rotation. Its size and position are ignored, so no gap, seam or second copy can appear inside a box. A box sticking out of the sheet is cut there (the client seed sits fully inside)

**Fixed boxes (fixed masks).** The gray boxes of a mode are fixed masks. Each template has its own: the operator moves and resizes them in the slot editor (`Quadros cinza`, a second numbers table under the cards' one: Left, Top, Width, Height; they never turn), and `boxes:save` writes them to `config.json` under that mode. Importing a new template for a mode drops that mode's boxes, so each template starts again from its defaults: the template's detected dark boxes when there is one per slot, else the seed boxes (`guideBoxes`, the seed's rotated slot bounds and rounded corners). The event takes the saved boxes when it starts; the create-event preview draws them over the template, so the operator sees where the photos go before `Iniciar evento`. Each slot belongs to one box, the one with its id (Cima 1/2/3, Baixo 1/2, Foto 1/2/3; an unknown id takes the box at its index), given by `fixedBox` in `src/shared/layout/guides.ts`. The slot the operator edits only places and scales the photo: what shows is the photo inside the slot, intersected with its box, cut to the box's rounded corners. An enlarged or moved slot never draws outside its gray box, and a slot moved off its box shows nothing outside it. A render test edits the slots (enlarged, moved, shrunk, turned) and checks that every pixel outside the boxes equals the template and every pixel inside is photo. The montage, the laptop framing preview and the TV preview (the same composed JPEG) all use this rule.

The plan is pure (`planSlot`, `clipToSheet` in `src/shared/layout/geometry.ts`) and `src/main/compose/renderSheet.ts` runs it with sharp, one materialized raw step at a time (sharp otherwise reorders rotate, resize and extract), decoding each capture once per composition. The preview the laptop and the TV show is the same composition run at 922 px wide (every slot and box scaled by 0.5; pan and zoom are relative, so the plan matches the file), about 0.2 s against about 0.6 to 0.9 s when it was composed at 1844 px and scaled down, recomposed after each photo; the round state carries a `previewRevision` and both windows fetch the JPEG with `session:get-preview`.

The chosen mode only changes which layout and which template are used. Both fill the 1844×1240. The 1 tira mode does not paint half of it white.

The montage test expects the light bar at the top of the upright photos and at the left of the two bottom photos in 2-strip mode. After cutting, the two bottom photos are upright when that strip is held vertically.

After the mode's slots, `sharp` writes a quality-95 JPEG, density 300, 1844×1240. This is the `HH-mm-ss.jpg` file.

The cut line used by the editor, only in the 2-strip layout, is y = 620. It falls in the 576–733 gap of the client's 2 tiras artwork and is to be confirmed on a test sheet. A slot that crosses this line does not prevent saving, and the editor shows a warning. The 1-strip layout does not draw this line. On screen it is a solid 2 px white line with a 1 px dark outline, labelled `Linha de corte` in white on a dark tag, so it shows on dark and light templates. It is solid and has no transform, so it stays crisp at any window size or zoom. The stroke is a white border over a white background: the background fills the pixel the border can lose at 125% display scale, and Windows high-contrast mode (forced colors), which repaints backgrounds and drops shadows, still draws the border in the system text color. It is only an editor guide: the montage and the print never contain it, and the framing preview and the TV do not draw it.

### Editor model

**Standard boxes (guides).** `guideBoxes(mode)` (`src/shared/layout/guides.ts`, unit-tested) is the seed of the mode as axis-aligned rounded rectangles. `SheetGuides` (`features/layout`) draws them as gray dashed SVG rectangles over the template and under the cards, in the editor and on the create-event preview. They never take the pointer and do not follow the cards. With no template, both surfaces show a white sheet.

Left and Top are the top-left corner of the rectangle before rotation. Width and Height do not swap when the angle changes. Rotation is around the center. The panel shows these numbers as integers.

In the current app, Angle 270 with 500×281 draws a tall slot, and Angle 0 draws a lying-down slot. The new renderer reproduces this. The photo number is drawn in the slot's local space, so it rotates with it, as in the demonstration: vertically the "3" is sideways. This is the current app's behavior, and the editor keeps it.

A slot's `photo` is 1, 2, 3 or `null` (`Nenhuma` in the panel). The montage skips a `null` slot, so the template shows there.

A slot may carry `radius` (sheet pixels, default 0): the corner radius of the artwork's photo box. The client's 2 tiras boxes are black rounded rectangles of about 33 px (31.1 to 35.3 px, measured from the anti-aliased coverage of all 20 corners), and the seed uses 30 px (`CLIENT_BOX_RADIUS`). Clipping 1 px under the tightest corner keeps the photo's anti-aliased edge past the black curve everywhere. The boxes' right edge is also anti-aliased (a 35% black column past the measured width), so the seed bleeds 1 px past each side edge (`CLIENT_BOX_BLEED`), keeping integer numbers and the same centers. A render test over the client artwork counts zero dark pixels in every box, no gray pixel just inside or outside any edge, and white paper at each box's corner pixel. `print.spec.ts` runs a full round over the same artwork (`e2e/fixtures/client-2tiras-1844x1240.png`); with `FOTOMAGICA_SAMPLE_OUT=<file.png>` it also writes the montage, for showing the owner. The alternative, a square photo covering the box, would put square photo corners on the white paper outside the rounded box. The panel does not show the radius; editing a slot keeps it, and `Restaurar padrão` brings it back. A layout saved before the client seed has no radius and stays square. The 1-strip seed carries the same 30 px radius: the artwork usually has no boxes, so these rounded boxes are the standard ones.

![Figure 4 — Selected slot with dashed red border](assets/briefing/image4.png)

## 7. Fluid editor and snap

The editor has a mode selector. `two-strips` shows the five slots and the cut line. `one-strip` shows the three. The gestures below apply to both. Webcam Photobooth's freezing comes from redoing the whole layout, or from talking to the process, on every mouse move. The new editor handles the gesture like this:

- `pointerdown` on the slot or the handle stores the origin
- `pointermove` updates a ref and writes directly to the DOM transform and to the `value` of the Left, Top, Angle, Width and Height fields, in the same frame (`paintSlot` in `features/layout/utils/livePaint.ts`). Typing in a number field moves the card through the same path; Enter or blur commits
- There is no `invoke` and no disk write while the button is held
- `pointerup` commits the React state and calls `layout:save` once, writing only the layout that is on screen (`two-strips` or `one-strip`)

Handles: northwest, north, northeast, east, southeast, south, southwest, west, at the corners and at the midpoints of the edges of the already rotated rectangle. The rotation handle sits outside the middle of the bottom edge, connected to the center by a dashed rod. In the current editor's video, with the slot upright, this rod points down and the number rotates with the slot.

Snap is pure, in `src/shared/layout/snap.ts`: `snapMove(draft, others, { mode, alt })`, `snapResize(draft, handle, others, { mode, alt })` and `snapAngle(angle, { alt })`, each returning the draft to show. The gesture math (move, resize from a handle read in the slot's rotated axes with the opposite edge fixed, rotation from the handle) is in `gesture.ts`. Targets:

| Target | Where |
| --- | --- |
| Sheet | x = 0 and 1844, y = 0 and 1240, center x = 922, y = 620 |
| Print margin | x = 22 and 1822, y = 20 and 1220 |
| Cut | y = 620, only in the 2-strip layout |
| Other slots | edges and center of the already rotated rectangle |

The slot's edges (of its rotated bounds) snap to edge targets: sheet edges, margins, the cut line and the other slots' edges. Its center snaps to center targets: the sheet center and the other slots' centers. That is why, in 1 tira, a slot edge at y = 620 does not snap (the cut line is not a target there) while a slot centered on the sheet still does. A resize snaps only the dragged edges, and only when the angle is a quarter turn; a tilted slot resizes freely.

The tolerance is 8 px in sheet space, not screen pixels. Rotation also snaps to 0, 90, 180 and 270 within 4°. Alt held returns the draft unchanged. The unit test covers snapping, not snapping and Alt.

Minimum slot size: 40×40 px, so the handle does not invert the rectangle.

The sheet sits in a scrollable viewport with its own zoom (`ZoomableSheet`, pure math in `features/layout/utils/canvasZoom.ts`): 100% fits the whole sheet and Ctrl + wheel zooms toward the cursor by 1.25× steps up to 400% and back to 100% (that wheel is not the app zoom). There are no zoom buttons, so the sheet gets the room. The editor is a dense desktop tool: a narrow numbers table (28 px fields, 13 px text) and 32 px buttons (`Button size="sm"`) for the mode toggle, `Desfazer`, `Refazer`, `Restaurar padrão` and `Concluir`. The sheet is laid out at `fit × zoom` CSS pixels, never a CSS transform, so the pointer-to-sheet conversion and the 8 px snap tolerance stay exact at any zoom. When zoomed, dragging the background or the middle button pans; the cards keep their own gestures. The standard boxes of the mode are drawn grey under the cards, since artwork often has no boxes.

Every commit (a released gesture, a confirmed number, a photo choice, `Restaurar padrão`, Undo, Redo) is one history step of the layout on screen and one `layout:save` (cards) or `boxes:save` (gray boxes), or both when both changed. The cards and the gray boxes share one history (a box is an unrotated, photo-less slot with id `box:<slot id>`). With a gray box selected, the boxes sit above the cards and the cards fade and let the pointer through; the `Fotos` / `Quadros cinza` switch picks which ones the pointer moves. While a card or a box is dragged or resized, pink alignment guides (`alignmentGuides`, drawn straight in the DOM by `paintGuides`) mark every line its edges or center sit on: the sheet edges and center, the margins, the cut line and the other items' edges and centers, the same pairs it snaps to; Alt hides them. The gray boxes' table has a `Radius` column: the corner radius the photos are clipped to on the print, live on the box. While the boxes are being edited they show light gray with a solid white edge, so they stand out on any template. Each card's number always stands upright, whatever the card's angle (the camera stands vertical, so the person does too). The history lives in the editor only (up to 100 steps) and is not saved. The operator window has no menu (`removeMenu`): with Electron's default menu, releasing Alt would reveal the menu bar and shift the editor in the middle of a gesture.

The editor is a full-window dialog over the home page (the form underneath keeps its state). It opens after a template is accepted and from `Editar posições das fotos`. With an event open the home page is not rendered, so the editor is unreachable; main also refuses `layout:save` while the session is open.

## 8. Round framing

This is not the slot editor. With the party open, the slot stays still. The gesture on the laptop preview moves the photo inside it: dragging moves, the wheel zooms, a small handle (ink color, not the editor's red) rotates the photo. Each slot's tap area is its fixed box (§6), the same rectangle its photo is clipped to, never the card, and the selected slot's handle sits inside that box at the bottom middle, drawn above every tap area, so it is never covered by a neighbor or pushed off the sheet. Each slot of the round has its own pan, zoom and rotation, including when two slots use the same capture.

Framing is `{ zoom 1..3, panX -1..1, panY -1..1, rotation -180..180 }` per slot id, kept in the round (`framings` in `session:state`, absent means the default) and sent with `session:set-framing`. Main accepts it only for a slot whose photo is taken and only until the montage is written (capturing, review, or a failed save); `Nova rodada` and `Cancelar` reset it. The gesture math is pure, in `src/shared/layout/framing.ts`: a drag is read in the photo's own axes (slot angle plus framing rotation) and turned into pan using the 1920×1080 capture stood upright as the assumed photo size, so the photo follows the pointer; the wheel zooms by `exp(-deltaY / 500)`; the handle turns by the angle swept around the slot center and snaps to 0° within 3° (Alt turns that off). The laptop also offers `Aproximar`, `Afastar`, `Girar para a esquerda`, `Girar para a direita` (5° steps) and `Restaurar enquadramento`. The TV print screen runs the same editor on its sheet preview (`useFramingEditor(session, 'tv')`) while the round can still be framed: tap a photo, drag it, pinch two fingers on it to zoom and twist them to turn it (`pinchFraming`: distance ratio, swept angle with the 3° snap to 0°, midpoint drag), or use the white handle and five 96 px glass buttons that zoom, turn and reset it. Fingers that land on the photos (`data-close-hold-ignore`) do not count for the two-finger close hold (§3), so a pinch that pauses never closes the TV; two fingers held anywhere else still do. A window's local draft for a slot is dropped once main sends a new framing for it, so a change made on the other window shows on both.

Unlike the slot editor, framing does go to main during the gesture, because the TV print preview must follow it, but the laptop does not wait for it: the framing editor fetches the round's captures with `session:get-photo` and draws each filled slot's photo itself, inside a box at the slot's fixed gray box that clips to it and its rounded corners (`overflow: hidden`, the hard mask), planned on the box with `photoInBox` like the montage (one photo, no underlay), so a drag follows the pointer in the same frame. The pixel size of each capture is read from its decoded bitmap before `close()`, which zeroes it; a 0×0 size made the plan blow the photo up into a shifted crop or a solid block. The placement comes from the same `planSlot` the composer runs, turned into one rigid move by `photoPlacement` and into CSS by `photoPlacementCss` (`src/shared/layout/geometry.ts`), and a unit test checks that the CSS transform and the composer agree; the composed montage is clipped to the same fixed box (step 5 above), so the photo is never drawn outside its gray box on the laptop, the TV or the print. Zoom never goes below `cover` and the pan stays inside the slack, so no black shows inside the slot. The laptop sends `session:set-framing` at most once every 200 ms and with at most one in flight, only the latest framing per slot waits, and the pointer release (or a button) sends at once; main composes one preview for a burst (a queued preview job reads the round when it starts). Nothing is written to disk until `Imprimir`.

## 9. Persistence

| Data | Location |
| --- | --- |
| Both layouts, both templates, webcam values, the controls the camera last advertised, the laptop zoom and the photo-download settings (§17) | `app.getPath('userData')/config.json` |
| Each mode's template file (`two-strips.png` or `.jpg`, `one-strip.…`) | `app.getPath('userData')/templates/` |
| JPG montage | `app.getPath('desktop')/<event name>/HH-mm-ss.jpg` |
| Auto-update log (§11) | `app.getPath('userData')/logs/updater.log` |
| DS-RX1 print log (§10): each print sent and the helper's stderr | `app.getPath('userData')/logs/print.log` |
| PowerShell print helper, rewritten on each launch | `app.getPath('userData')/helpers/dnp-helper.ps1` |

The folder name goes through a pure function: trim, reject empty, reject the characters `\ / : * ? " < > |`, reject reserved Windows names, reject a trailing dot or space. The test lists these cases.

File time: local time, 24 h, `HH-mm-ss.jpg`. A collision in the same second appends `-2`, `-3`, a pure function over the list of existing names.

The round (three JPEGs and the framings) lives in main's memory. There is no draft. Closing the process before `Imprimir` loses the round.

The JSON is read with Zod. A missing or invalid file falls back to the two PRD seeds and an empty webcam, without breaking startup. An invalid layout does not erase the other.

## 10. Printing

Only `src/main/print/` knows the driver, dialog or simulation. React asks for `printer:status` and `session:print`.

```ts
type PrintMode = 'two-strips' | 'one-strip'

type PrinterStatus =
  | { kind: 'ready' }
  | { kind: 'offline' }        // powered off, unplugged, or "use printer offline"
  | { kind: 'no-paper' }
  | { kind: 'no-ribbon' }
  | { kind: 'paused' }         // the Windows queue paused by hand
  | { kind: 'error'; detail: string }   // jam, door open, generic error flag…
  | { kind: 'not-found' }      // no queue whose name contains DS-RX1
  | { kind: 'unknown'; detail: string } // the state could not be read

type PrintTicket = {
  jpegPath: string
  copies: number
  mode: PrintMode
  cut: boolean
}

type PrintResult =
  | { ok: true }
  | {
      ok: false
      reason: 'offline' | 'no-paper' | 'no-ribbon' | 'paused' | 'printer-error' | 'not-found'
        | 'cut-unavailable' | 'unreported' | 'failed'
      detail: string
    }
```

`PrinterStatus` lives in `src/shared/ipc/schemas.ts`, because `printer:status` carries it. The round phase `printing` carries the real job step: `saving` while the montage is composed and written, `sending` while the printer has the ticket (`PRINT_STEPS`); a reprint goes straight to `sending`. The TV print animation reads only that (DESIGN §14, Print progress). The session adds `save-failed` (the JPG could not be written) to the failure reasons in the round phase.

Two implementations of the same interface:

- `SimulatedPrinter`, used with `FOTOMAGICA_PRINTER=simulated`. Copies the JPEG to `userData/simulated-prints/` and writes the ticket as JSON. `FOTOMAGICA_PRINTER_STATUS` forces `ready`, `offline`, `no-paper` or `no-ribbon`. `FOTOMAGICA_PRINTER_CUT=unsupported` returns `cut-unavailable`. Under E2E, the test hook `__fotomagicaE2E.setPrinter` changes both at runtime, so a spec can put the paper back and tap `Tentar novamente`; its `delayMs` (0 by default, no variable) holds an accepted print, so a spec can watch the job in flight
- `WindowsDnpPrinter`, the only one that talks to the spooler, described below

### The Windows printer

Real printing is silent, with no Windows dialog and no "printing page" window. Paper 6.00" × 4.00" (152 × 102 mm), 300 DPI, Portrait orientation, same as figure 10. The bitmap is not rotated again.

**Printer screen** (home page, `Impressora` · `Configurar`, `PrinterSettingsCard`). The operator chooses the 2" cut per mode (default: on in 2 tiras, off in 1 tira) and whether the app puts the queue's Windows printing preferences back after each print (default: on, so other programs on the laptop keep printing as before). Both are saved in `config.json` (`printer`, `printer:save-settings`) and read at every print (`withPrinterSettings`). `Ler impressora` (`printer:inspect`, also on opening the panel) shows the queue and the paper, orientation and cut its saved preferences select, in the driver's own words; it prints nothing and changes nothing (helper action `preferences`). The page is still never rotated or stretched.

The 2" cut is the flag the driver shows as `2inch cut`: `Disable` or `Enable (Printer V.1.10 or later)`. It is a private driver setting, not a standard DEVMODE field. That rules out Electron's `webContents.print({ silent: true, deviceName })`: it can choose the queue, the paper and the orientation, but not a private driver option. The app therefore prints through the Windows **Print Schema**, where the driver publishes every option, private ones included:

1. Main keeps one **Windows PowerShell 5.1** process alive (`src/main/print/dnp/dnp-helper.ps1`, bundled with Vite `?raw`, written to `userData/helpers/` at the first request and started with `-EncodedCommand`, which the execution policy does not block). PowerShell 5.1 and .NET Framework's `System.Printing` ship with Windows 10 and 11: nothing is installed, nothing needs the network, nothing is compiled at runtime. Requests and answers are one JSON line each (`dnp/protocol.ts`), in ASCII, so an accented event folder survives any console code page. A request that times out kills the helper; the next one starts a new one
2. `list`: every local queue with its `PRINTER_STATUS` bits and the "use printer offline" switch. Main picks the first queue whose name contains `DS-RX1` (`dnp/spooler.ts`)
3. `capabilities`: the queue's PrintCapabilities as features and options. Main chooses, in tested TypeScript (`dnp/capabilities.ts`): the cut feature (named like `2inch cut`, or else the single private feature mentioning "cut"), its `Enable…` or `Disable` option, the `PageMediaSize` option within 5 mm of 6×4 (by size, not name), `psk:Portrait`, and the 300×300 `PageResolution` option when the driver names one. Cached until a print fails
4. `print`: the helper merges those options into the queue's user ticket with `MergeAndValidatePrintTicket`, then reads back the validated ticket. If the driver changed the cut, the paper or the orientation while resolving conflicts, nothing is spooled and the answer says which. Otherwise it saves that ticket as the queue's printing preferences for this Windows user (`UserPrintTicket` + `Commit`, the same as picking the options in the driver dialog) and prints the JPG with `System.Drawing.Printing` on those preferences. A DEVMODE handed to `System.Drawing` (`SetHdevmode`) reached the DS-RX1 without the cut and the sheet came out whole, so that path is only the fallback when Windows refuses to save the preferences. The paper is the wide `PC (6x4)`, never the tall `PR (4x6)` of the same size nor an `x 2` split (`chooseMedia`). Printing uses `System.Drawing.Printing`: `StandardPrintController`, one page per copy in a single job, the image covering the page from the physical corner. If the page the driver gives is the other way round from the 1844×1240 bitmap, it stops instead of rotating or stretching

- In `two-strips` main requests `Enable` and composes the five slots over that mode's template. If the driver does not offer or does not keep the cut on, the result is `cut-unavailable` and the UI does not treat the sheet as printed.
- In `one-strip` main requests `Disable` and composes the three slots over that mode's template, filling the 1844×1240 sheet. There is no blank half and no 6×2 paper. If the driver does not offer or does not keep the cut off, the result is also `cut-unavailable`: the sheet must not come out cut by mistake.

![Figure 11 — 2inch cut in the DS-RX1 driver](assets/briefing/image2.png)

Before spooling, main reads the status. Offline, no paper, no ribbon, paused, an error flag or no DS-RX1 queue stop the print with that reason, so the sheet does not sit in the Windows queue. `unknown` goes ahead. If spooling fails, main reads the status again: a flag that now explains it becomes the reason, and no flag becomes `unreported` ("the driver did not report"). The driver's own words travel as `detail`, shown on the laptop as `Detalhe técnico: …` and never on the TV.

Limits, which the owner checks on the device:

- "Printed" means the job was accepted by the spooler. The app does not follow the job to the end of the sheet. A sheet that fails after spooling shows in the printer line (polled) and is fixed with `Imprimir novamente`
- Paper and ribbon only show if the DS-RX1 driver sets the spooler flags. `NO_TONER` is read as out of ribbon, because it is the spooler's only consumable flag. If the driver sets none of them, the line says `Impressora pronta` while the spooler reports no error; the PRD's "the driver did not report" applies when a print fails with no flag
- The cut is found by its name in the driver. A driver version that names it differently, or exposes two cut settings, gives `cut-unavailable` rather than a guess

Status, from the spooler, polled every 5 s (every 250 ms for the simulation) and after every print, pushed with `printer:status-changed`:

| State | Spooler | Message |
| --- | --- | --- |
| offline / powered off | `OFFLINE`, `NOT_AVAILABLE`, work offline | Impressora desligada |
| out of paper | `PAPER_OUT` | Impressora sem papel |
| out of ribbon | `NO_TONER` | Impressora sem ribbon |
| queue paused | `PAUSED` | A fila da impressora está pausada no Windows |
| other error | `PAPER_JAM`, `DOOR_OPEN`, `ERROR`… | A impressora informou um erro |
| no DS-RX1 queue | | Impressora DS-RX1 não encontrada |
| could not read / spooler unknown | `SERVER_UNKNOWN`, helper failure | O driver não informou papel nem ribbon |
| no flag | | Impressora pronta |

A failed send with no flag reads `Não foi possível imprimir. O driver não informou papel nem ribbon`. The laptop shows the printer line during the event. The TV print screen shows the state in the amber banner on top when the printer is not ready, before anyone taps `Imprimir`. The laptop header also shows a red alert while the printer or the camera has a problem.

Other options visible in the driver (border, glossy overcoat, print re-try, page layout) are not changed by this app.

Order of `Imprimir`: compose, write the JPG to the event folder, then send. If sending fails, the file stays and the round remains on the print screen with `Tentar novamente`, which resends that same file. If the write fails, there is no printing and the screen does not announce success.

Copies: the ticket carries 1 to 10, a ceiling approved by the owner. Each copy is one 6×4 sheet. In `two-strips` the blade splits the sheet. In `one-strip` the sheet comes out whole, with the three photos.

## 11. Update and signing

electron-updater with the GitHub provider, on the repository `ovinidev/PhotoMagic` (`publish` in `electron-builder.yml`, written into the installed app as `resources/app-update.yml`). `src/main/updater/` owns it:

- **When.** Once, at startup, after the laptop window opens. The pure `shouldCheckForUpdates` (`updater/policy.ts`, unit-tested) allows it only in an installed build (`app.isPackaged`), never under E2E, never with an event in progress, and only when `net.isOnline()` says there is a network. The check is never awaited, so startup never waits on it.
- **Download.** In the background (`autoDownload`). It does not occupy the TV and does not stop an event that starts meanwhile.
- **Install.** Once a version is downloaded and no event is open, the app restarts itself to install it: after 3 s it calls `quitAndInstall(true, true)` (silent NSIS, then the app opens again by itself; client, 2026-11-28). With an event open it waits: the event's end (`session` back to idle) triggers the same restart (`installIfIdle`, `shouldRestartToInstall`). It never asks, and a quit before that still installs it (`autoInstallOnAppQuit`). So an update never interrupts an event.
- **Failures.** A network error, a missing release or a dropped download is ignored by the operator UI: the status goes back to `idle` and the app keeps working. Every updater message and error is appended to `userData/logs/updater.log` (`updater/log.ts`), never to the event folder; writing the log never throws.
- **Laptop status.** `update:status` carries `UpdateStatus` (pure reducer `nextUpdateStatus`). The laptop header, next to the version, shows nothing when idle, `Baixando atualização <versão> (<n>%)` while downloading, `Atualização <versão> pronta: o app reinicia sozinho para instalar quando nenhum evento estiver aberto` while it waits for an event to end, and `Atualização <versão>: reiniciando para instalar…` in the 3 s before the restart. The TV shows nothing.

The published installer is named `FotoMagica-Setup.exe`, for the stable address:

`https://github.com/ovinidev/PhotoMagic/releases/latest/download/FotoMagica-Setup.exe`

Signing, in the Windows job, only applies if the secrets are filled in:

- `CSC_LINK`: `.pfx` certificate in base64
- `CSC_KEY_PASSWORD`

`CSC_IDENTITY_AUTO_DISCOVERY` stays `false`. The step exports `CSC_LINK` and `CSC_KEY_PASSWORD` only when the secret is non-empty. Without them electron-builder produces the installer unsigned and the job ends green. The workflow does not store the certificate in the repository.

NSIS: per user and one click (`oneClick: true`, `perMachine: false`), so neither the install nor the silent update on quit asks for administrator rights; it installs into `%LOCALAPPDATA%\Programs\fotomagica`, with desktop and Start menu shortcuts, and keeps `userData` on uninstall. There is no install-directory page: an assisted installer would offer "all users", which elevates. `appId`: `com.fotomagica.desktop`. `productName`: `Foto Mágica`.

Builder icon: `assets/brand/icon.ico`, generated from `assets/brand/icon.png` (symbol on a light background) by `pnpm icon` (`scripts/build-icon.mjs`, sharp) with PNG entries at 16, 32, 48 and 256; a unit test checks the four sizes. The operator window uses `icon.png` as its window icon (title bar and taskbar in dev); the installed exe carries the `.ico`. The TV window has no taskbar entry. The full logo does not go into the small icon, because the text does not survive at 16 px.

## 12. CI and tests

Two workflows implement this contract. `.github/workflows/ci.yml` runs the checks once per pull request, when it is opened or reopened (or by hand with `workflow_dispatch`), and skips PRs that touch only `*.md` or `docs/**`; this keeps GitHub Actions minutes low. Every later push to the PR is checked locally by the Husky `pre-push` hook, which runs the same contract. `.github/workflows/release.yml` runs on push to `main`: the Windows job below re-runs `pnpm typecheck` and `pnpm test` on the merged code, then packages it.

**When a pull request is opened or reopened, and in the `pre-push` hook**

- Node 22, pnpm with a frozen lockfile
- `pnpm typecheck`
- `pnpm lint` (`oxlint --deny-warnings .`)
- `pnpm test:coverage`
- `pnpm exec playwright install --with-deps chromium` when the runner is Linux
- `pnpm test:e2e` with `FOTOMAGICA_E2E=1` and `FOTOMAGICA_PRINTER=simulated`, under `xvfb-run`. Playwright's global setup runs `electron-vite build` first. Each test gets its own `FOTOMAGICA_USER_DATA` and `FOTOMAGICA_DESKTOP` folders (read only under E2E), so E2E never touches the real `userData` or Desktop. `FOTOMAGICA_PRINTER_STATUS` and `FOTOMAGICA_PRINTER_CUT` drive the simulated printer's failures. A full-resolution capture takes 3–4 s under xvfb, so the round specs allow 15 s per photo

The pull-request E2E can run on `ubuntu-latest`: the printer is simulated, the camera is a fixture and the second monitor is injected. What is Windows-specific (DEVMODE, signing, NSIS) stays in the packaging job. The PowerShell helper is not run in CI; it is checked on the DS-RX1 by the owner.

**On push to `main`, an extra job on `windows-latest`**

- `pnpm dist` (electron-builder `--win`)
- Computes the version (`scripts/release/next-version.mjs`): the latest `v<x.y.z>` tag plus one patch, or `package.json` `version` when a PR bumped it above that tag. It is written into the job's copy of `package.json` before `pnpm dist` and never committed back
- Publishes a GitHub Release `v<version>` (installer, blockmap and `latest.yml`, not a draft). If that tag or release already exists, or the run is not on `main`, it builds the artifact only
- One global `release` concurrency group, never cancelled midway
- Signs only with the secrets present, as in section 11

Every push to `main` therefore creates a new release, which electron-updater sees. Because the job never pushes to `main`, it cannot retrigger itself. For a minor or major, bump `package.json` `version` on a branch (`pnpm version <minor|major> --no-git-tag-version`, no tag) and merge it; the steps are in `CLAUDE.md` ("Releasing a version").

### What the tests cover

Pure rules, next to the file, in Vitest:

- monitor choice and runtime placement of the TV window
- camera rotation, mirror and cover fit; preview and still through the same transform
- camera device choice and constraints
- snap, including Alt and angle snap
- folder name and `HH-mm-ss` name
- template size
- `cover` fit with a bar at the top (RF08)
- ticket mapping: `two-strips` requests cut on, `one-strip` requests cut off and composes three slots over the whole sheet
- DS-RX1 queue choice, spooler flags to printer status, the cut / 6×4 / Portrait / 300 DPI choice from PrintCapabilities, the helper line protocol and process bridge, and `WindowsDnpPrinter` against a fake helper (refusals before spooling, cut changed by the driver, spool error with and without a flag)

E2E, in `e2e/`, one spec per flow, on real Electron:

| Spec | Flow |
| --- | --- |
| `create-event.spec.ts` | Name, correct and wrong template, folder |
| `layout-editor.spec.ts` | Editor after import with the five cards, drag with live panel and one write on release, snap and Alt, rotation and resize, numeric edit, the two independent layouts across a relaunch, and the event using its layout |
| `capture-round.spec.ts` | Three photos, counter, timer, cancel, framing one slot on the laptop with the TV preview following |
| `print.spec.ts` | Simulated ticket, copies, status failure, printer line and TV warning, `Tentar novamente` after the paper or the cut is fixed, single file |
| `gallery.spec.ts` | Only the app's montages listed on the TV and the laptop, a new print showing up, fullscreen, reprint from the menu with no new file |
| `share.spec.ts` | Offline download: the two guest QR codes on the TV after `Imprimir` and their link; the laptop event gallery QR, the gallery listing the printed montage, 404 after `Encerrar evento` |
| `resilience.spec.ts` | Webcam disappears mid-round (the spec ends the fake track and then fires `devicechange`), TV keeps responding, the missing photo after reconnecting; TV unplug and replug; no camera; webcam panel with persisted controls in fixture mode and across a restart; ending closes the TV |

A PRD scenario whose screen does not exist yet stays as `test.fixme`, with the requirement id in the title, and becomes a test in the PR that builds the screen. E2E does not point at the DS-RX1 or the MX Brio.

The project uses Husky with a `pre-push` hook that runs oxlint, typecheck, unit tests with coverage (`pnpm test:coverage`), the build (`pnpm build`) and Playwright (`pnpm test:e2e`, reusing that build). Because CI runs only when a PR is opened, this hook is what checks every later push. It lives in `.husky/pre-push`, in the same role as the hook in PilatePay; on Linux without `DISPLAY` or `WAYLAND_DISPLAY` it runs Playwright under `xvfb-run`. While iterating, run only the files or specs you touched, with summarized output (see CLAUDE.md); do not run the full suite yourself. Tail only failures; never paste long test or build logs.

oxlint, minimal configuration: plugins `react`, `typescript` and `import`; category `correctness` as error; React hooks rule as error; ignore `dist`, `out`, `release`, `coverage`, `playwright-report`. `no-restricted-imports` enforces the folder rules of §13: no feature internals across features, no Electron or Node in the renderer, no React or Electron in `src/shared`, and `renderer/shared` never imports a feature or `app`. No ESLint file alongside.

## 13. Folders

```
src/
  shared/                no React and no Electron
    ipc/                 channel names, Zod schemas and the invoke contract
    layout/              modes, seeds, slot geometry, editor gestures and snap
    capture/             rotation, mirror, cover
    files/               folder name and HH-mm-ss
    round.ts             timer options and copies
    template.ts          template format and size check
    displays.ts          TV monitor choice
    constants.ts         rotation, sheet, margins, copies, TV frame
    runtime.ts           FOTOMAGICA_* environment flags
  main/
    index.ts
    windows/             reads screen and calls the pure displays function
    ipc/                 handlers, one module per area
    session/             round state
    compose/             sharp shell around renderSheet
    print/               types.ts, SimulatedPrinter.ts, WindowsDnpPrinter.ts, monitor.ts
      dnp/               spooler flags, PrintCapabilities choice, helper protocol and bridge, dnp-helper.ps1
    persist/             config.json and the per-mode templates
    updater/             startup check gating (policy.ts), status reducer, updater.log
    gallery/             the event folder's montages by name, thumbnails
  preload/
    index.ts             contextBridge
    fotomagica.d.ts      window.fotomagica type for the renderer
  renderer/
    operator.html
    guest.html
    app/                 laptop routes and TV shell
    features/
      events/            create event, name, mode template, 2 tiras or 1 tira
      layout/            editor and handles
      session/           laptop event screen: montage preview, framing and round controls
      camera/            TV: live view, shutter, timer. Laptop: TV and camera status
      print/             TV print screen, printer status line and hook
      gallery/           TV thumbnail and grid, laptop panel, fullscreen view and reprint menu
      webcam/            constraints panel (TV and laptop), applying the saved values on the TV track
    shared/
      components/ui/     shadcn, used by the laptop
      hooks/             session state, montage preview, object URL
      utils/             cn, TV glass
    test/                Vitest setup for renderer tests
e2e/
docs/
  PRD.md
  DESIGN.md
  assets/briefing/       figures image1.png … image13.png
assets/brand/
  logo.png               transparent lockup
  mark.png               transparent symbol, 1024
  icon.png               symbol on a light background, source of the .ico
  icon.ico               16, 32, 48 and 256, generated by `pnpm icon`
scripts/
  build-icon.mjs         icon.png → icon.ico
```

Rules, the same as PilatePay:

- A feature imports `shared/` and another feature's `index.ts`
- `shared/` does not import a feature or `app/`
- Only the subfolders the feature uses are created (`components/`, `hooks/`, `utils/`, `pages/`)
- The home screen is not a feature: it is a page in `app/` that composes `events` and `layout`
- Main imports types and pure functions from `src/shared/`, never a component
- Alias `@shared` points to `src/shared`. Alias `@brand` points to `assets/brand`, from where the UI imports `logo.png`. Alias `@renderer` points to `src/renderer` and is only used inside the renderer

There is no `supabase/`, no `vercel.json` and no API client. There is no TanStack Query: PilatePay's server state is, here, IPC.

## 14. Visual design

Two surfaces. The laptop is light paper. The TV is the iPhone camera, dark and translucent, over the image. The light-mode requirement applies to the laptop. The TV is not a light form, because the reference in figure 7 is the camera.

### Tokens

They live in `src/renderer/index.css`, as variables, and Tailwind 4 reads them in `@theme`. The laptop ("editorial ivory") overrides the first block under `[data-surface='laptop']`, which `app/operator/main.tsx` sets on the operator window's `<body>`; the TV window never gets it, so the TV keeps the values below and its iPhone camera look does not change.

| Laptop override | Value |
| --- | --- |
| `--bg` / `--bg-raised` | `#F7F4EF` / `#FFFDF9` (ivory paper) |
| `--ink` / `--primary` | `#141414` |
| `--ink-soft` | `#7A756D` |
| `--line` | `#E4DED4` |
| `--ok` | `#141414` (status dots are black; errors stay `--danger`) |
| `--radius-card` / `--radius-field` | 14 px / 10 px |

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#F4F1EB` | Laptop background |
| `--bg-raised` | `#FBF9F6` | Card, panel, field |
| `--ink` | `#1C1917` | Text and primary button |
| `--ink-soft` | `#57534E` | Secondary text |
| `--line` | `#E7E0D6` | Hairline, field border |
| `--primary` | `#1C1917` | Filled button |
| `--primary-ink` | `#FBF9F6` | Filled button text |
| `--danger` | `#9F1239` | Printer error, destructive |
| `--selection` | `#E11D48` | Dashed border and editor handles |
| `--ok` | `#3F6212` | Printer ready |
| `--glass` | `rgba(28, 28, 30, 0.42)` | TV bars |
| `--glass-strong` | `rgba(28, 28, 30, 0.62)` | Adjustments panel over the image |
| `--shutter` | `#FFFFFF` | Capture button |

No purple accent and no PilatePay burgundy. The brand color is the logo's black. The red exists so the editor remains recognizable to people who used the current app, and for errors.

Inter, weights 400, 500 and 600, local files. On the laptop only, titles use a thin serif (`font-display`: Georgia, which ships with Windows, so it works offline with no download): the header's `Foto Mágica`, the event name, `Novo evento` and the editor title. Section and field labels use `eyebrow`: 11 px, weight 600, 0.22 em letter spacing, uppercase, `--ink-soft`. Count and clock numbers use tabular digits. The TV keeps Inter only.

### Laptop

Editorial ivory, for a photo studio that works weddings: no color, ivory paper and black ink. Background `--bg`, cards `--bg-raised`, 1 px `--line` border, 14 px radius on cards and 10 px on fields. Buttons use small spaced capitals (12 px, weight 600, 0.12 em); the primary is black with light text, the secondary is ghost with a `--line` border. The event name field is a single hairline under serif text. The selected mode card is black. The slot colors of the editor (green 1, blue 2, yellow 3) and the red selection stay, because they carry meaning. Visible focus: 2 px `--ink` ring, 2 px offset.

At startup, until main says whether an event is open, the window shows the full logo centered. No branded header, so the logo is not shown twice: on the home screen the update status and the app version sit alone in the top-right corner; during an event a plain top row (no logo, no bar) shows the event name in serif on the left and, on the right, the update status, the version, the camera and printer alerts and `Encerrar evento`; there is no footer, so at 1280×800 no page scrolls vertically. The form's grid columns and the template fieldset have `min-width: 0`, so a long template file name is cut with an ellipsis and the preview and its buttons stay inside the card. The home screen centers the full logo, the name, the mode (2 tiras or 1 tira) and the file for that mode. Maximum width 1280 px: on wide windows (Tailwind `lg`) the form is two columns, the details (name, mode, TV, `Iniciar evento`) on the left and the large sheet preview with the template file on the right; narrower, one column. Text, inputs and buttons are a step larger than the shadcn defaults (16 px labels, 48 px fields), and the app zoom (§3) grows everything with the window.

During an event, wide laptop windows show the montage on the left and the round controls, equipment status, webcam settings and gallery on the right. Narrow windows stack them in the same order.

The editor is the exception to width: the 1844×1240 sheet scales to fit the window, with the numbers panel in a fixed 640 px column on the left (16 px text, 48 px fields): a table with one row per slot, in the same order as the current app (Image, Left, Top, Width, Height, Angle), so all the slots of the layout are visible at once, as in the current app's dialog.

Empty, error and loading states exist on every laptop screen. Empty gallery: "Nenhuma montagem ainda". Template error: the dimensions read and the expected ones. Loading the file: the button shows waiting and does not fire twice.

### TV

Logical frame 1080×1920.

The look follows the iPhone camera app (reference: dark translucent bars, a large white shutter, minimal chrome), scaled up to be read from a distance on a vertical TV.

- The image fills the core, edge to edge, already mirrored
- Top bar: dark translucent strip, 160 px tall, with the adjustments icon (a white line sun, 96 px target) centered where the iPhone has the flash. No grid toggle and no flip-camera icon
- Bottom bar: dark translucent; the white shutter in the center, a 240 px ring (10 px white border) around a 192 px filled white circle. Pressed, the circle shrinks to 86% and dims; during a countdown or a capture it is disabled at half opacity. The 128 px circular thumbnail of the last montage on the left; the timer (`Off`, `5s`, `10s`; `Off` is the default, an instant photo, and stays in English by the owner's choice) as a dark pill of three targets on the right, each at least 64 px, the selected one in iPhone yellow (`#ffd60a`) on a light chip
- `1/3` counter in a dark pill above the shutter, in white, weight 600, 48 px
- Countdown right under the top bar (and so under the webcam), about 300 px tall, with `Olhe para a câmera ↑` in a dark pill below it: the guests pose at a distance and look where the number is
- The capture error and the webcam panel open under the top bar
- The bars are `rgba(0, 0, 0, 0.45)` with `backdrop-filter: blur(24px)`; without blur they fall back to `rgba(0, 0, 0, 0.7)`. Messages and the webcam panel keep the frosted glass (`rgba(28, 28, 30, 0.62)`, fallback `0.72`), opaque enough for the label to stay legible

The TV and laptop grids request thumbnails near the visible area and release the decoded images when they scroll away. Main keeps up to 128 recent thumbnails in memory, checks the original file metadata on each request, and shares any in-flight thumbnail generation between windows.

The webcam panel opens from the adjustments icon as a strong-glass sheet under the top bar, with the same controls as the laptop card. The gallery grid and the fullscreen view are rendered into `document.body`, because the bottom bar's `backdrop-filter` would make `position: fixed` relative to the bar.

The print screen keeps the image of the last preview in the background, darkened. On top, an amber banner (`--warning`, dark ink) when the printer is not ready or the print failed; then the sheet preview (or the print animation) and the download QR codes. All the controls sit in one bottom bar, the same translucent bar as the shutter's, and never move between phases: `Menos`, the quantity and `Mais` on the first row; the main action (white circle) and the secondary one below (`Imprimir`/`Cancelar`, then `Nova rodada`/`Imprimir novamente`, or `Tentar novamente`/`Cancelar` after a failure). Each target is at least 64 px; the drawn circle may be larger. Label under the icon, in white. The operator runs the TV; the guests only watch.

![Figure 9 — Reference: the current app's print screen; the controls now sit in the bottom bar](assets/briefing/image3.png)

### Print progress

After `Imprimir` (or `Imprimir novamente`) the sheet preview becomes the print animation (`PrintJob` in `features/print`): a dark printer body with a paper slot, the montage coming out of the slot, a progress bar and one line of text. It follows only what main reports, never a timer, so it can never announce a print that did not happen. The mapping is `printProgress` (`features/print/utils/printProgress.ts`):

| Round phase | Sheet | Bar | Line |
| --- | --- | --- | --- |
| `printing`, step `saving` (composing and writing the JPG) | inside the printer | 33%, striped | `Preparando sua foto…` |
| `printing`, step `sending` (handed to the printer, waiting for its answer) | part way out | 67%, striped | `Imprimindo…` |
| `printed` | fully out | 100% | `Sua foto está pronta!` |
| `print-failed` | the plain preview and the existing failure copy and `Tentar novamente`; no bar | | |

The stripes only say a stage is running. Each job starts with the sheet back inside the printer. `prefers-reduced-motion`: no slide and no stripes; the sheet appears with a plain fade once printed.

A logo mark, the symbol only, may sit in the corner of the print screen, outside the sheet preview, no taller than 48 px. The capture screen shows the same mark at the same spot (top-right, 48 px), and there it is a second shutter: the 160×160 px corner square around it (`Disparar pela logo`) fires the same shot as the main shutter, disabled with it and while the webcam adjustments panel is open. The countdown and the sheet preview carry no logo.

### Attract screen

When a fresh round (nothing taken yet) sits on the camera screen for 45 s with no touch or key on the TV (`ATTRACT_IDLE_MS`), the TV shows the attract screen over the camera, which keeps running underneath. It lives in `src/renderer/features/attract` and is TV-only presentation: main is not told and the round does not change.

- Background: the event's newest montages, taken from the gallery list (`gallery:list`) and loaded as the 480 px gallery thumbnails, at most 12 (`ATTRACT_PHOTO_LIMIT`). One montage at a time, centered over a blurred copy of itself; every 6 s the next one replaces it at once, with no fade and no zoom. Only the current thumbnail is mounted
- With no montage yet (or while the list loads), the full logo on the light paper. This is not the live image, so the logo rule above does not apply
- Call to action: `Toque para começar` in a dark pill near the bottom, 64 px text, still
- The whole surface is one button. A touch hides it at once and the round goes on exactly as it was. A round with a photo taken and the print screen never show it; leaving the fresh round hides it at once

### Motion

The shutter flashes white for 80 ms (an instant overlay, hidden under `prefers-reduced-motion`). The countdown swaps numbers without bounce. The editor does not animate the slot during the drag: it sticks to the pointer, with snap already applied, and the panel shows that value in the same frame.

The only animation in the app is the TV print animation (Print progress above), the sole CSS keyframes and transitions left in `index.css` (`.print-photo`, `.print-progress`, `.print-led`). Everything else has none: no screen transitions, no fades, no attract crossfade, zoom or pulse, no other keyframes or transitions and no `requestAnimationFrame`-driven motion. Every other state change is instant. `requestAnimationFrame` is reserved for rendering and input handling.

TV screens are decided in one place, `src/renderer/app/guest/GuestApp.tsx` (`guestScreen` in `app/guest/screens.ts`): the camera, and from `review` on the print screen over it. The print screen appears and leaves at once; the camera never unmounts, so the stream does not restart. Changes inside the print screen (`printing`, `printed`, a failure) do not move the screen; the print animation inside it is described in Print progress.

## 15. Logo

The briefing delivered the logo with a solid gray background `(242, 242, 242)`.

| File | What it is |
| --- | --- |
| `docs/assets/briefing/image6.png` | Original, gray background |
| `assets/brand/logo.png` | Lockup with the background removed. The alpha comes from treating the pixel as black ink over 242 |
| `assets/brand/mark.png` | Symbol (M, frame, camera), without the phrase, 1024×1024, transparent |
| `assets/brand/mark-header.png` | The symbol trimmed to its artwork, square, 144×144, built by `pnpm header-mark`; not drawn since the laptop header was removed (the create-event card carries the logo); kept for a future header |
| `assets/brand/icon.png` | The same symbol over `#F4F1EB`, opaque, source of the `.ico` |

The cutout was done on the raster. The thin edges of the frame and the camera hold up on light and dark backgrounds at screen size. At 16 px they clog. When the client has the SVG, it replaces `logo.png` and `mark.png`; `icon.png` is regenerated from the symbol, again over the light background, so that Windows' dark taskbar does not swallow the black stroke.

![Figure 13 — Original](assets/briefing/image6.png)

## 16. Briefing figures used here

All thirteen are in `docs/assets/briefing/`. The ones this design did not repeat stay in the PRD: physical assembly (image7), laptop (image13), numbers panel (image1), current camera (image9), iPhone reference (image5), webcam adjustments (image10) and the settings screen that does not come back (image11).

## 17. Offline photo download

Guests download the round's three photos on their phone over the party's own Wi-Fi. There is no internet at the event and no cloud: the laptop serves the file itself. Off by default.

**Settings** (`share` in `config.json`, `src/shared/share/settings.ts`, Zod): `enabled`, `port` (1024 to 65535, default 8787), `hostOverride` (empty: the hotspot address; an IPv4 only by editing `config.json`, cleared by the next hotspot sync that works) and the Wi-Fi the guests join (`ssid`, `password`, `security` `WPA`/`WEP`/`nopass`, `hidden`). The operator is a layperson (client, 2026-12-04), so no screen shows these fields: the hotspot sync below fills the Wi-Fi and the rest keep their defaults. The laptop home screen has the `Foto no celular` row in the create-event form's left column, under `Iniciar evento` (title, one plain status line, `Configurar`), so the home screen keeps fitting 1280×800 without vertical scroll. The status line is `Funcionando em <Wi-Fi>` only while the server listens (on the hotspot address), `Desligado` when the operator turned it off, `Não está funcionando. Veja em Configurar.` otherwise. `Configurar` opens a dialog portalled to `document.body` (`ShareSettingsCard`; `Fechar`, Escape or a click outside closes it) with only a title, one sentence, the `Mostrar QR code para baixar a foto` switch, the same status (in full: turn the Mobile Hotspot on in the Windows Settings and click `Tentar de novo`; a busy port says another program uses the port), `Tentar de novo` and `Fechar`. No address, port or URL is shown. The switch saves at once (`share:set-enabled`, laptop only; the TV is ignored) and restarts the server; it is never refused, even over an old WPA password in `config.json`, and it clears the hotspot notice. Neither control is disabled while it works (a disabled control would drop the keyboard focus); a click meanwhile is ignored.

**Wi-Fi password.** The sync never saves a hotspot passphrase outside 8 to 63 printable ASCII characters (the WPA passphrase rule). An older `config.json` with a shorter one still loads, and the switch still saves over it. Open (`nopass`) and WEP networks are not supported by the hotspot path (the sync always saves `WPA/WPA2`).

**Windows hotspot.** The SSID and password must match the Windows Mobile Hotspot. The operator is a layperson, so on every app start main does it alone (`syncWindowsHotspot`, `src/main/share/autoHotspot.ts`, client 2026-12-03): without blocking startup it reads the hotspot with `readWindowsHotspot({ start: true })`, which also turns it on when it is off (`StartTetheringAsync`, waited up to 15 s; PowerShell is killed after 30 s), waits up to 20 s for the laptop to get the hotspot address (`192.168.137.1`) and only then, with the hotspot on and its address present, saves its name and passphrase into the share Wi-Fi (`WPA/WPA2`, visible; a saved home-router Wi-Fi is replaced) and turns the share on (`Mostrar QR code`; unless the operator used the switch while the sync ran: the operator's last choice wins), clears a stale `hostOverride`, writing only when something differs (client, 2026-12-03: the operator touches nothing), and restarts the server on that address, also on a later boot when nothing changed, so the TV's QR codes always point at the hotspot. Every settings write (the operator's switch and the sync) runs in the share service's one queue (`setEnabled`, `syncWifi`, with `persist` writing `config.json`), and each saved change bumps `revision` in `share:state`. When it cannot read the hotspot, the hotspot stays off or its address never shows, the saved settings stay untouched (no Wi-Fi saved, the share not turned on) and the share row says it is not working (`hotspotFailed` in `share:state`) until a later sync works. `Tentar de novo` in the dialog runs the same sync on demand (`share:sync-hotspot`, laptop only; it answers the new state) for when the one at start failed; one sync runs at a time, so a click during the start waits for it. On quit, a hotspot this session turned on (the script reports `started`) goes off again (`stopWindowsHotspot`, in `before-quit`); a quit while the start is still running waits for it and then stops it, and the quit waits at most 6 s in all and never fails. One that was already on before the app started stays on. The passphrase is never logged. E2E never touches the real hotspot: no sync at start, and `Tentar de novo` reads `FOTOMAGICA_FAKE_HOTSPOT` (`{"ssid":…,"password":…}`; unset, it fails); the share E2E seeds `config.json` with a loopback address and a test port (`appConfig`). The passphrase is never logged.

**Address.** The server binds only the Windows hotspot address (`192.168.137.1`), or a `hostOverride` set by hand in `config.json`; never another network the laptop is on (a home router). The hotspot can be turned off or on in Windows at any time, so main checks `os.networkInterfaces()` every 3 s (`refreshNetwork`, no PowerShell) and rebinds or stops the server when the address comes or goes. While the address is up and the server is not bound, it retries the bind on each check: Windows shows `192.168.137.1` a few seconds before it lets a server bind to it, at app start and after the hotspot is turned back on. A failed bind is logged once. When the operator turns the hotspot on in Windows after a failed sync, the next check runs one sync (it reads the name and password), so the TV gets the Wi-Fi QR. `Funcionando` needs the server bound and the last sync not failed; otherwise the status says `Não está funcionando`. A sync result is dropped when the operator used the switch while it ran, and `Tentar de novo` always runs a sync of its own after any running one, so it turns sharing on. While it runs the button and the switch show as busy (`aria-disabled`). With no address no QR shows.

**Server** (`src/main/share/`). Plain `node:http`, bound to that one address, never `0.0.0.0`. It answers only `GET`/`HEAD` of five shapes; `parseShareRoute` (`src/shared/share/routes.ts`) refuses any other shape, `..`, encoded slashes, tokens that are not 22 base64url characters and file names that are not `HH-mm-ss.jpg` (with an optional `-2` suffix); everything else is 404. Every response carries `Cache-Control: no-store`, `nosniff`, `no-referrer` and `X-Frame-Options: DENY`; HTML pages have no script and a strict CSP (`default-src 'none'`).

Guests only ever get the round's three photos, each alone, never the montage with the template (client, 2026-11-28). When `Imprimir` saves the montage, `saveMontage` also writes the three raw captures to `<event folder>/Originais/<HH-mm-ss>_1.jpg` … `_3.jpg`; one that cannot be written is logged and never blocks the print. Then, while the sheet prints, `renderFramedPhotos` cuts each capture exactly as its first slot shows it on the montage (the same `photoInBox` plan with that slot's pan, zoom and rotation, the fixed box's crop and aspect, print resolution, square corners, no template) and `saveFramedPhotos` writes them to `<event folder>/Fotos/` under the same names (client, 2026-12-03), each to a `.part` file renamed into place, so no half-written photo is ever served. In 2 tiras a capture fills two slots; its top slot (`Cima N`) is the one cut, so a different framing of `Baixo N` shows only on the sheet. Guests get the framed copy (`guestPhotoPath`) once it is on disk, otherwise the original: a round from before this change, or the second it takes to write them. The originals stay on disk. The montage listing (`gallery:list`, the laptop gallery) is unchanged: only montage names directly in the folder.

- Round, `/p/<token>` (a pt-BR page with the round's photos and their download buttons) and `/p/<token>/foto-N.jpg` (photo N, 1 to 3, framed copy first). The token is 128 random bits and maps, in memory only, to one round's saved originals (`registry.ts`): the server never builds a path from that URL.
- Event gallery, `/e/<token>` (the page), `/e/<token>/t/<HH-mm-ss.jpg>/N` (a 480 px thumbnail of photo N of that round) and `/e/<token>/f/<HH-mm-ss.jpg>/N` (photo N, framed copy first). One random 128-bit token per open event (`eventGallery.ts`): opening the same folder keeps it, another event replaces it, and an app start never reuses an old one. The token names only the open event's folder. The page lists that folder's rounds newest first (`listMontages`, then `listOriginals` for the originals present), each as `Rodada das HH:mm:ss` with its photos, a thumbnail with `Abrir foto N` for the full-size original and a separate `Baixar arquivo` link; a round saved before originals were kept shows nothing. A file from the URL is used only after `resolveOriginalFile` checks the montage name and resolves `Originais/<name>_N.jpg` inside the event folder. The page title is `Fotos da festa <name>` (HTML-escaped); with no photo yet it says `Ainda não há fotos. Volte depois da primeira impressão.` Mobile-friendly, no animation.

**Phone pages.** Both pages use the app's ivory styling with local system fonts. The round page shows the round's full-size photos (framed copies from `Fotos/`, else the originals) in one column on phones and three columns on wider screens, with a `Baixar JPG` button on each card. Its URL and every image and download on it use the same round token. The laptop's separate event gallery groups thumbnails by round and opens the full-size photo with `Abrir foto`. Both pages explain how to touch and hold the photo and save it to Photos on iPhone.

**Lifetime.** Saving the montage at `Imprimir` publishes it and makes its link the round's link. A new round takes the link off the screens (phones that have it can still download until the event ends). The event gallery token is created when the event opens and stays the same through every round. `Encerrar evento` forgets every token, the gallery's included, so old links answer 404. Nothing about the tokens touches the disk.

**TV.** Once the round has a link, the print screen shows two QR codes (`features/share`, the `qrcode` package, drawn as SVG on the device): `1. Conecte-se ao Wi-Fi` with the Wi-Fi join string, then `2. Escaneie para baixar` with `http://<address>:<port>/p/<token>`. Without an SSID only the link QR shows (`1. Escaneie para baixar`). No motion. The Wi-Fi string is `WIFI:T:<sec>;S:<ssid>;P:<pass>;H:true;;` with `\ ; , : "` escaped by a backslash (`src/shared/share/wifi.ts`).

**Laptop.** During an event, while the server runs, the operator window shows a footer under the page (`EventGalleryQr`, outside `<main>` so it never adds a window scroll): the event gallery QR (`Galeria do evento no celular`, `http://<address>:<port>/e/<token>`) and, when an SSID is set, the Wi-Fi join QR beside it (`Wi-Fi da festa`). Both are 96 px. It leaves with `Encerrar evento` and never shows when the server is off or has no address. The guest QR codes on the TV are unchanged.

**Tests.** Unit: route parsing and traversal rejection, token registry, the event gallery token (one per event, replaced by another event, forgotten on close), `resolveEventFile`, Wi-Fi escaping, address choice, the service's state (gallery link given on open, revoked on `Encerrar evento`). Integration: `server.test.ts` starts the server on `127.0.0.1` and fetches the round page and JPEG, the gallery page (only that event's montages, HTML-escaped name), thumbnails and files, refused URLs (other event's files, the parent folder, `..` and encoded slashes, non-montage names, unknown tokens) and 404 after the event ends. E2E: `share.spec.ts` covers the TV QR codes and the laptop gallery QR (gallery empty, then listing the printed montage, same link across rounds, 404 after `Encerrar evento`); `laptop-layout.spec.ts` checks the home with sharing on keeps no scroll at 1280×800 and the footer stays pinned in the window. Setup on Windows (hotspot, firewall prompt, router fallback) is in [HARDWARE-TEST.md](HARDWARE-TEST.md) §5.
