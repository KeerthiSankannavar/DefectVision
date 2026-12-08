# DEFECTVISION — Backend

Express 5 + TypeScript (`tsx`) API server, computer-vision pipeline (`sharp` + optional OpenCV/YOLO microservice), PDF/CSV dossier exporters, and local JSON / MongoDB persistence.

## Structure

- `server.ts` — Main Express entrypoint; mounts `/api`, `/uploads`, `/src/assets`, and Vite middleware (dev) or `../frontend/dist` (prod)
- `server/db/` — JSON store (`data/defectvision-db.json`) and Mongoose models
- `server/middleware/` — Local JWT & optional Supabase authentication middleware
- `server/vision/` — Defect classification, expiry OCR, frame inspector, and `sharp` diff overlays
- `server/utils/` — Server-side PDF (`jspdf`), HTML dossier, and CSV report generators
- `vision_service/` — Optional FastAPI + OpenCV/YOLO Python microservice
- `data/` — Runtime local JSON database and generated auth secret
- `uploads/` — Uploaded inspection frames and generated defect overlay images

## Commands

Run from `defectvision-rebuild/backend/` (dependencies resolve from `../node_modules`):

```bash
npm start          # Start Express + Vite app on http://localhost:3000
npm run typecheck  # Type-check server.ts & server/ (tsconfig.server.json)
```

### Optional Python CV Service

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r vision_service/requirements.txt
uvicorn server:app --app-dir vision_service --host 127.0.0.1 --port 8001
```
