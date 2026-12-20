<div align="center">

# SANCTUARY OS

### Multiverse Evacuation Command

*A real-time, multi-client crisis simulation where a central command coordinates civilian distress calls, specialist hero deployments and cross-universe evacuation routes.*

<p>
  <img src="https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python" />
  <img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-61DAFB?style=for-the-badge&logo=react&logoColor=202124" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Three.js-111111?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/Expo_SDK_52-000020?style=for-the-badge&logo=expo&logoColor=white" alt="Expo SDK 52" />
  <img src="https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
</p>

<p>
  <img src="https://img.shields.io/badge/100--500_UNIVERSES-7C3AED?style=flat-square" alt="100 to 500 universes" />
  <img src="https://img.shields.io/badge/LIVE_COMMAND_STREAM-10B981?style=flat-square" alt="Live command stream" />
  <img src="https://img.shields.io/badge/3D_MULTIVERSE_MAP-06B6D4?style=flat-square" alt="3D multiverse map" />
  <img src="https://img.shields.io/badge/CRISIS_SIMULATION-EF4444?style=flat-square" alt="Crisis simulation" />
</p>

<a href="https://github.com/SachinUdupa578/sanctuary-os-doomsday">Repository</a>

</div>

---

## 1. The mission: coordinate an evacuation across a collapsing multiverse

Sanctuary OS is a full-stack **multiverse evacuation and crisis-command simulator**. It brings together a Director dashboard, a civilian distress portal, and a field-hero application around one shared simulation backend.

The simulation generates a connected universe graph, evaluates planetary safety, calculates evacuation routes, assigns specialist heroes and tracks rescue missions as they progress. A live Three.js view gives the Director a navigable picture of the multiverse while WebSocket events keep the three clients synchronized.

> **One command network. Three operational clients. One shared evacuation simulation.**

This is a software simulation. Universes, planets, hazards, heroes, transport and rescue operations are modeled in code; the project does not control real-world emergency infrastructure or physical systems.

## 2. The command-to-rescue lifecycle

Every rescue begins with a civilian SOS and moves through planning, dispatch and field execution. The backend keeps mission acceptance separate from convoy launch, so an accepted order does not begin moving until the field hero explicitly starts the evacuation.

```mermaid
flowchart LR
    A([🆘 Civilian SOS]) --> B[FastAPI command center]
    B --> C[Assess crisis level and planetary safety]
    C --> D[Rank field heroes]
    C --> E[Calculate safe evacuation routes]
    D --> F[Create mission]
    E --> F
    F --> G[Director reviews and dispatches]
    G --> H[Hero receives and acknowledges order]
    H --> I[Accept mission]
    I --> J[Launch evacuation convoy]
    J --> K[Track progress and hazards]
    K --> L[Confirm boarding and complete mission]

    classDef alert fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D,stroke-width:1.5px;
    classDef command fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A,stroke-width:1.5px;
    classDef planning fill:#EDE9FE,stroke:#7C3AED,color:#3B0764,stroke-width:1.5px;
    classDef field fill:#D1FAE5,stroke:#059669,color:#064E3B,stroke-width:1.5px;
    class A alert;
    class B,C,G command;
    class D,E,F planning;
    class H,I,J,K,L field;
```

| Stage | Component | Responsibility |
|---|---|---|
| 1 · Distress | Civilian Portal | Creates a guest session and submits a planetary SOS with hazard and evacuee details. |
| 2 · Assessment | Command Center | Updates the crisis level, evaluates the origin and identifies viable destinations. |
| 3 · Planning | Hero Assessment + Routing Engines | Scores available field heroes and builds capacity-aware evacuation plans. |
| 4 · Dispatch | Director Dashboard | Reviews the alert and releases the mission to the selected field hero. |
| 5 · Field response | Hero App | Acknowledges the order, accepts the mission, launches the convoy and reports milestones. |
| 6 · Monitoring | Shared telemetry stream | Updates route progress, mission status, hazards and command metrics. |

## 3. The simulated multiverse

The `MultiverseEngine` creates a deterministic, three-dimensional graph of universes, star systems and planets. Its default configuration generates **100 universes**; `SANCTUARY_UNIVERSES` can increase this to a maximum of 500.

