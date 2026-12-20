# SANCTUARY OS — Multiverse Evacuation Command

A full-stack multiverse evacuation simulator with an original seven-hero roster, a black-space Director command dashboard, standalone civilian and hero mobile-first web apps, two Expo apps, a live Three.js operations view, and local radio-briefing generation with optional Microsoft Edge neural speech.

## Original hero roster

| ID | Hero | Role | Portrait | Voice profile |
|---|---|---|---|---|
| `tariq_zayn` | Magister Tariq Zayn | Dimensional Strategist & Rift Specialist | `tariq_zayn.png` | Male · en-US Christopher |
| `elena_reyes` | Captain Elena Reyes | Tactical Field Commander | `elena_reyes.png` | Female · en-US-AriaNeural |
| `nadia_volkov` | Nadia Volkov | Covert Intel & Stealth Operative | `nadia_volkov.png` | Female · en-US Michelle |
| `sora_takahashi` | Sora Takahashi | Urban Tech-Scout & Recon | `sora_takahashi.png` | Male · en-US-AndrewNeural |
| `marcus_hale` | Director Marcus Hale | Command Director | `marcus_hale.png` | Male · en-US Roger |
| `julian_mercer` | Julian Mercer (Callsign: Aegis) | Tech-Armor Engineer | `julian_mercer.png` | Male · en-US-BrianNeural |
| `kaelen_voss` | Commander Kaelen Voss | Storm & Breach Warrior | `kaelen_voss.png` | Male · en-AU William Multilingual |

The canonical roster and voice configuration live in `backend/app/services/hero_config.py`. Voice resolution checks the live Edge voice catalogue and enforces the configured gender; a fallback is only selected from the same gender. To extend the roster, add a hero to the canonical configuration and add the matching portrait.

## Project layout

- `backend/` — FastAPI, SQLite event persistence, multiverse graph, route planner, hero assessment, briefing formatter and Edge TTS cache.
- `web/` — React + TypeScript + Vite Director dashboard, Three.js multiverse viewer, standalone `/civilian` and `/hero` pages, inbuilt Comms strip.
- `mobile-civilian/` — Expo civilian SOS application.
- `mobile-hero/` — Expo hero field application.
- `shared/` — shared theme tokens.
- `scripts/verify_project.py` — backend and repository integrity checks.

## Hero portraits

Place the seven PNG files in **`web/public/heroes/`**:

```text
web/public/heroes/
  tariq_zayn.png       (1:1 square)
  elena_reyes.png      (1:1 square)
  nadia_volkov.png     (1:1 square)
  sora_takahashi.png   (1:1 square)
  marcus_hale.png      (16:9 widescreen)
  julian_mercer.png    (16:9 widescreen)
  kaelen_voss.png      (16:9 widescreen)
```

The web client serves them at `/heroes/<filename>.png`; FastAPI mounts the same canonical directory at both `/heroes/<filename>.png` and `/assets/heroes/<filename>.png` for Expo Go phones. Circular avatars use `object-fit: cover` and `object-position: center 20%`. Missing images display the hero's initials in a holographic fallback badge.

## Run on Windows — PowerShell

Open **Terminal 1** at the repository root. These commands deliberately invoke the virtual-environment Python executable directly, so PowerShell script-execution policy does not need to be changed and `Activate.ps1` is not required:

