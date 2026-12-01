# Study Buddy — AI Notes OS

Study Buddy is a privacy-first, anti-hallucination study platform designed for rigorous exam preparation. Users upload their own notes (text-based PDF or `.txt`), and the app provides verified citation answers, detects coherent topics, quizzes adaptively with a Bayesian learner model, teaches from mistakes, and builds an exam revision schedule that dynamically re-plans after every quiz.

---

## Key Features

- **Strict Anti-Hallucination & Honest Uncertainty**: Answers questions **strictly** from your excerpts with verified inline page citations (`[p3]`). Citations are automatically audited against retrieved chunks; if citations fail verification, they are surfaced in an amber audit banner. If information is absent, the system explicitly responds `NOT_FOUND`.
- **Pure Python Hand-Crafted BM25**: Zero vector database bloat. Custom $k_1 = 1.5, b = 0.75$ BM25 engine with memory index caching and LLM keyword/synonym query expansion.
- **Bayesian Learner Model**: Tracks mastery per topic using a Beta distribution ($\alpha, \beta$ with prior $\alpha=1, \beta=1$). Supports exponential decay towards prior ($x = 1 + (x-1) \times 0.9$) on new attempts, and weights harder questions with $\times 1.5$ mastery shift.
- **Adaptive Quizzing & Mistake Review**: Generates balanced 5-question quizzes (2 easy, 2 medium, 1 hard) with server-side option shuffling. Correct answers are never exposed to the client prior to submission. Unresolved mistakes are tracked and can be launched directly as a targeted review quiz.
- **Dynamic Exam Study Plan**: Generates day-by-day revision blocks (60% Learn, 40% Quiz & Review) tailored to your daily budget ($hours \times 60$) and prioritized by topic weakness ($priority \times \sqrt{pages}$). Re-plans after every quiz attempt. Exportable as CSV.
- **"Velora Hospital OS" Dashboard**: Premium pixel-level visual hierarchy featuring a 40px rounded frame, teal-to-mint gradient hero, frosted glass stat strip, lollipop stem bar charts, radial tick readiness gauge, and dark glass attention cards.

---

## Limitations

- **No Scanned PDF / OCR Support**: Only digital, text-extractable PDFs or `.txt` files are supported. Scanned image PDFs without an underlying text layer or password-protected files will be rejected with HTTP 422.

---

## Project Structure

```
AI-Studdy-Buddy/
├── backend/
│   ├── main.py            # Complete FastAPI single-file backend (12 endpoints)
│   ├── requirements.txt   # FastAPI, Uvicorn, pypdf, google-genai, python-dotenv, python-multipart
│   ├── test_smoke.py      # Fully offline mock test suite (50+ assertions)
│   ├── test_e2e.py        # Live server integration test script
│   └── .env.example       # Template for API credentials and DB config
├── frontend/              # Vite + React (JavaScript, Plain CSS design system)
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── src/
│       ├── App.jsx
│       ├── api.js         # Single API base constant (http://localhost:8000)
│       ├── styles.css     # Velora Hospital OS CSS variables & styling
│       └── components/
│           ├── Header.jsx
│           ├── StatStrip.jsx
│           ├── MasteryChart.jsx
│           ├── ExamReadinessGauge.jsx
│           ├── NeedsAttention.jsx
│           ├── TopicCensus.jsx
│           ├── TodayPlan.jsx
│           ├── QuizHistory.jsx
│           ├── UploadTab.jsx
│           ├── AskTab.jsx
│           ├── QuizTab.jsx
│           └── PlanTab.jsx
├── README.md
├── PROGRESS.md
└── .gitignore
```

---

## Environment Variables

Copy `backend/.env.example` to `backend/.env`:

```bash
cp backend/.env.example backend/.env
```

| Variable | Required | Default | Description |
|---|---|---|---|
| `GEMINI_API_KEY` | **Yes** (for live LLM) | `""` | Your Google Gemini API Key loaded from `backend/.env` (offline tests mock this) |
| `STUDY_MODEL` | No | `gemini-3.6-flash` | Model identifier for Gemini completions |
| `STUDY_DB` | No | `studybuddy.db` | SQLite database file location |

---

## Setup & Running

### 1. Backend Setup

```bash
cd backend
pip install -r requirements.txt
```

Run the offline smoke test suite (passes without any network connection or API key):

```bash
python test_smoke.py
```

Start the FastAPI server:

```bash
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
Interactive API docs are available at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### 2. Frontend Setup

In a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Open your browser at [http://localhost:5173](http://localhost:5173).

To build for production:

```bash
npm run build
```

---

## Step-by-Step Demo Walkthrough

1. **Upload Notes**:
   - Go to the **Upload** tab.
   - Drag and drop any `.txt` or text-layer `.pdf` lecture notes or book chapter.
   - Watch the spinner process chunking (160-word windows with 120-word step) and topic detection.
   - View the generated topic pills with their respective page ranges.
2. **Ask Questions**:
   - Navigate to the **Ask** tab.
   - Ask any question regarding the material.
   - Inspect the answer with inline clickable `[p#]` chips that expand the exact retrieved source context.
   - Try asking an unrelated question to see the honest `NOT_FOUND` fallback card.
3. **Take an Adaptive Quiz**:
   - Navigate to the **Quiz** tab.
   - The dropdown defaults to your highest-priority (weakest) topic.
   - Click **Start Quiz** to generate 5 multiple-choice questions (2 easy, 2 medium, 1 hard).
   - Select your answers and click **Submit Answers**.
   - Review the explanation, correct choices, and source page chips.
4. **Learn from Mistakes**:
   - Intentionally answer 1 or 2 questions incorrectly.
   - Notice the **Open mistakes** stat counter and the header button update to **Review mistakes (N)**.
   - Click **Review my mistakes** to enter Mistake Review mode and resolve them.
5. **View Bayesian Mastery & Progress**:
   - Go to the **Overview** dashboard tab.
   - Observe the 36-tick **Exam Readiness** radial gauge and the **Mastery by Topic** stem/lollipop chart.
   - Notice the dark glass **Needs Attention** card highlighting topics requiring review.
6. **Generate Revision Plan**:
   - Click the **Plan** tab.
   - Enter your target exam date and daily study hours (e.g., 2 hours/day).
   - Review your sequential daily schedule packed into Learn and Quiz+Review blocks.
   - Click **Download CSV** to export your personalized study calendar.

---

## Assumptions & Design Choices

1. **Deterministic Prior**: The Bayesian beta distribution starts at $\alpha=1, \beta=1$ with prior decay factor of $0.9$. Conservative readiness is computed as the page-weighted mean of $mastery \times confidence$, ensuring zero initial readiness until evidence is accumulated through quizzes.
2. **Retrieval**: Hand-written BM25 uses standard Robertson-Spärck Jones weights ($k_1=1.5, b=0.75$) with memory index caching per document for fast sub-millisecond retrieval.
3. **Single-file Backend**: Per specification, all database migrations, BM25 indexing, Bayesian math, and route handlers reside cleanly in `backend/main.py`.