- **20–24 star systems** are generated in each universe.
- Each star system contains **3–5 planets** with individual environmental and resource values.
- Local hyperlanes connect planets within and between star systems.
- Inter-universe wormholes create multiple paths between universes, providing alternate routes when a bridge is severed.
- `Nexus-Delta`, `Nexus-Theta` and `Nexus-Omega` are designated safe-zone universes.

The 3D viewer supports overview, universe, star-system and planet inspection. Planet condition and route state can change as alerts, hazards and what-if scenarios are applied.

## 4. Safety evaluation and adaptive evacuation routing

A destination is not considered safe merely because it is reachable. The simulation checks planetary condition, resource headroom and route availability before including a planet in the safe-destination set.

| Safety signal | Simulated check |
|---|---|
| Planet state | Must be `INTACT`. |
| Hazard level | Must not exceed the configured threshold. |
| Structural integrity | Must remain above the configured threshold. |
| Power stability | Must remain above the configured threshold. |
| Atmospheric shield | Must remain above the configured threshold. |
| Shelter resources | Accommodation, food, energy and medical capacity must preserve the active crisis reserve. |
| Route connectivity | At least one usable, non-severed, non-hazardous link must remain. |

The route planner uses a weighted shortest-path search. It accounts for route cost and hazard risk, and excludes severed or blocked links. It also reserves finite destination resources so multiple missions cannot silently allocate the same capacity.

**Two evacuation modes are supported:**

- **Direct permanent safe-zone routing:** suitable when the selected hero and destination capacity can handle the assignment.
- **Two-phase staging:** used for heavier workloads or a collapsing origin. Civilians are first moved to a nearby safe staging planet, then relocated to a permanent safe destination when the staging phase clears.

Four crisis levels — `L1 ADVISORY`, `L2 LOCALIZED`, `L3 CASCADING` and `L4 MULTIVERSE BREACH` — adjust route-risk weighting, resource reserves, burn multipliers and transport-hazard probability.

## 5. The original seven-character roster

The canonical roster is defined in `backend/app/services/hero_config.py`. Six heroes are field specialists; Director Marcus Hale remains the command authority and is not assigned as a field operative.

| Portrait | Character | Assignment |
|---|---|---|
| <img src="web/public/heroes/tariq_zayn.png" width="76" alt="Tariq Zayn" /> | **Magister Tariq Zayn** | Dimensional Strategist & Rift Specialist |
| <img src="web/public/heroes/elena_reyes.png" width="76" alt="Elena Reyes" /> | **Captain Elena Reyes** | Tactical Field Commander |
| <img src="web/public/heroes/nadia_volkov.png" width="76" alt="Nadia Volkov" /> | **Nadia Volkov** | Covert Intel & Stealth Operative |
| <img src="web/public/heroes/sora_takahashi.png" width="76" alt="Sora Takahashi" /> | **Sora Takahashi** | Urban Tech-Scout & Recon |
| <img src="web/public/heroes/marcus_hale.png" width="76" alt="Marcus Hale" /> | **Director Marcus Hale** | Command Director · non-deployable |
| <img src="web/public/heroes/julian_mercer.png" width="76" alt="Julian Mercer" /> | **Julian Mercer (Aegis)** | Tech-Armor Engineer |
| <img src="web/public/heroes/kaelen_voss.png" width="76" alt="Kaelen Voss" /> | **Commander Kaelen Voss** | Storm & Breach Warrior |

Hero assignment uses a deterministic assessment model. It compares hazard capabilities, hazard resistance, carrying capacity, transit speed and current workload, then selects the highest-scoring eligible field specialist. Character strengths and resistances also influence how transport hazards affect a mission.

**Portrait assets:** place the seven PNG files in `web/public/heroes/` using the filenames shown above. Vite serves the directory to the web clients, and FastAPI exposes it at `/heroes` and `/assets/heroes` for the Expo applications.

## 6. Threats, transport hazards and what-if scenarios

The simulation supports ten hazard types:

