# Figure Composer

A web app that lets users add photoreal human figures into any photo, with
perspective-aware placement and AI-powered generation. See [PLAN.md](PLAN.md)
for the full build plan and phase-by-phase acceptance criteria.

## Project structure

- `frontend/` — React 18 + Vite + Tailwind CSS
- `backend/` — Python 3.11 + FastAPI

## Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Runs at http://localhost:5173. Configure `VITE_API_BASE_URL` in `.env` to
point at the backend (defaults to `http://localhost:8000`).

## Backend

```bash
cd backend
cp .env.example .env
python -m venv .venv
./.venv/Scripts/activate   # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Runs at http://localhost:8000. Health check: `GET /api/health`.

Run tests with:

```bash
pytest
```

## Deployment / Vercel preview setup

The frontend is deployed to Vercel, which builds an automatic preview for
every pull request:

1. Sign up at https://vercel.com (Continue with GitHub recommended).
2. **Add New → Project**, import this repository.
3. Set **Root Directory** to `frontend`. Framework preset `Vite` should be
   auto-detected (build command `npm run build`, output directory `dist`).
4. Add the `VITE_API_BASE_URL` environment variable pointing at the deployed
   backend once it exists (Phase 6).

The backend is deployed separately (Render/Fly.io/Railway — see Phase 6).
