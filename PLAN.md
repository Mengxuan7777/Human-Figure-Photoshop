# Figure Composer — Implementation Plan

> **Instructions for the coding agent:** Build this project phase by phase, in order. Each phase has acceptance criteria — do not move to the next phase until they pass. Ask the user for API keys when needed; never hardcode secrets.

## 0. Agent Workflow Rules (mandatory)

1. **Branch per phase:** create a branch named `phase-N-short-description` for each phase (e.g., `phase-1-frontend-port`).
2. **Commit often** with descriptive messages; one logical change per commit.
3. **Open a Pull Request at the end of each phase.** The PR description must list the phase's acceptance criteria as a checklist with evidence (test output, screenshots if possible, and the Vercel preview URL).
4. **STOP after opening the PR. Do not merge. Do not start the next phase.** The user reviews from their phone (GitHub mobile app + Vercel preview link); merging the PR is their approval. Only proceed when the user says so or the PR is merged.
5. If the user leaves PR review comments, address them on the same branch before anything else.
6. Keep `PLAN.md` updated: check off completed acceptance criteria so progress is visible from the repo.

## 1. Project Overview

**Goal:** A web app that lets users add photoreal human figures into any photo interactively. The user uploads a background photo, drags a placeholder figure onto it, adjusts pose/size/position with perspective-aware auto-scaling, then clicks Generate. The backend uses diffusion models (SDXL inpainting + ControlNet OpenPose + ControlNet Depth + optional identity preservation) to replace the placeholder with a realistic person blended into the scene.

**Target devices:** one responsive web app for BOTH phone and laptop. Design mobile-first (the core drag interaction must work on a 380px touchscreen), but every screen must also be usable on desktop. Use Pointer Events everywhere so touch and mouse behave identically. Layout rule: stacked single-column below 768px; two-column on wider screens (canvas left, controls panel right). Desktop power features come in Phase 7 — do not block MVP on them, but do not bake in narrow-screen layout assumptions.

## 2. Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Frontend | React 18 + Vite + Tailwind CSS | Touch-first canvas UI |
| Canvas interactions | Pointer Events (no extra lib needed for MVP) | Konva.js optional later |
| Backend | Python 3.11 + FastAPI + Uvicorn | REST API |
| Image generation | Replicate API (hosted GPU) for MVP | Self-hosted ComfyUI/Diffusers in v2 |
| Models via Replicate | SDXL inpainting, ControlNet (OpenPose + Depth), Depth Anything, IC-Light | Pin exact model versions in config |
| Storage | Local filesystem for MVP (`/tmp/uploads`) | S3-compatible later |
| Deployment | Frontend: Vercel/Netlify. Backend: Render/Fly.io/Railway | Must be HTTPS for phone camera upload |

## 3. Repository Structure

```
figure-composer/
├── README.md
├── PLAN.md                  # this file
├── .gitignore               # node_modules, __pycache__, .env, /tmp
├── frontend/
│   ├── package.json
│   ├── vite.config.js
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx           # top-level layout + state
│       ├── components/
│       │   ├── Canvas.jsx        # photo + draggable figure + horizon line
│       │   ├── PosePicker.jsx
│       │   ├── ControlsPanel.jsx # size slider, flip, joints toggle
│       │   ├── HorizonControl.jsx
│       │   └── PayloadDrawer.jsx # debug view of request JSON
│       ├── lib/
│       │   ├── perspective.js    # horizon-rule sizing math
│       │   ├── poses.js          # pose silhouettes + OpenPose keypoints
│       │   └── api.js            # backend client
│       └── styles/index.css
├── backend/
│   ├── requirements.txt
│   ├── .env.example          # REPLICATE_API_TOKEN=...
│   ├── app/
│   │   ├── main.py           # FastAPI app, CORS, routes
│   │   ├── schemas.py        # Pydantic models (the payload contract)
│   │   ├── pipeline.py       # orchestrates the generation steps
│   │   ├── replicate_client.py
│   │   ├── pose_maps.py      # render OpenPose skeleton image from keypoints
│   │   ├── masking.py        # build inpaint mask from placement box
│   │   └── storage.py        # save/load images, temp files
│   └── tests/
│       ├── test_schemas.py
│       ├── test_pose_maps.py
│       └── test_masking.py
└── docs/
    └── architecture.md
```