`QUANTUM_STORM` · `ASTEROID_BARRAGE` · `RADIATION_FLARE` · `VOID_RIFT` · `PLASMA_SURGE` · `THERMAL_COLLAPSE` · `SEISMIC_WARNING` · `BIO_HAZARD` · `ORBITAL_DEBRIS` · `METEOR_IMPACT`

The Director can also run three built-in what-if scenarios:

| Scenario | Simulated consequence |
|---|---|
| `safe_planet_collapse` | Compromises a destination during an active rescue and exercises route recovery. |
| `wormhole_severed` | Severs an inter-universe bridge and calculates an alternate route. |
| `cascading_capacity_breach` | Overloads safe-zone resources, creates multiple alerts and tests cross-universe overflow planning. |

Transport hazards can block an edge and trigger a live reroute. Hero resistance can mitigate a matching hazard, but the system still records the event in the command stream.

## 7. Director dashboard, field clients and live comms

### Director Dashboard

- Three-dimensional multiverse viewer with selectable universe, system and planet views.
- Crisis overview, stability and shelter-utilization metrics, active alerts and mission tracking.
- Planet safety inspection, structured evacuation plans and hero-assignment reasoning.
- Command event log, hazard controls, what-if scenarios and simulation reset.

### Civilian Portal

- Guest access and SOS submission with source location, hazard and evacuee count.
- Evacuation route plan and destination details.
- Live rescue status, alerts and an emergency checklist.

### Hero Field App

- Field-hero selection and demonstration PIN login (`1234`; demo access only, not production authentication).
- Director's orders, assignment acknowledgement and mission acceptance.
- The native Expo Hero client exposes launch, boarding confirmation and mission completion as separate actions; the browser Hero view uses a more compact order flow.
- Live transport tracking, progress controls and field mission log.

Both mobile experiences are available as standalone web views and as Expo Go projects. The Director Dashboard is served at `/` and `/director`; the civilian and hero web clients are served at `/civilian` and `/hero`.

### Live command stream and voice briefings

FastAPI publishes telemetry and command events over WebSockets at `/ws/command`. The web and mobile clients also keep a REST polling fallback, so the interface can continue refreshing when a WebSocket connection is interrupted.

Structured SOS messages, Director orders and hero status updates can be formatted as radio-style briefings. The backend can generate cached neural speech through Microsoft's online Edge TTS service. Browser speech synthesis and the native mobile speech fallback provide an alternative when the neural service is unavailable. Edge neural voices require an internet connection; no paid LLM API key is used by this project.

## 8. Technology stack

| Layer | Technologies |
|---|---|
| Backend API | Python, FastAPI, Uvicorn, Pydantic |
| Simulation | Custom multiverse graph, planetary safety evaluator, Dijkstra-based routing and evacuation planner |
| Assignment | Deterministic multi-attribute hero assessment |
| Persistence | SQLite event, alert and mission ledger |
| Real-time transport | WebSockets with REST polling fallback |
| Web applications | React 18, TypeScript, Vite, CSS |
| 3D visualization | Three.js, OrbitControls, post-processing and Unreal Bloom |
| Native mobile | React Native, Expo SDK 52, Expo Go |
| Voice | Microsoft Edge TTS, browser Speech Synthesis and Expo speech fallback |

## 9. System architecture

```mermaid
flowchart TB
    subgraph Clients[Operational clients]
      DIR[Director Dashboard<br/>React + Three.js]
      CIV[Civilian Portal<br/>Web / Expo]
      HERO[Hero Field App<br/>Web / Expo]
    end

    subgraph API[FastAPI command backend]
      REST[REST API]
      WS[WebSocket command stream]
      CC[Command Center]
      ASSESS[Hero Assessment Agent]
      ROUTE[Evacuation Routing Engine]
      GRAPH[Multiverse Graph + Safety Evaluator]
      VOICE[Briefing Formatter + Edge TTS]
    end

    DB[(SQLite event ledger)]
    ASSETS[(Shared hero portraits)]

    DIR <--> REST
    CIV <--> REST
    HERO <--> REST
    DIR <--> WS
    CIV <--> WS
    HERO <--> WS
    REST --> CC
    CC --> ASSESS
    CC --> ROUTE
    ROUTE <--> GRAPH
    CC --> VOICE
    CC --> DB
    REST --> ASSETS

    classDef clients fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A,stroke-width:1.5px;
    classDef services fill:#EDE9FE,stroke:#7C3AED,color:#3B0764,stroke-width:1.5px;
    classDef simulation fill:#D1FAE5,stroke:#059669,color:#064E3B,stroke-width:1.5px;
    classDef storage fill:#FEF3C7,stroke:#D97706,color:#78350F,stroke-width:1.5px;
    class DIR,CIV,HERO clients;
    class REST,WS,CC,ASSESS,ROUTE,VOICE services;
    class GRAPH simulation;
    class DB,ASSETS storage;
```