```powershell
cd .\backend
py -3 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:SANCTUARY_UNIVERSES = "100"
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Open **Terminal 2** at the repository root:

```powershell
cd .\web
npm.cmd install
npm.cmd run dev
```

## Run on macOS / Linux

**Terminal 1 — backend:**

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
export SANCTUARY_UNIVERSES=100
.venv/bin/python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Terminal 2 — web:**

```bash
cd web
npm install
npm run dev
```

Vite listens on `0.0.0.0:5173` and proxies REST requests (`/api` and `/assets`) to FastAPI. The dashboard WebSocket connects directly to the same PC hostname on port `8000` rather than passing through Vite's WebSocket proxy; this avoids proxy-side `ECONNABORTED` errors during browser reloads and reconnections. `/heroes` is served directly from Vite's `public/heroes` folder. FastAPI mounts that same folder at `/heroes` and `/assets/heroes`, listens on `0.0.0.0:8000`, and allows localhost plus private LAN origins. Set `ALLOWED_ORIGINS` to a comma-separated list when deploying behind a specific set of origins.

## Open the three standalone web applications

- Director Dashboard: `http://localhost:5173/` or `http://localhost:5173/director`
- Civilian mobile app: `http://localhost:5173/civilian`
- Hero mobile app: `http://localhost:5173/hero`
- FastAPI docs: `http://localhost:8000/docs`

### Open Civilian and Hero on a real phone over Wi-Fi