## 4. Core Data Contract (frontend → backend)

This JSON shape is already implemented in the existing prototype. Keep it stable.

```json
{
  "task": "inpaint_person",
  "background_image": "<base64 or upload reference id>",
  "camera": {
    "horizon_y_pct": 61.0,
    "perspective_sizing": true
  },
  "placement": {
    "center_x_pct": 50.0,
    "feet_y_pct": 88.0,
    "height_pct": 39.2,
    "flip_horizontal": false,
    "depth_proximity_pct": 71
  },
  "pose": "standing",
  "pose_keypoints": [
    {"joint": "head", "x": 50, "y": 22},
    {"joint": "neck", "x": 50, "y": 40},
    {"joint": "hipC", "x": 50, "y": 108},
    {"joint": "lShoulder", "x": 38, "y": 46},
    {"joint": "rShoulder", "x": 62, "y": 46},
    {"joint": "lHand", "x": 30, "y": 96},
    {"joint": "rHand", "x": 70, "y": 96},
    {"joint": "lFoot", "x": 40, "y": 192},
    {"joint": "rFoot", "x": 60, "y": 192}
  ],
  "identity": { "mode": "generic", "reference_images": [], "prompt": "a woman in casual clothes" },
  "harmonize": { "relight": true, "shadow": true, "color_match": true }
}
```

Notes:
- Keypoints are in figure-local coordinates (viewBox 100×200). Backend maps them into image space using `placement`.
- `identity.mode` is `"generic"` (text prompt only) for MVP; `"reference"` (InstantID) in Phase 5.

## 5. Backend API Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/upload` | Upload background photo → returns `image_id` |
| POST | `/api/generate` | Body = data contract above → returns `job_id` |
| GET | `/api/jobs/{job_id}` | Poll status: `queued / running / done / error` + result image URL |
| GET | `/api/result/{image_id}` | Serve generated image |
| GET | `/api/health` | Health check |

Generation is async: `/api/generate` starts a background task (FastAPI BackgroundTasks for MVP; queue later), frontend polls every 2s.

## 6. Generation Pipeline (backend/app/pipeline.py)

Steps for one generate job:

1. **Load** background image by `image_id`; get pixel dimensions.
2. **Map coordinates:** convert `placement` percentages → pixel box; map the 100×200 local keypoints into that box (apply `flip_horizontal`).
3. **Render pose map:** draw an OpenPose-format skeleton image (colored limbs/joints on black, same size as the background) using the mapped keypoints (`pose_maps.py`, use Pillow). Expand the 9-joint skeleton to OpenPose-18 format by interpolating elbows/knees at limb midpoints with slight natural bend.
4. **Build inpaint mask:** white rounded rectangle around the placement box with 15% padding and ~20px Gaussian feather (`masking.py`).
5. **Depth map:** call Depth Anything on the background via Replicate.
6. **Generate:** call SDXL inpainting with multi-ControlNet (OpenPose map + depth map), prompt built from `identity.prompt` + pose word + "standing on the ground, natural lighting, photorealistic"; negative prompt: "floating, cut off, extra limbs, deformed, cartoon". Denoise strength ~0.95 inside mask. If Replicate's multi-ControlNet inpaint model is unavailable, fall back to pose-ControlNet only and note it in the job result.
7. **Harmonize (best-effort):** if `harmonize.relight`, run IC-Light pass on the figure region; always do simple color match (match mean/std LAB statistics of figure region to a ring of background pixels around the mask).
8. **Save** result, mark job `done` with the result URL.

Every step logs timing. On any model failure, mark job `error` with a human-readable message.

## 7. Frontend Requirements

Port the existing prototype (`figure-composer.jsx`, provided in repo root or by the user) into the component structure above. It already implements:
- Draggable figure with pointer events (touch-safe, `touch-action: none`)
- 4 pose silhouettes with OpenPose-style keypoints
- Horizon line: user-set via drag; perspective auto-sizing using the horizon rule `height_pct = k × (feet_y_pct − horizon_y_pct)`
- Manual size mode toggle, flip, joints overlay, payload preview drawer