The SQLite ledger records events, alerts and mission snapshots. The live multiverse graph and active command state are held in memory; resetting the simulation clears the runtime ledger and restores the generated graph to its baseline state.

## 10. Repository structure

```text
sanctuary-os-doomsday/
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI application and REST/WebSocket routes
│   │   ├── settings.py             # Database, CORS and universe configuration
│   │   └── services/
│   │       ├── command_center.py   # Alerts, missions, hazards and command events
│   │       ├── multiverse_engine.py# Universe graph and planetary safety
│   │       ├── routing_engine.py   # Evacuation planning and relocation
│   │       ├── hero_agent.py       # Hero scoring and assignment
│   │       ├── hero_config.py      # Canonical seven-character roster
│   │       ├── event_store.py      # SQLite event and mission ledger
│   │       ├── briefing_formatter.py
│   │       └── tts_service.py
│   ├── data/                       # Local SQLite database
│   └── requirements.txt
├── web/
│   ├── public/heroes/              # Seven shared hero portraits
│   └── src/
│       ├── components/             # 3D view, avatars and comms interface
│       ├── pages/                  # Director, civilian and hero web clients
│       ├── lib/                    # API and live command stream
│       └── types.ts
├── mobile-civilian/                # Expo civilian SOS application
├── mobile-hero/                    # Expo hero field application
├── shared/                         # Shared theme and network configuration
├── scripts/
│   ├── verify_project.py           # Repository and workflow verification
│   ├── start-civilian-expo.ps1      # Civilian Expo Go LAN launcher
│   ├── start-hero-expo.ps1          # Hero Expo Go LAN launcher
│   └── test-local-connectivity.ps1  # Local endpoint diagnostic
├── NETWORK_TROUBLESHOOTING.md
├── MEDIA_ASSETS_README.md
└── README.md
```

## 11. Getting started

### Prerequisites

- Python 3.10 or newer.
- Node.js and npm.
- Git.
- For native mobile testing: Expo Go compatible with **Expo SDK 52**.

### 1. Start the backend

From the repository root, open a terminal:

**Windows PowerShell**

```powershell
cd .\backend
py -3 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:SANCTUARY_UNIVERSES = "100"
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**macOS / Linux**

```bash
cd backend
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
export SANCTUARY_UNIVERSES=100
.venv/bin/python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The backend starts on `http://localhost:8000`. Interactive API documentation is available at `http://localhost:8000/docs`; health information is available at `http://localhost:8000/health`.

### 2. Start the web applications

Open a second terminal:

```bash
cd web
npm install
npm run dev
```

Vite serves the web clients on `http://localhost:5173` and proxies REST and asset requests to FastAPI. The dashboard WebSocket connects directly to the backend.

| Client | Local URL |
|---|---|
| Director Dashboard | `http://localhost:5173/` or `/director` |
| Civilian Portal | `http://localhost:5173/civilian` |
| Hero Field App | `http://localhost:5173/hero` |
| FastAPI documentation | `http://localhost:8000/docs` |

### 3. Open the web clients on a phone over Wi-Fi

1. Connect the phone and development computer to the same non-guest Wi-Fi network.
2. Find the computer's active LAN IPv4 address with `ipconfig` (Windows) or `ip addr` (Linux).
3. Open `http://<PC-LAN-IP>:5173/civilian` or `http://<PC-LAN-IP>:5173/hero` on the phone.
4. Keep both the backend and Vite terminals running, and allow Python/Node access on the private network if the firewall prompts.