1. Connect the phone and computer to the same Wi-Fi network.
2. On Windows, run `ipconfig` and find the active adapter's **IPv4 Address** (for example, `192.168.1.20`). On macOS/Linux, use `ip addr` or `ifconfig`.
3. On the phone, open `http://<PC-LAN-IP>:5173/civilian` or `http://<PC-LAN-IP>:5173/hero` (replace the placeholder with the computer's IPv4 address).
4. Keep both backend and Vite terminals running. The web pages use the same-origin Vite `/api` and `/ws` proxies, so the phone does not need a separate API URL.

If Windows Firewall prompts for Node/Python network access, allow access on the private network profile.

## Expo Go native applications

Both native projects remain on Expo SDK 52 with Expo Go-compatible dependencies. Both declare `expo-asset` (`~11.0.5`) directly so Metro can resolve the SDK 52 asset plugin. The Civilian app has native bottom tabs for **SOS / Route Plan / Alerts**. The Hero app has **Orders / Live Tracking / Mission Log** tabs. The Hero selector contains only the six field heroes; Director Marcus Hale is not included in the Hero app. The Hero app retains SDK 52-compatible `expo-av` (`~15.0.1`) and `expo-speech` (`~13.0.1`).

The Hero mission controls are intentionally separate: **Acknowledge Order → Accept Mission → Start Evacuation / En Route → Mark Evacuees Boarded → Complete Evacuation**. Accepting records the hero's response and queues `hero_accepted` audio on the Director Dashboard, but it does not move the shuttle. Only **Start Evacuation / En Route** sets the mission to `IN_PROGRESS`, starts transport telemetry, and moves the 3D convoy beacon.

Use a separate terminal for each native app. On Android, make sure the installed Expo Go client matches SDK 52. The Play Store version tracks the latest Expo SDK; for this SDK 52 project, install the matching Android build from [Expo Go SDK 52](https://expo.dev/go?device=true&platform=android&sdkVersion=52). If Android refuses to install it as a downgrade, uninstall the current Expo Go app first, then install the SDK 52 APK. This does not delete the project files on your PC.

For local Wi-Fi, connect the phone and PC to the same non-guest network, run `ipconfig`, and use the active Wi-Fi adapter IPv4 address. Do not use `--tunnel` as the first option: the Expo tunnel depends on ngrok and can fail independently with `ngrok tunnel took too long to connect`; this is a third-party tunnel connection issue, not an API or app-code failure. Prefer LAN mode first. The two supplied scripts detect the active default-route LAN IP, set both API and WebSocket variables to that same IP, and reserve separate Metro ports:

```powershell
# From the repository root, Terminal 3 — Civilian (port 8081)
.\scripts\start-civilian-expo.ps1

# From the repository root, Terminal 4 — Hero (port 8082)
.\scripts\start-hero-expo.ps1
```

If automatic IP detection selects the wrong adapter, pass it explicitly:

```powershell
.\scripts\start-civilian-expo.ps1 -ApiHost 192.168.1.5
.\scripts\start-hero-expo.ps1 -ApiHost 192.168.1.5
```

Both scripts use `npx expo start --go --lan --clear`, verify local Expo and `expo-asset` packages before starting, and print the API/WebSocket URLs. The project also provides a quick endpoint checker:

```powershell
.\scripts\test-local-connectivity.ps1 -ApiHost 127.0.0.1
```

For manual startup, set identical API and WebSocket addresses and use `--lan`:

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = "http://192.168.1.5:8000"
$env:EXPO_PUBLIC_WS_URL = "ws://192.168.1.5:8000/ws/command"
cd .\mobile-civilian
npm.cmd install
npx.cmd expo start --go --lan --clear --port 8081
```

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = "http://192.168.1.5:8000"
$env:EXPO_PUBLIC_WS_URL = "ws://192.168.1.5:8000/ws/command"
cd .\mobile-hero
npm.cmd install
npx.cmd expo start --go --lan --clear --port 8082
```

The phone must be able to reach the PC at port `8000` for FastAPI even when Metro is tunneled. Expo's tunnel only forwards the JavaScript development server; it does not tunnel the FastAPI API or WebSocket. If LAN mode fails, test `http://<PC-LAN-IP>:8000/health` and `http://<PC-LAN-IP>:8081/status` (or `8082/status`) in the phone browser. If the PC can open the endpoint but the phone cannot, check Windows Firewall for Python/Node inbound access on the **Private** profile, router guest-network/client isolation, and VPN/antivirus firewall rules. If the tunnel mode is required, install `@expo/ngrok` globally and retry later; ngrok timeouts can be intermittent and are outside the project's code.

For macOS/Linux, set `EXPO_PUBLIC_API_BASE_URL="http://<PC-LAN-IP>:8000"` and `EXPO_PUBLIC_WS_URL="ws://<PC-LAN-IP>:8000/ws/command"`, then run `npm install` and `npx expo start --go --lan --port 8081` in `mobile-civilian`, and port `8082` in `mobile-hero`. Android emulator default: `http://10.0.2.2:8000` (use `ws://10.0.2.2:8000/ws/command` for WebSocket).

## Incoming Tactical Comms and voice

The Director Dashboard contains a reserved, in-layout Comms strip; it does not open a modal and does not show a speech transcript. Incoming SOS, dispatch/status and hero-completion audio are queued sequentially. The structured evacuation plan remains visible in the main dashboard.

The backend exposes `GET /api/heroes`, `POST /api/briefing/speak`, and `GET /api/audio/{cache_id}`. `briefing_formatter.py` converts structured mission data into concise spoken radio dialogue rather than passing raw JSON or markdown to TTS. Generated MP3 files are cached by speaker and script.

`edge-tts` uses Microsoft's online neural speech service, so an active internet connection is required for neural voices. No paid LLM API key is needed. If Edge TTS is unreachable, the web app uses gender-filtered browser speech synthesis and the native Expo apps use their speech fallback. To inspect the currently available Edge voice shortnames, run this from the backend environment:

```powershell
& .\.venv\Scripts\edge-tts.exe --list-voices
```

Or, after activating the environment on macOS/Linux:

```bash
edge-tts --list-voices
```

The configured preferred voices are `en-US-ChristopherNeural` (Tariq), `en-US-AriaNeural` (Elena), `en-US-MichelleNeural` (Nadia), `en-US-AndrewNeural` (Sora), `en-US-RogerNeural` (Marcus), `en-US-BrianNeural` (Julian), and `en-AU-WilliamMultilingualNeural` (Kaelen). These shortnames were checked against the supplied Edge catalogue. The service validates available voices and will only select a fallback voice with the same configured gender. Availability can change; check the live list if a preferred voice is unavailable.

## Verification

From the repository root:

```powershell
py -3 .\scripts\verify_project.py
```

Or:

```bash
python3 scripts/verify_project.py
```

The verifier covers universe topology, live safety, hero assignment, staging and relocation, transport hazards, what-if scenarios, capacity invariants, REST/WebSocket lifecycle, briefing formatting, strict voice-gender selection, static portrait mounting, configuration, Python syntax, and forbidden legacy video/IP references.