Add for MVP:
1. Real photo upload to `/api/upload` (downscale client-side to max 1536px long edge before upload).
2. Wire Generate → `/api/generate` → poll `/api/jobs/{id}` → display result image over the canvas with a before/after toggle.
3. Loading and error states (toast on error, retry button).
4. Identity prompt text field ("describe the person, e.g. 'a man in a red jacket'").
5. Keep the payload drawer — it doubles as a debug tool.

## 8. Build Phases & Acceptance Criteria

### Phase 0 — Scaffold (½ day)
- Init repo, Vite frontend, FastAPI backend, .env handling, CORS, health endpoint.
- Connect the repo to Vercel (frontend) so every PR gets an automatic preview URL; document the setup in README. (Vercel account/auth comes from the user — ask for it.)
- [x] `npm run dev` and `uvicorn app.main:app` both run; frontend fetches `/api/health`.
- [ ] A test PR produces a working Vercel preview link.

### Phase 1 — Frontend port (1 day)
- Port prototype into component structure; add upload + identity prompt field.
- Implement the responsive layout rule (stacked < 768px, two-column ≥ 768px).
- ✅ On a phone browser: upload photo, set horizon, drag/scale/pose a figure, payload drawer shows correct JSON.
- ✅ Usable on both a ~380px phone screen and a 1440px laptop screen: two-column layout on desktop, drag works with mouse and touch, no horizontal scrolling on either.

### Phase 2 — Backend skeleton (1 day)
- Implement schemas.py (Pydantic mirror of the data contract), upload, job store (in-memory dict), polling.
- Implement pose_maps.py and masking.py with unit tests.
- ✅ Tests pass; `/api/generate` with a sample payload returns a job that completes with a stub image (the pose map composited on the background) so the full loop works without GPU.

### Phase 3 — Real generation via Replicate (1–2 days)
- Implement replicate_client.py; wire pipeline steps 5–6; pin model versions in a config file.
- ✅ End-to-end on phone: upload park photo → place standing figure → Generate → photoreal person appears at correct location, size, pose. Cost per image logged.

### Phase 4 — Harmonization (1 day)
- LAB color match + optional IC-Light pass + soft contact shadow (dark ellipse multiply at feet line, opacity 0.35, blur).
- ✅ A/B compare: harmonized output visibly better integrated than raw inpaint.

### Phase 5 — Identity (stretch)
- `identity.mode = "reference"`: accept 1–3 face photos, route through InstantID-capable model on Replicate.
- ✅ Generated figure resembles the reference person across 3 different poses.

### Phase 6 — Deploy
- Frontend to Vercel (production), backend to Render/Fly.io; env vars documented in README.
- ✅ User can use the live URL on their phone end-to-end.

### Phase 7 — Desktop enhancements (post-MVP)
- Keyboard shortcuts: arrow keys nudge figure (Shift = larger steps), `+`/`-` scale, `F` flip, `G` generate.
- Scroll-wheel zoom and pan on the canvas; larger working resolution on big screens.
- Drag-and-drop image file onto the canvas to upload.
- Hover states and tooltips on all controls (touch devices unaffected).
- ✅ All shortcuts work on laptop; phone experience is unchanged and regression-tested.

## 9. Non-Goals for MVP
- No bird's-eye / extreme 3-point perspective support (flat-ground horizon model only — document this limitation).
- No multi-figure scenes (one figure per generate).
- No user accounts, payments, or history.
- No self-hosted GPU.
- No desktop-only power features before Phase 7 (responsive layout IS in scope from Phase 1; shortcuts/zoom are not).

## 10. Safety Requirements (must implement)
- Run Replicate's built-in NSFW filtering / safety checker; reject flagged outputs.
- Block prompts requesting minors, nudity, or real public figures (simple keyword list + refusal message for MVP).
- Show a consent notice when reference photos are uploaded: "Only upload photos of yourself or people who consented."

## 11. Environment & Secrets
- `backend/.env`: `REPLICATE_API_TOKEN`, `ALLOWED_ORIGINS`, `MAX_UPLOAD_MB=10`
- Never commit `.env`. Provide `.env.example`.

## 12. Definition of Done
A user on a phone can: open the live URL → upload a photo → set horizon → drag a figure with auto-perspective sizing → pick a pose → type "a woman jogging in athletic wear" → tap Generate → within ~30–60s see a photoreal, correctly-sized, pose-matched, color-harmonized person in their photo → download the result.
