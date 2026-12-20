# Hardware test checklist (DS-RX1, MX Brio, vertical touch TV)

For Vinicius, on the Windows 10/11 notebook. CI never runs the PowerShell print helper, the real webcam or a second monitor (DESIGN §12), so this is the first check on the real devices. Every path and setting below comes from the code; the source file is given next to each one.

`%APPDATA%\Foto Mágica` below is the app's `userData` (`app.getPath('userData')`, `productName: Foto Mágica` in `electron-builder.yml`).

## 1. Prerequisites

### Printer (DNP DS-RX1)

- Install the DNP DS-RX1 Windows driver and confirm a test page prints from Windows.
- **Queue name:** the app uses the **first Windows printer whose name contains `DS-RX1`** (any case) and nothing else. There is no printer setting in the app (`src/main/print/dnp/spooler.ts`). Keep the default driver name (for example `DS-RX1`) and do not install two DS-RX1 queues.
- **Paper:** 6×4" (152.4 × 101.6 mm) media and ribbon loaded. The app chooses the driver's `PageMediaSize` within 5 mm of 6×4, by size and not by name, and refuses to print if there is none (`src/main/print/dnp/capabilities.ts`). Do not load 6×8 or 6×2.
- **2" cut:** set `2inch cut` to `Enable` in the driver's Printing Preferences. The app does not change it.
- The app also asks for **Portrait** (required) and **300×300 DPI** (only if the driver offers it). It does not change border, overcoat, retry or page layout. Leave those at their driver defaults.
- Windows PowerShell 5.1 (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`) must exist. It ships with Windows 10/11, so nothing needs installing (`src/main/print/dnp/protocol.ts`).
- The Windows queue must not be paused or set to "Use printer offline".

### Camera (Logitech MX Brio)

- Plug it in before starting the app. The app opens the camera whose label contains `MX Brio`, otherwise the first camera (`src/shared/capture/camera.ts`). It asks for 1920×1080 at 30 fps, no audio.
- Mount it **horizontally** on top of the TV. The app rotates the image 90° and mirrors it in software (`CAMERA_ROTATION_DEG = 90`, `src/shared/constants.ts`). Do not rotate it in the Logitech software.
- Close Logi Tune, Zoom, Teams and any other app using the camera.

### TV

- Samsung TV connected as a **second display, in portrait (1080×1920)**, Windows display mode "Extend". The app picks the non-primary portrait monitor closest to 9:16, or the TV when it is the only monitor (laptop lid closed; set "When I close the lid" to "Do nothing" in Windows, or the notebook sleeps); the monitor index is never hardcoded (`src/shared/displays.ts`). The notebook screen stays primary.
- Touch: in Windows "Tablet PC Settings" → "Setup", map touch input to the TV.

### Template

- Have one 1844×1240 px PNG or JPG background. Any other size is refused.

## 2. Install

1. Download `https://github.com/ovinidev/PhotoMagic/releases/latest/download/FotoMagica-Setup.exe`.
2. Run it. It installs per user, without admin rights, into `%LOCALAPPDATA%\Programs\fotomagica`, with a desktop and Start menu shortcut `Foto Mágica` (`electron-builder.yml`). If SmartScreen warns (the installer may be unsigned), choose "More info" → "Run anyway".
3. Start `Foto Mágica`. Note the version shown in the laptop header.

## 3. Checks

Write down pass or fail, and what you saw, for each one.

| # | Do | Expected |
| --- | --- | --- |
| 1 | Start the app with the TV connected | Laptop window opens on the notebook. No TV window yet (the TV opens only with an event) |
| 2 | Create an event, `Teste 1`, import the template, `Iniciar evento` | TV goes full screen on the TV, live image upright and mirrored like a mirror. Laptop camera line `Câmera ao vivo`. Folder `Desktop\Teste 1` exists |
| 3 | Laptop printer line, with the printer on, paper and ribbon in | `Impressora pronta` |
| 4 | Take a round from the TV (3 photos) | Countdown and three photos. The montage preview matches what people saw (no extra rotation, same mirroring) |
| 5 | `Imprimir`, 1 copy | Prints silently, with no Windows dialog. 6×4 sheet, **cut in two 2" strips**, the cut falling between the strips (cut line y = 620, still to confirm on a sheet). `Desktop\Teste 1\HH-mm-ss.jpg` exists |
| 6 | Compare the print with the JPG | Same orientation, no stretching, nothing cropped at the edges, no white border from the app |
| 7 | `Imprimir novamente` with 3 copies (`Mais`) | Three sheets in one job, all cut. The status line does not go to an error while printing (fixed on this branch, see [REVIEW.md](REVIEW.md) §1) |
| 8 | Turn the printer off, wait about 5 s | Line `Impressora desligada`. The TV keeps responding. Turn it on: back to `Impressora pronta` |
| 9 | Open the paper door or remove the paper, then `Imprimir` | Note the message. `Impressora sem papel` if the driver reports it; otherwise `Não foi possível imprimir. O driver não informou papel nem ribbon`. Copy any `Detalhe técnico: …` text |
| 10 | Pause the queue in Windows, then `Imprimir` | `A fila da impressora está pausada no Windows`, nothing stuck in the queue. Resume it |
| 11 | Unplug the MX Brio mid-round, plug it back | The round stays. The TV still responds to touch |
| 12 | Unplug the TV HDMI mid-event, plug it back | Laptop says the TV was disconnected. The TV window comes back on the TV by itself, round kept |
| 12b | In Windows, set closing the lid to `Do nothing` (plugged in). Close the lid mid-event, open it, then close it again, reopen the app with the lid closed and start an event from the TV | The camera stays on the TV in front, round kept. With the lid closed the app opens on the TV and `Iniciar evento` opens the camera there |
| 13 | Hold two fingers still on the TV for 2 s, outside the sheet preview (fingers on the photos are a pinch and never close the TV) | Hint `Continue segurando com dois dedos para fechar a tela`, then the TV window hides. Laptop `Tela da TV fechada` → `Abrir TV` brings it back |
| 13b | During a round, tap the small mark at the top right of the camera screen; then, on the TV print screen, pinch, twist and drag one photo with two fingers | The mark takes the photo like the white shutter (not while the webcam panel is open). The photo zooms, turns and moves in its box, the laptop preview follows, the TV does not close |
| 14 | Delete `Desktop\Teste 1` during the event, then print a round | Printed, and the folder is recreated with the JPG (fixed on this branch, [REVIEW.md](REVIEW.md) §2) |
| 15 | With Wi-Fi on and no event, restart the app | Starts normally. If a newer release exists, the header shows `Baixando atualização …`, then `Atualização …: reiniciando para instalar…`; the app closes, installs and opens again by itself on the new version |
| 16 | With Wi-Fi off, restart the app | Starts without waiting. No error on screen |

## 4. What to send back

Zip these and send them with the filled-in table and a phone photo of each printed sheet (checks 5, 7):

| File | Path | What it has |
| --- | --- | --- |
| Print log | `%APPDATA%\Foto Mágica\logs\print.log` | Each print sent (queue, copies, page size from the driver) and all PowerShell helper errors (`src/main/print/index.ts`) |
| Update log | `%APPDATA%\Foto Mágica\logs\updater.log` | Auto-update messages and errors (`src/main/updater/log.ts`) |
| Settings | `%APPDATA%\Foto Mágica\config.json` | Layouts, which templates were imported, webcam values and the controls the camera reported, laptop zoom (`src/main/persist/config.ts`) |
| Templates | `%APPDATA%\Foto Mágica\templates\` | The imported backgrounds (`two-strips.png`/`.jpg`) |
| Montages | `Desktop\Teste 1\*.jpg` | The saved sheets, to compare with the prints |

Also send:

- The exact printer name as Windows lists it, and the driver version (Printer properties → Advanced).
- A screenshot of the driver's Printing Preferences → Advanced tab, showing `2inch cut` and the paper size list.
- The output of this command in Windows PowerShell, which lists the queues the app sees:
  `Get-Printer | Select-Object Name, DriverName, PrinterStatus | Format-Table -AutoSize`

`%APPDATA%\Foto Mágica\helpers\dnp-helper.ps1` is the print helper the app writes on each launch. It does not need to be sent.

## 5. Photo on the phone over local Wi-Fi (no internet)

Guests scan two QR codes on the TV print screen: first they join the party Wi-Fi, then they open the photo link the notebook serves itself (DESIGN §17). During the event the laptop also shows, at the bottom, the event gallery QR (every montage of this event) and the Wi-Fi QR beside it. Nothing goes to the internet. Settings are in the `Foto no celular` card on the laptop home screen and saved as `share` in `config.json` (`src/shared/share/settings.ts`).

### Option A: Windows Mobile Hotspot

1. Settings → Network & Internet → Mobile hotspot. Set **Network name** and **Network password** (Edit), band 2.4 GHz for older phones, and turn it **On**. The notebook gets `192.168.137.1` on that network.
2. Open the app. On start it turns the hotspot on, saves its name and password and turns `Foto no celular` on by itself. The home row must say `Funcionando em <hotspot name>`. If it says `Não está funcionando`, turn the hotspot on in Windows, then `Configurar` → `Tentar de novo`.
3. **Firewall rule (Public + Private).** Windows Mobile Hotspot's adapter is classified as **Public** by default, so Windows Defender Firewall blocks phones on port 8787 unless an inbound rule allows `Public` (and no explicit Block rule exists for `Foto Mágica.exe`). The app checks this on startup and shows `Configurar` → `Liberar no Firewall`, which adds the `Private,Public` rule and removes any conflicting Block rule for `Foto Mágica.exe` via a single UAC prompt. Or run in an admin PowerShell:
   `New-NetFirewallRule -DisplayName "Foto Magica photo" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Private,Public`

**Hotspot will not turn on without internet.** Windows Mobile Hotspot usually wants a connection to share and greys out or fails with none. Workarounds:

- **Loopback adapter:** in Device Manager → Action → Add legacy hardware → Network adapters → Microsoft → **Microsoft KM-TEST Loopback Adapter**. Then pick it under "Share my internet connection from". Windows treats it as a connection and the hotspot starts. This varies with the Windows build.
- **Hosted network**, if the Wi-Fi card supports it: run `netsh wlan show drivers` and look for `Hosted network supported : Yes`. Then, in an admin prompt:
  `netsh wlan set hostednetwork mode=allow ssid=FotoMagica key=<password>` and `netsh wlan start hostednetwork`.
  Most modern Wi-Fi drivers say `No`. The address is then usually `192.168.137.1` only after enabling Internet Connection Sharing on it, so check it with `ipconfig` and, if needed, set it as `share.hostOverride` in `config.json` with the app closed.

### Option B (reliable fallback): a standalone Wi-Fi router

A cheap travel router works with no internet uplink. Its DHCP is enough.

1. Power the router, set its SSID and WPA2 password, and leave the WAN port empty.
2. Connect the notebook to it by Wi-Fi or Ethernet. Ignore "No internet".
3. Find the notebook's address: `ipconfig` in a prompt, under the adapter connected to the router, `IPv4 Address` (for example `192.168.0.105`). The app binds only the Windows hotspot by itself, so set this address as `share.hostOverride` in `config.json` (app closed). In the router's admin page, reserve that address for the notebook (DHCP reservation) so it does not change between events.
4. The app has no Wi-Fi fields: with the app closed, put the router's SSID and password in `share.wifi` and `"enabled": true` in `config.json`. The guests' QR codes then work on the router, but the home row says `Não está funcionando`: every app start still tries the Windows hotspot, and that attempt fails. If the hotspot does turn on, its name and password replace these settings and the laptop address is cleared, so the app goes back to the hotspot (a choice for a layperson operator). Router sharing is a technician's fallback, not an operator feature.
5. Mark the network Private and allow the firewall prompt as in Option A.

### Checks

| # | Check | Expected |
| --- | --- | --- |
| P1 | Open the app with the hotspot available | `Funcionando em <hotspot name>` on the home row |
| P2 | Print a round | The TV shows `1. Conecte-se ao Wi-Fi` and `2. Escaneie para baixar` with two QR codes |
| P3 | Scan the first QR with an iPhone and an Android phone | The phone joins the Wi-Fi without typing the password |
| P4 | Scan the second QR on an iPhone, then touch and hold an original | `Fotos da rodada` shows only that round's originals and the save instructions. Use the image menu to save to Photos and check that the original appears in the app |
| P5 | `Nova rodada` | The QR codes leave the TV. The old link still opens on the phone |
| P6 | `Encerrar evento`, then reload the page on the phone | `Não encontrado` |
| P7 | Turn the hotspot off in Windows and click `Configurar` → `Tentar de novo` | It turns the hotspot back on and says `Funcionando em <hotspot name>`; if Windows refuses, it says to turn the Mobile Hotspot on and click `Tentar de novo` |
| P7b | With sharing working, turn the hotspot off in Windows and wait | The row says `Não está funcionando`, then `Funcionando em <hotspot name>` again within about 40 s, with no click: the app turns the hotspot back on |
| P7d | With sharing working, leave it 15 minutes with no phone connected, then scan both QR codes | The hotspot is still on and both QR codes work |
| P7c | Close the app, turn the hotspot off, open the app | The app turns the hotspot on and the row reaches `Funcionando em <hotspot name>` |
| P8 | With an event open, look at the bottom of the laptop | `Galeria do evento no celular` and `Wi-Fi da festa` QR codes, fully visible at 1280×800 |
| P9 | Scan the gallery QR after two prints and tap `Abrir foto` | `Fotos da festa <name>` lists the available originals by round. The link opens the full-size original. On iPhone, touch and hold it to save it to Photos. `Baixar arquivo` downloads the JPEG |
| P10 | `Encerrar evento`, then reload the gallery on the phone | `Não encontrado`; a new event shows a different gallery QR |

If phones join but the page never loads, the cause is almost always the firewall (Public profile) or a wrong address. Check `ipconfig` and the status line.
