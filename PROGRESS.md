# Study Buddy — Implementation Progress

## Checklist

- [x] `backend/main.py` — Single-file FastAPI app with SQLite WAL, hand-written BM25, Bayesian mastery model, and all 12 endpoints
- [x] `backend/requirements.txt` — Dependencies (fastapi, uvicorn, pypdf, google-genai, python-dotenv, python-multipart)
- [x] `backend/test_smoke.py` — Offline smoke tests (51 checks across 17 test suites, all passing)
- [x] `backend/.env.example` — Environment template with `GEMINI_API_KEY`, `STUDY_MODEL`, `STUDY_DB`
- [x] `.gitignore` — Ignore secrets, databases, node_modules, dist, __pycache__
- [x] `frontend/` — React + Vite application with custom design system:
  - [x] Velora Hospital OS theme (teal gradient hero, frosted glass stat cards, solid near-white cards)
  - [x] `Header.jsx` with logo chip, glass pill nav, live timestamp chip, greeting
  - [x] `StatStrip.jsx` with 4 frosted glass cards, sparklines, count-up animation
  - [x] `MasteryChart.jsx` with lollipop/stem bar chart, y-gridlines, tooltip pill, mode toggles
  - [x] `ExamReadinessGauge.jsx` with 36-tick radial semi-circular gauge, readiness %, 3 mini-stat columns
  - [x] `NeedsAttention.jsx` with dark glass gradient card, live red dot, progress bars, "Start quiz" button
  - [x] `TopicCensus.jsx` with stacked horizontal bar, 3 stat columns, footer
  - [x] `TodayPlan.jsx` with lilac/teal/peach pastel tiles and session rows
  - [x] `QuizHistory.jsx` with paired score vs total bars and peak indicator
  - [x] `UploadTab.jsx` with drag & drop zone, topic pill preview, doc switcher, delete dialog
  - [x] `AskTab.jsx` with clickable `[p#]` citation chips, source excerpts expander, unverified citation warnings
  - [x] `QuizTab.jsx` with adaptive MCQs, radio choices, server-side option shuffling, no answers leaked, review mistakes mode, cheat sheet with markdown & citations
  - [x] `PlanTab.jsx` with readiness %, topic mastery tracks, date & daily hours inputs, daily grouped schedule, CSV download
- [x] Frontend production build (`npm run build`) passing with zero errors
- [x] End-to-end integration verified (`test_e2e.py` against live FastAPI and Vite servers)
- [x] `README.md` documentation created with architecture, installation, demo walkthrough, assumptions & limitations

## Endpoints Implemented

| Method | Path | Status | Description |
|---|---|---|---|
| GET | `/health` | ✅ | Server health check (`{"status": "ok"}`) |
| GET | `/documents` | ✅ | List documents sorted by created desc |
| POST | `/documents` | ✅ | Upload text PDF or .txt notes, chunk & detect topics |
| DELETE | `/documents/{id}` | ✅ | Cascade delete document, chunks, topics, quizzes, cache |
| POST | `/documents/{id}/ask` | ✅ | Ask notes with verified inline `[p#]` page citations |
| POST | `/documents/{id}/quiz` | ✅ | Generate 5 adaptive MCQs (2 easy, 2 medium, 1 hard), no leaked answers |
| POST | `/quizzes/{id}/submit` | ✅ | Submit answers, update Beta(a,b) with decay, track mistakes |
| POST | `/documents/{id}/review` | ✅ | Build review quiz strictly from unresolved mistakes |
| GET | `/documents/{id}/progress` | ✅ | Bayesian mastery, confidence, priority, conservative readiness |
| GET | `/documents/{id}/plan` | ✅ | Exam study schedule packed sequentially within daily hours budget |
| GET | `/documents/{id}/topics/{topic_id}/summary` | ✅ | Cached markdown cheat sheet with verified page citations |

## Verification Status

- `backend/test_smoke.py`: **51 / 51 checks passed (100%)**
- `backend/test_e2e.py`: **100% passed**
- Vite build (`npm run build`): **100% clean build**
- Servers live: Backend on `http://127.0.0.1:8000`, Frontend on `http://127.0.0.1:5173`
