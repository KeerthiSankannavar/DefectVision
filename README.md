# DEFECTVISION

DEFECTVISION is a portable, full-stack industrial bottle inspection platform with separated **`frontend/`** (React 19, Vite, Tailwind CSS, Three.js) and **`backend/`** (Express API, Sharp/OpenCV vision pipeline, local JSON stores, and PDF/CSV report exporters) folders.

---

## Quick Start (After Extracting the `.zip` on Any Computer)

### Option A — One-Click Auto-Launcher
- **Windows:** Double-click **`START_PROJECT.bat`** (or **`START_WINDOWS.bat`**)
- **macOS / Linux:** Run `./start_project.sh`

Both launchers check Node.js, install dependencies on first run if `node_modules` is missing, start the backend (`http://localhost:5000`) and Vite frontend (`http://localhost:5173`), and **automatically open `http://localhost:5173`** in your browser.

### Option B — Terminal Command
From inside `defectvision-rebuild/`:

```bash
npm install
npm run dev
```

Open **<http://localhost:5173>** in Chrome or Edge (Vite auto-opens it and proxies `/api` and `/uploads` to `http://localhost:5000`).

### Demo Operator Credentials & Resilient Offline Auth
- **Default Operator Account:** `operator@defectvision.ai` / `Defect@2026`
- **Quick Operator Demo Login:** Available directly inside the **`Sign in`** / **`Create your access.`** modal for 1-click access.
- **Zero `Failed to fetch` Guarantee:** Auth calls relative endpoints (`/api/auth/login` & `/api/auth/register`) persisted to `backend/data/users.json` (auto-created on startup), and seamlessly falls back to browser `localStorage` (`defectvision_local_users` / `defectvision_user`) if the backend is offline.

---

## Project Folder Map

```text
defectvision-rebuild/
├── frontend/
│   ├── src/
│   │   ├── api/client.ts              # Relative /api client + /api/inspections persistence & localStorage fallback
│   │   ├── context/AuthContext.tsx    # Resilient /api/auth/* + automatic localStorage auth + demo operator login
│   │   ├── pages/
│   │   │   ├── DefectHunterPage.tsx   # Conveyor gate scanner + /api/inspections telemetry sync
│   │   │   ├── DashboardPage.tsx      # Production KPIs & live Defect Hunter run metrics
│   │   │   ├── ReportsPage.tsx        # Batch & Shift Production Report + Excel CSV export
│   │   │   └── InspectPage.tsx        # Multi-view defect comparison
│   │   ├── PublicSite.tsx             # Landing showcase, 3D bottle explorer, Auth modal w/ Demo Login
│   │   └── utils/conveyorAudio.ts     # Web Audio 3-pulse industrial alarm synthesizer
│   ├── public/images/                 # 3D bottle textures & studio photography (relative paths)
│   ├── vite.config.ts                 # Port 5173, open: true, proxy /api & /uploads -> localhost:5000
│   ├── tsconfig.json
│   └── package.json
│
├── backend/
│   ├── server.ts                      # Express API (:5000 default), auth routes & /api/inspections
│   ├── server/
│   │   ├── db/store.ts                # Auto-creates backend/data/users.json & backend/data/inspections.json
│   │   ├── middleware/auth.ts
│   │   ├── utils/                     # PDF, HTML, and CSV report exporters
│   │   └── vision/                    # Sharp & OpenCV inspection pipeline
│   ├── data/                          # Auto-created users.json, inspections.json & defectvision-db.json
│   ├── uploads/                       # Inspection frame uploads & diff overlays
│   ├── vision_service/                # Optional Python FastAPI OpenCV/YOLO service
│   ├── .env / .env.example            # Portable config (PORT=5000)
│   ├── tsconfig.server.json
│   └── package.json
│
├── START_PROJECT.bat                  # One-click Windows installer + runner + browser auto-open
├── start_project.sh                   # One-click macOS/Linux runner
├── package.json                       # Unified concurrently runner (npm run dev / npm start)
└── README.md
```

---

## Requirements & Scripts

- **Node.js 20.19+ or 22+** (`npm`) — https://nodejs.org/
- **No external database required:** `backend/data/users.json`, `backend/data/inspections.json`, and `backend/data/defectvision-db.json` auto-create automatically on first run.

| Command | Description |
| --- | --- |
| `npm run dev` / `npm start` | Starts Express backend (`:5000`) + Vite frontend (`:5173`, auto-opens browser) |
| `npm run build` | Builds production bundle into `frontend/dist/` |
| `npm run typecheck` | Type-checks both `frontend/` and `backend/` |
| `npm run server` | Starts backend API standalone (`:5000`) |