### 4. Run the native Expo Go applications

Install dependencies once in each mobile project:

```bash
cd mobile-civilian
npm install
```

```bash
cd mobile-hero
npm install
```

For Windows PowerShell, return to the repository root and use the included launchers. They detect the active LAN address, configure the matching API and WebSocket URLs, and use separate Metro ports:

```powershell
.\scripts\start-civilian-expo.ps1
.\scripts\start-hero-expo.ps1
```

To specify the computer's LAN address manually:

```powershell
.\scripts\start-civilian-expo.ps1 -ApiHost 192.168.1.5
.\scripts\start-hero-expo.ps1 -ApiHost 192.168.1.5
```

For macOS/Linux, set the API and WebSocket addresses before starting each Expo app:

```bash
export EXPO_PUBLIC_API_BASE_URL="http://<PC-LAN-IP>:8000"
export EXPO_PUBLIC_WS_URL="ws://<PC-LAN-IP>:8000/ws/command"
```

Then run `npx expo start --go --lan --port 8081` inside `mobile-civilian` and `npx expo start --go --lan --port 8082` inside `mobile-hero`.

The installed Expo Go client must support SDK 52. A current Expo Go release may target a newer SDK; use a compatible SDK 52 client for these projects. For local networking, the phone must be able to reach the computer on port `8000` as well as the Metro port. Expo tunneling does not tunnel the FastAPI API or WebSocket connection.

## 12. Configuration

| Variable | Used by | Purpose |
|---|---|---|
| `SANCTUARY_UNIVERSES` | Backend | Universe count; defaults to `100` and is clamped to `100–500`. |
| `SANCTUARY_DB_PATH` | Backend | SQLite file path; defaults to `backend/data/sanctuary.db`. |
| `ALLOWED_ORIGINS` | Backend | Optional comma-separated CORS origin allowlist. |
| `SANCTUARY_BACKEND_URL` | Vite | Backend target for the development proxy; defaults to `http://127.0.0.1:8000`. |
| `VITE_API_BASE_URL` | Web | Optional explicit REST API base URL. |
| `VITE_WS_URL` | Web | Optional explicit WebSocket URL. |
| `EXPO_PUBLIC_API_BASE_URL` | Expo apps | FastAPI base URL reachable from the phone or emulator. |
| `EXPO_PUBLIC_WS_URL` | Expo apps | Optional explicit command WebSocket URL. |

Use the supplied `.env.example` files as starting points. For an Android emulator, the host computer is normally reachable at `http://10.0.2.2:8000` and `ws://10.0.2.2:8000/ws/command`.

## 13. Verification and diagnostics

Run the repository verifier from the project root:

```powershell
py -3 .\scripts\verify_project.py
```

Or:

```bash
python3 scripts/verify_project.py
```

The verifier exercises universe topology, planetary safety checks, hero assignment, rescue routing, staged relocation, hazard mitigation, what-if scenarios, API and WebSocket behaviour, voice briefing paths, mobile workflow separation and repository integrity.

For local connectivity checks on Windows:

```powershell
.\scripts\test-local-connectivity.ps1 -ApiHost 127.0.0.1
```

See [`NETWORK_TROUBLESHOOTING.md`](NETWORK_TROUBLESHOOTING.md) for LAN, Expo Go and WebSocket diagnostics.

## 14. Simulation scope

Sanctuary OS is a fictional command-and-control simulation designed to demonstrate graph modeling, route planning, role-based client workflows, live telemetry and interactive 3D visualization.

- The multiverse, planetary states, hazards, heroes and rescue convoys are simulated entities.
- Planetary safety thresholds and route-risk values are game/simulation parameters, not real-world safety standards.
- The hero-scoring logic is deterministic application logic, not an autonomous real-world dispatch system.
- Edge TTS uses an external online speech service when enabled; the rest of the local simulation does not require a paid AI API.
- The project is not a replacement for emergency response, transport control or safety-critical infrastructure.

---

<div align="center">

**When realities fall, every route matters.**

<sub>One network. Seven heroes. A multiverse to evacuate.</sub>

</div>
