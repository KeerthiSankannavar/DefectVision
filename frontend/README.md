# DEFECTVISION — Frontend

React 19 + TypeScript + Vite + Tailwind CSS v4 + Three.js client application for DEFECTVISION.

## Structure

- `src/pages/` — Application pages including `DefectHunterPage.tsx`, `InspectorPage.tsx`, `AnalyticsPage.tsx`, and `ReportsPage.tsx`
- `src/components/` — Reusable inspection, 3D visualizer, and navigation UI components
- `src/utils/` — Client helpers including `conveyorAudio.ts` (Web Audio 3-pulse industrial alarm synthesizer)
- `src/assets/` — Bundled UI & avatar images
- `public/images/` — 3D bottle textures, cutouts, and product photography
- `vite.config.ts` — Vite dev server proxying `/api` and `/uploads` to the `../backend` Express API (`http://localhost:3000`)

## Commands

Run from `defectvision-rebuild/frontend/` (dependencies resolve from `../node_modules`):

```bash
npm run dev        # Start Vite dev server (http://localhost:5173)
npm run build      # Build production bundle into frontend/dist/
npm run typecheck  # Run TypeScript check (tsc --noEmit)
```
