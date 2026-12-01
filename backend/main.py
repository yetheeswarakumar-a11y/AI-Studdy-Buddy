"""
Study Buddy — FastAPI backend
Single-file implementation per spec.
"""

from __future__ import annotations

import json
import math
import os
import random
import re
import sqlite3
import string
import time
from contextlib import contextmanager
from datetime import date, datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

load_dotenv(Path(__file__).resolve().parent / ".env")

GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
STUDY_MODEL: str = os.getenv("STUDY_MODEL", "gemini-3.6-flash")
STUDY_DB: str = os.getenv("STUDY_DB", "studybuddy.db")

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(title="Study Buddy")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

def _get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(STUDY_DB, timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def get_db():
    conn = _get_conn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with get_db() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS documents (
                id      INTEGER PRIMARY KEY AUTOINCREMENT,
                name    TEXT NOT NULL,
                created TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS chunks (
                id     INTEGER PRIMARY KEY AUTOINCREMENT,
                doc_id INTEGER NOT NULL,
                page   INTEGER NOT NULL,
                text   TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS topics (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                doc_id     INTEGER NOT NULL,
                name       TEXT NOT NULL,
                start_page INTEGER NOT NULL,
                end_page   INTEGER NOT NULL,
                a          REAL NOT NULL DEFAULT 1,
                b          REAL NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS quizzes (
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                doc_id    INTEGER NOT NULL,
                topic_id  INTEGER NOT NULL,
                questions TEXT NOT NULL,
                done      INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS answers (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                quiz_id  INTEGER NOT NULL,
                topic_id INTEGER NOT NULL,
                correct  INTEGER NOT NULL,
                ts       TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS misses (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                doc_id   INTEGER NOT NULL,
                topic_id INTEGER NOT NULL,
                q        TEXT NOT NULL,
                resolved INTEGER NOT NULL DEFAULT 0,
                ts       TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS summaries (
                topic_id INTEGER PRIMARY KEY,
                text     TEXT NOT NULL
            );
        """)


init_db()

# ---------------------------------------------------------------------------
# Gemini client (lazy)
# ---------------------------------------------------------------------------

_gemini_client = None


def get_gemini():
    global _gemini_client
    if _gemini_client is None:
        from google import genai
        from google.genai import types
        api_key = GEMINI_API_KEY or os.getenv("GEMINI_API_KEY", "")
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not set")
        _gemini_client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                timeout=20000,  # 20s per-call timeout
                retry_options=types.HttpRetryOptions(attempts=1),  # fail fast on 5xx/timeout
            ),
        )
    return _gemini_client


# ---------------------------------------------------------------------------
# LLM helpers
# ---------------------------------------------------------------------------

def _build_gen_config(types_mod, max_tokens: int, system: str | None, use_thinking_budget: bool):
    config_kwargs: dict[str, Any] = {"max_output_tokens": max_tokens}
    if system:
        config_kwargs["system_instruction"] = system
    if use_thinking_budget and "flash-lite" not in STUDY_MODEL.lower():
        config_kwargs["thinking_config"] = types_mod.ThinkingConfig(thinking_budget=0)
    return types_mod.GenerateContentConfig(**config_kwargs)


def llm_text(prompt: str, max_tokens: int = 1024, system: str | None = None) -> str:
    """Call LLM. Raises 502 on any failure."""
    t0 = time.perf_counter()
    try:
        from google.genai import types
        client = get_gemini()
        try:
            response = client.models.generate_content(
                model=STUDY_MODEL,
                contents=prompt,
                config=_build_gen_config(types, max_tokens, system, use_thinking_budget=True),
            )
        except Exception as inner_exc:
            # Some models (e.g., certain lite variants) reject thinking_budget=0 with 400
            if "INVALID_ARGUMENT" in str(inner_exc) or "400" in str(inner_exc):
                response = client.models.generate_content(
                    model=STUDY_MODEL,
                    contents=prompt,
                    config=_build_gen_config(types, max_tokens, system, use_thinking_budget=False),
                )
            else:
                raise
        text = response.text
        if not text:
            raise RuntimeError("Empty response from Gemini")
        dt = time.perf_counter() - t0
        print(f"[LLM] model={STUDY_MODEL} max_tokens={max_tokens} elapsed={dt:.2f}s status=ok", flush=True)
        return text
    except Exception as exc:
        dt = time.perf_counter() - t0
        print(f"[LLM] model={STUDY_MODEL} max_tokens={max_tokens} elapsed={dt:.2f}s status=error err={exc!r}", flush=True)
        raise HTTPException(502, "LLM call failed, try again") from exc


def _strip_fences(text: str) -> str:
    text = text.strip()
    text = re.sub(r"^```[a-z]*\n?", "", text)
    text = re.sub(r"\n?```$", "", text)
    return text.strip()


def llm_json(prompt: str, max_tokens: int = 2048, system: str | None = None) -> Any:
    """Call LLM and parse JSON. Retries up to 2 times. Raises 502."""
    last_exc: Exception | None = None
    for _attempt in range(3):
        try:
            raw = llm_text(prompt, max_tokens=max_tokens, system=system)
            return json.loads(_strip_fences(raw))
        except HTTPException:
            raise
        except Exception as exc:
            last_exc = exc
    raise HTTPException(502, "LLM call failed, try again") from last_exc


# ---------------------------------------------------------------------------
# BM25
# ---------------------------------------------------------------------------

BM25_K1 = 1.5
BM25_B = 0.75

# Cache: doc_id → {chunks, idf, avgdl, tf_per_chunk}
_bm25_cache: dict[int, dict] = {}


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z]+", text.lower())


def _build_bm25_index(doc_id: int) -> dict:
    with get_db() as db:
        rows = db.execute(
            "SELECT id, page, text FROM chunks WHERE doc_id=? ORDER BY id",
            (doc_id,)
        ).fetchall()

    chunks = [{"id": r["id"], "page": r["page"], "text": r["text"]} for r in rows]
    if not chunks:
        return {"chunks": [], "idf": {}, "avgdl": 0, "tf": []}

    tokenized = [_tokenize(c["text"]) for c in chunks]
    avgdl = sum(len(t) for t in tokenized) / len(tokenized)

    # DF
    df: dict[str, int] = {}
    for tokens in tokenized:
        for tok in set(tokens):
            df[tok] = df.get(tok, 0) + 1

    N = len(chunks)
    idf = {term: math.log((N - freq + 0.5) / (freq + 0.5) + 1) for term, freq in df.items()}

    # TF per chunk
    tf_list: list[dict[str, int]] = []
    for tokens in tokenized:
        tf: dict[str, int] = {}
        for tok in tokens:
            tf[tok] = tf.get(tok, 0) + 1
        tf_list.append(tf)

    return {"chunks": chunks, "idf": idf, "avgdl": avgdl, "tf": tf_list}


def _bm25_score(query_tokens: list[str], tf: dict[str, int], dl: int, avgdl: float, idf: dict) -> float:
    score = 0.0
    for tok in query_tokens:
        if tok not in idf:
            continue
        f = tf.get(tok, 0)
        num = f * (BM25_K1 + 1)
        den = f + BM25_K1 * (1 - BM25_B + BM25_B * dl / avgdl)
        score += idf[tok] * num / den
    return score


def bm25_retrieve(doc_id: int, query: str, top_k: int = 5) -> list[dict]:
    """Retrieve top_k chunks by BM25. Expands query with LLM keywords first."""
    if doc_id not in _bm25_cache:
        _bm25_cache[doc_id] = _build_bm25_index(doc_id)

    index = _bm25_cache[doc_id]
    if not index["chunks"]:
        return []

    # Expand query with LLM keywords (failure ignored)
    expanded_query = query
    try:
        kw_prompt = (
            f"List exactly 8 keywords or synonyms for this query. "
            f"Output only the words separated by spaces, no explanation.\n\nQuery: {query}"
        )
        kw_raw = llm_text(kw_prompt, max_tokens=60)
        expanded_query = query + " " + kw_raw
    except Exception:
        pass

    query_tokens = _tokenize(expanded_query)

    scores: list[tuple[float, dict]] = []
    for i, chunk in enumerate(index["chunks"]):
        dl = sum(index["tf"][i].values())
        score = _bm25_score(query_tokens, index["tf"][i], dl, index["avgdl"], index["idf"])
        if score > 0:
            scores.append((score, chunk))

    scores.sort(key=lambda x: x[0], reverse=True)
    return [c for _, c in scores[:top_k]]


# ---------------------------------------------------------------------------
# Text extraction helpers
# ---------------------------------------------------------------------------

MAX_FILE_SIZE = 20 * 1024 * 1024  # 20 MB


def extract_pages_pdf(data: bytes) -> list[tuple[int, str]]:
    """Returns [(page_number, text), ...] using original page numbers (1-based)."""
    try:
        from pypdf import PdfReader
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted:
            raise HTTPException(422, "Encrypted PDF not supported")
        pages = []
        for i, page in enumerate(reader.pages, start=1):
            text = page.extract_text() or ""
            text = text.strip()
            if text:
                pages.append((i, text))
        return pages
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, f"Could not read PDF: {exc}") from exc


def extract_pages_txt(data: bytes) -> list[tuple[int, str]]:
    """Split .txt into 350-word pseudo-pages."""
    try:
        text = data.decode("utf-8", errors="replace")
    except Exception as exc:
        raise HTTPException(422, f"Could not decode text file: {exc}") from exc
    words = text.split()
    pages = []
    page_num = 1
    for i in range(0, len(words), 350):
        chunk_words = words[i : i + 350]
        pages.append((page_num, " ".join(chunk_words)))
        page_num += 1
    return pages


def chunk_pages(pages: list[tuple[int, str]]) -> list[tuple[int, str]]:
    """Chunk each page into 160-word windows with step 120. Drop <15 words."""
    result = []
    for page_num, text in pages:
        words = text.split()
        if len(words) < 15:
            continue
        start = 0
        while start < len(words):
            window = words[start : start + 160]
            if len(window) >= 15:
                result.append((page_num, " ".join(window)))
            start += 120
    return result


# ---------------------------------------------------------------------------
# Topic detection
# ---------------------------------------------------------------------------

def detect_topics(doc_id: int, pages: list[tuple[int, str]]) -> tuple[list[dict], bool]:
    """Detect 4-12 topics via LLM. Returns (topics, used_fallback)."""
    t0 = time.perf_counter()
    # Keep preview small and fast (first 160 chars per page, max 4000 total)
    preview_parts = []
    total_chars = 0
    for page_num, text in pages:
        snippet = " ".join(text[:160].split())
        part = f"p{page_num}: {snippet}"
        if total_chars + len(part) > 4000:
            break
        preview_parts.append(part)
        total_chars += len(part)

    page_nums = [p for p, _ in pages]
    min_page = min(page_nums)
    max_page = max(page_nums)
    min_topics = min(4, len(pages))

    preview = "\n".join(preview_parts)
    prompt = (
        f"Identify {min_topics}-12 coherent study topics covering pages {min_page}-{max_page} in order.\n\n"
        f"{preview}\n\n"
        f"Return ONLY a JSON array: [{{\"name\": str, \"start\": int, \"end\": int}}]."
    )

    def fallback_topics() -> list[dict]:
        topics = []
        i = 0
        while i < len(pages):
            group = pages[i : i + 4]
            g_pages = [p for p, _ in group]
            topics.append({
                "name": f"Section {len(topics)+1}",
                "start": min(g_pages),
                "end": max(g_pages),
            })
            i += 4
        return topics

    try:
        # Single fast attempt on topic detection so upload never hangs on JSON retries
        result = llm_json(prompt, max_tokens=512)
        if not isinstance(result, list):
            raise ValueError("Not a list")

        # Validate
        validated = []
        for item in result:
            if not isinstance(item, dict):
                raise ValueError("Item not dict")
            name = item.get("name")
            start = item.get("start")
            end = item.get("end")
            if not isinstance(name, str) or not name.strip():
                raise ValueError("Bad name")
            if not isinstance(start, int) or not isinstance(end, int):
                raise ValueError("Bad page numbers")
            if start < min_page or end > max_page or start > end:
                raise ValueError(f"Page range out of bounds: {start}-{end}")
            validated.append({"name": name.strip(), "start": start, "end": end})

        if len(validated) < min_topics or len(validated) > 12:
            raise ValueError(f"Got {len(validated)} topics, need {min_topics}-12")

        print(f"[TOPICS] doc={doc_id} llm_ok count={len(validated)} elapsed={time.perf_counter()-t0:.2f}s", flush=True)
        return validated, False

    except Exception as exc:
        fb = fallback_topics()
        print(f"[TOPICS] doc={doc_id} fallback count={len(fb)} elapsed={time.perf_counter()-t0:.2f}s reason={exc!r}", flush=True)
        return fb, True


# ---------------------------------------------------------------------------
# Citation parsing
# ---------------------------------------------------------------------------

def parse_cited_pages(text: str) -> list[int]:
    """Parse [p3], [p3, p5], [p3-5] etc. from text."""
    pages = []
    # Match [p...] groups
    for group in re.findall(r"\[p([^\]]+)\]", text, re.IGNORECASE):
        # Could be "3, 5" or "3-5" or "3"
        # Split on commas first
        for part in group.split(","):
            part = part.strip()
            # Range?
            m = re.match(r"(\d+)\s*[-–]\s*(\d+)", part)
            if m:
                pages.extend(range(int(m.group(1)), int(m.group(2)) + 1))
            else:
                m2 = re.match(r"(\d+)", part)
                if m2:
                    pages.append(int(m2.group(1)))
    return list(set(pages))


# ---------------------------------------------------------------------------
# Topic helper
# ---------------------------------------------------------------------------

def _topic_dict(row) -> dict:
    a = row["a"]
    b = row["b"]
    mastery = a / (a + b)
    confidence = 1 - min(1.0, 2 / (a + b))
    priority = 0.7 * (1 - mastery) + 0.3 * (1 - confidence)
    return {
        "topic_id": row["id"],
        "name": row["name"],
        "start_page": row["start_page"],
        "end_page": row["end_page"],
        "mastery": round(mastery, 3),
        "confidence": round(confidence, 3),
        "priority": round(priority, 3),
    }


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/documents")
def list_documents():
    with get_db() as db:
        rows = db.execute(
            "SELECT id, name, created FROM documents ORDER BY created DESC"
        ).fetchall()
    return [{"id": r["id"], "name": r["name"], "created": r["created"]} for r in rows]


@app.post("/documents")
def upload_document(file: UploadFile = File(...)):
    t_start = time.perf_counter()
    data = file.file.read()
    t_read = time.perf_counter()
    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(422, "File exceeds 20MB limit")

    filename = file.filename or "upload"
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext == "pdf":
        pages = extract_pages_pdf(data)
    elif ext == "txt":
        pages = extract_pages_txt(data)
    else:
        # Try as text
        pages = extract_pages_txt(data)
    t_extract = time.perf_counter()

    if not pages:
        raise HTTPException(422, "No extractable text found in document")

    created = datetime.now(timezone.utc).isoformat()
    chunks_data = chunk_pages(pages)
    t_chunk = time.perf_counter()

    with get_db() as db:
        cur = db.execute(
            "INSERT INTO documents (name, created) VALUES (?, ?)",
            (filename, created),
        )
        doc_id = cur.lastrowid

        db.executemany(
            "INSERT INTO chunks (doc_id, page, text) VALUES (?, ?, ?)",
            [(doc_id, page, text) for page, text in chunks_data],
        )

    # Detect topics outside DB lock so SQLite isn't held during LLM call
    t_topic_start = time.perf_counter()
    topics, topics_fallback = detect_topics(doc_id, pages)
    t_topic_end = time.perf_counter()

    with get_db() as db:
        topic_rows = []
        for t in topics:
            cur2 = db.execute(
                "INSERT INTO topics (doc_id, name, start_page, end_page, a, b) VALUES (?, ?, ?, ?, 1, 1)",
                (doc_id, t["name"], t["start"], t["end"]),
            )
            topic_rows.append({
                "topic_id": cur2.lastrowid,
                "name": t["name"],
                "start_page": t["start"],
                "end_page": t["end"],
            })

    # Invalidate cache
    _bm25_cache.pop(doc_id, None)
    t_end = time.perf_counter()
    print(
        f"[UPLOAD] file={filename!r} pages={len(pages)} chunks={len(chunks_data)} "
        f"read={t_read-t_start:.3f}s extract={t_extract-t_read:.3f}s chunk={t_chunk-t_extract:.3f}s "
        f"topics={t_topic_end-t_topic_start:.3f}s total={t_end-t_start:.3f}s fallback={topics_fallback}",
        flush=True,
    )

    return {
        "id": doc_id,
        "name": filename,
        "created": created,
        "topics": topic_rows,
        "topics_fallback": topics_fallback,
    }


@app.delete("/documents/{doc_id}")
def delete_document(doc_id: int):
    with get_db() as db:
        row = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Document not found")
        # Cascade
        db.execute("DELETE FROM summaries WHERE topic_id IN (SELECT id FROM topics WHERE doc_id=?)", (doc_id,))
        db.execute("DELETE FROM misses WHERE doc_id=?", (doc_id,))
        db.execute("DELETE FROM answers WHERE quiz_id IN (SELECT id FROM quizzes WHERE doc_id=?)", (doc_id,))
        db.execute("DELETE FROM quizzes WHERE doc_id=?", (doc_id,))
        db.execute("DELETE FROM topics WHERE doc_id=?", (doc_id,))
        db.execute("DELETE FROM chunks WHERE doc_id=?", (doc_id,))
        db.execute("DELETE FROM documents WHERE id=?", (doc_id,))

    _bm25_cache.pop(doc_id, None)
    return {"ok": True}


class AskBody(BaseModel):
    question: str


@app.post("/documents/{doc_id}/ask")
def ask_question(doc_id: int, body: AskBody):
    if not body.question.strip():
        raise HTTPException(422, "Question cannot be empty")

    # Check doc exists
    with get_db() as db:
        doc = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")

    hits = bm25_retrieve(doc_id, body.question)
    if not hits:
        return {"found": False, "answer": "", "sources": [], "unverified_pages": []}

    # Build context
    excerpts = "\n\n".join(f"[p{h['page']}] {h['text']}" for h in hits)
    retrieved_pages = {h["page"] for h in hits}

    prompt = (
        f"Answer the question using ONLY the excerpts below. "
        f"Cite pages inline as [p3]. "
        f"If the excerpts do not contain the answer, reply exactly: NOT_FOUND\n\n"
        f"Excerpts:\n{excerpts}\n\nQuestion: {body.question}"
    )
    answer = llm_text(prompt, max_tokens=1024)

    if answer.strip() == "NOT_FOUND":
        return {"found": False, "answer": "", "sources": [], "unverified_pages": []}

    cited = parse_cited_pages(answer)
    unverified = [p for p in cited if p not in retrieved_pages]

    sources = [{"page": h["page"], "text": h["text"]} for h in hits]
    return {
        "found": True,
        "answer": answer,
        "sources": sources,
        "unverified_pages": unverified,
    }


class QuizBody(BaseModel):
    topic_id: int


def _shuffle_question(q: dict) -> dict:
    """Shuffle options and remap answer index. Modifies a copy."""
    q = dict(q)
    options = list(q["options"])
    correct_text = options[q["answer"]]
    combined = list(enumerate(options))
    random.shuffle(combined)
    new_options = [text for _, text in combined]
    new_answer = next(i for i, (_, text) in enumerate(combined) if text == correct_text)
    q["options"] = new_options
    q["answer"] = new_answer
    return q


@app.post("/documents/{doc_id}/quiz")
def create_quiz(doc_id: int, body: QuizBody):
    with get_db() as db:
        doc = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")

        topic = db.execute(
            "SELECT * FROM topics WHERE id=? AND doc_id=?", (body.topic_id, doc_id)
        ).fetchone()
        if not topic:
            raise HTTPException(404, "Topic not found")

        # Sample up to 12 chunks from topic's page range
        chunk_rows = db.execute(
            "SELECT id, page, text FROM chunks WHERE doc_id=? AND page>=? AND page<=? ORDER BY id LIMIT 12",
            (doc_id, topic["start_page"], topic["end_page"]),
        ).fetchall()

        if not chunk_rows:
            raise HTTPException(422, "No content found for this topic")

        # Last 15 questions for this topic
        past_rows = db.execute(
            """SELECT questions FROM quizzes WHERE topic_id=? ORDER BY id DESC LIMIT 15""",
            (body.topic_id,),
        ).fetchall()

    # Build context
    context = "\n\n".join(f"[p{r['page']}] {r['text']}" for r in chunk_rows)

    past_qs: list[str] = []
    for row in past_rows:
        try:
            qs = json.loads(row["questions"])
            if isinstance(qs, dict) and "questions" in qs:
                qs = qs["questions"]
            if isinstance(qs, list):
                past_qs.extend(q.get("q", "") for q in qs)
        except Exception:
            pass
    past_qs = past_qs[:15]

    past_section = ""
    if past_qs:
        past_section = "\n\nDo NOT repeat these questions:\n" + "\n".join(f"- {q}" for q in past_qs)

    prompt = (
        f"Based on the following study material, write exactly 5 multiple-choice questions: "
        f"2 easy, 2 medium, 1 hard.\n\n"
        f"Return ONLY a JSON array of 5 objects, each with keys:\n"
        f"  q (string), options (array of exactly 4 strings), answer (integer 0-3), "
        f"why (one-sentence explanation), page (integer or null), level (easy|medium|hard)\n\n"
        f"Material:\n{context}"
        f"{past_section}"
    )

    raw = llm_json(prompt, max_tokens=2048)

    # Accept dict wrapper
    if isinstance(raw, dict) and "questions" in raw:
        raw = raw["questions"]

    if not isinstance(raw, list):
        raise HTTPException(502, "LLM call failed, try again")

    validated_questions = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        q_text = item.get("q")
        options = item.get("options")
        answer = item.get("answer")
        why = item.get("why")
        page = item.get("page")
        level = item.get("level", "medium")

        # Validate
        if not isinstance(q_text, str) or not q_text.strip():
            continue
        if not isinstance(options, list) or len(options) != 4:
            continue
        if not isinstance(answer, int) or answer not in range(4):
            continue
        if not isinstance(why, str) or not why.strip():
            continue
        if level not in ("easy", "medium", "hard"):
            level = "medium"

        # Null page outside range
        if page is not None:
            if not isinstance(page, int) or page < topic["start_page"] or page > topic["end_page"]:
                page = None

        validated_questions.append({
            "q": q_text.strip(),
            "options": [str(o) for o in options],
            "answer": answer,
            "why": why.strip(),
            "page": page,
            "level": level,
        })

    if not validated_questions:
        raise HTTPException(502, "LLM call failed, try again")

    # Shuffle options
    shuffled = [_shuffle_question(q) for q in validated_questions]

    # Store with answers in DB
    with get_db() as db:
        cur = db.execute(
            "INSERT INTO quizzes (doc_id, topic_id, questions, done) VALUES (?, ?, ?, 0)",
            (doc_id, body.topic_id, json.dumps(shuffled)),
        )
        quiz_id = cur.lastrowid

    # Return without answers
    return {
        "quiz_id": quiz_id,
        "topic_id": body.topic_id,
        "review": False,
        "questions": [
            {
                "index": i,
                "q": q["q"],
                "options": q["options"],
                "level": q["level"],
            }
            for i, q in enumerate(shuffled)
        ],
    }


class SubmitBody(BaseModel):
    answers: list[int]


@app.post("/quizzes/{quiz_id}/submit")
def submit_quiz(quiz_id: int, body: SubmitBody):
    with get_db() as db:
        quiz = db.execute("SELECT * FROM quizzes WHERE id=?", (quiz_id,)).fetchone()
        if not quiz:
            raise HTTPException(404, "Quiz not found")
        if quiz["done"]:
            raise HTTPException(409, "Quiz already submitted")

        questions = json.loads(quiz["questions"])
        if len(body.answers) != len(questions):
            raise HTTPException(422, f"Expected {len(questions)} answers, got {len(body.answers)}")
        if any(a not in range(4) for a in body.answers):
            raise HTTPException(422, "All answers must be 0-3")

        topic_id = quiz["topic_id"]
        doc_id = quiz["doc_id"]

        # Determine if review quiz (questions came from misses)
        is_review = bool(quiz["done"] == 0 and any("_miss_id" in str(q) for q in questions))
        # Actually check by reviewing miss flag stored in question
        # We'll check the question's _miss_id field
        is_review_quiz = any("_miss_id" in q for q in questions)

        topic_row = db.execute("SELECT * FROM topics WHERE id=?", (topic_id,)).fetchone()
        a = topic_row["a"]
        b = topic_row["b"]

        # Decay
        a = 1 + (a - 1) * 0.9
        b = 1 + (b - 1) * 0.9

        ts_now = datetime.now(timezone.utc).isoformat()
        score = 0
        results = []

        for i, (q, user_ans) in enumerate(zip(questions, body.answers)):
            correct_index = q["answer"]
            is_correct = user_ans == correct_index
            if is_correct:
                score += 1
            level = q.get("level", "medium")
            w = 1.5 if level == "hard" else 1.0
            if is_correct:
                a += w
            else:
                b += w

            # Record answer
            db.execute(
                "INSERT INTO answers (quiz_id, topic_id, correct, ts) VALUES (?, ?, ?, ?)",
                (quiz_id, topic_id, 1 if is_correct else 0, ts_now),
            )

            # Misses handling
            miss_id = q.get("_miss_id")
            if not is_correct and not miss_id:
                # Insert miss (not a review question)
                db.execute(
                    "INSERT INTO misses (doc_id, topic_id, q, resolved, ts) VALUES (?, ?, ?, 0, ?)",
                    (doc_id, topic_id, json.dumps(q), ts_now),
                )
            elif is_correct and miss_id:
                # Mark miss resolved
                db.execute(
                    "UPDATE misses SET resolved=1 WHERE id=?",
                    (miss_id,),
                )

            results.append({
                "correct": is_correct,
                "correct_index": correct_index,
                "why": q.get("why", ""),
                "page": q.get("page"),
            })

        # Update topic Beta params
        db.execute(
            "UPDATE topics SET a=?, b=? WHERE id=?",
            (a, b, topic_id),
        )
        # Mark quiz done
        db.execute("UPDATE quizzes SET done=1 WHERE id=?", (quiz_id,))

        # Fetch updated topic
        updated_topic = db.execute("SELECT * FROM topics WHERE id=?", (topic_id,)).fetchone()

    return {
        "score": score,
        "total": len(questions),
        "results": results,
        "topic": _topic_dict(updated_topic),
    }


class ReviewBody(BaseModel):
    topic_id: Optional[int] = None


@app.post("/documents/{doc_id}/review")
def create_review(doc_id: int, body: ReviewBody):
    with get_db() as db:
        doc = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")

        # Find topic with most unresolved misses
        if body.topic_id is not None:
            # Use specific topic
            miss_rows = db.execute(
                "SELECT * FROM misses WHERE doc_id=? AND topic_id=? AND resolved=0 ORDER BY id DESC LIMIT 5",
                (doc_id, body.topic_id),
            ).fetchall()
            if not miss_rows:
                raise HTTPException(404, "no mistakes to review")
            topic_id = body.topic_id
        else:
            # Find topic with most misses
            agg = db.execute(
                "SELECT topic_id, COUNT(*) as cnt FROM misses WHERE doc_id=? AND resolved=0 GROUP BY topic_id ORDER BY cnt DESC LIMIT 1",
                (doc_id,),
            ).fetchone()
            if not agg:
                raise HTTPException(404, "no mistakes to review")
            topic_id = agg["topic_id"]
            miss_rows = db.execute(
                "SELECT * FROM misses WHERE doc_id=? AND topic_id=? AND resolved=0 ORDER BY id DESC LIMIT 5",
                (doc_id, topic_id),
            ).fetchall()

    questions = []
    for row in miss_rows:
        q = json.loads(row["q"])
        q["_miss_id"] = row["id"]
        questions.append(q)

    if not questions:
        raise HTTPException(404, "no mistakes to review")

    # Shuffle options for each question
    shuffled = [_shuffle_question(q) for q in questions]

    with get_db() as db:
        cur = db.execute(
            "INSERT INTO quizzes (doc_id, topic_id, questions, done) VALUES (?, ?, ?, 0)",
            (doc_id, topic_id, json.dumps(shuffled)),
        )
        quiz_id = cur.lastrowid

    return {
        "quiz_id": quiz_id,
        "topic_id": topic_id,
        "review": True,
        "questions": [
            {
                "index": i,
                "q": q["q"],
                "options": q["options"],
                "level": q.get("level", "medium"),
            }
            for i, q in enumerate(shuffled)
        ],
    }


@app.get("/documents/{doc_id}/progress")
def get_progress(doc_id: int):
    with get_db() as db:
        doc = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")

        topic_rows = db.execute(
            "SELECT * FROM topics WHERE doc_id=? ORDER BY start_page", (doc_id,)
        ).fetchall()

        answered = db.execute(
            "SELECT COUNT(*) as cnt FROM answers WHERE quiz_id IN (SELECT id FROM quizzes WHERE doc_id=?)",
            (doc_id,),
        ).fetchone()["cnt"]

        mistakes_open = db.execute(
            "SELECT COUNT(*) as cnt FROM misses WHERE doc_id=? AND resolved=0", (doc_id,)
        ).fetchone()["cnt"]

    topics_data = [_topic_dict(r) for r in topic_rows]

    # Readiness = page-weighted average of mastery*confidence
    total_pages = 0
    weighted_sum = 0.0
    for t, row in zip(topics_data, topic_rows):
        page_count = row["end_page"] - row["start_page"] + 1
        total_pages += page_count
        weighted_sum += t["mastery"] * t["confidence"] * page_count

    readiness = round(weighted_sum / total_pages, 3) if total_pages > 0 else 0.0

    # Weak topics: top 3 by priority desc
    sorted_by_priority = sorted(topics_data, key=lambda t: t["priority"], reverse=True)
    weak_topic_ids = [t["topic_id"] for t in sorted_by_priority[:3]]
    suggested_topic_id = sorted_by_priority[0]["topic_id"] if sorted_by_priority else None

    return {
        "topics": topics_data,
        "answered": answered,
        "readiness": readiness,
        "mistakes_open": mistakes_open,
        "weak_topic_ids": weak_topic_ids,
        "suggested_topic_id": suggested_topic_id,
    }


@app.get("/documents/{doc_id}/plan")
def get_plan(doc_id: int, exam: str, hours: float):
    with get_db() as db:
        doc = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")

        topic_rows = db.execute(
            "SELECT * FROM topics WHERE doc_id=? ORDER BY start_page", (doc_id,)
        ).fetchall()

    # Validate hours
    if hours <= 0 or hours > 16:
        raise HTTPException(422, "hours must be in (0, 16]")

    # Validate exam date
    try:
        exam_date = date.fromisoformat(exam)
    except ValueError:
        raise HTTPException(422, "Invalid exam date format, use YYYY-MM-DD")

    today = date.today()
    if exam_date <= today:
        raise HTTPException(422, "Exam date must be in the future")

    days_until = (exam_date - today).days
    days = max(days_until, 1)
    daily_budget = hours * 60  # minutes

    topics_data = [_topic_dict(r) for r in topic_rows]

    # Sort by priority descending (weakest first)
    sorted_topics = sorted(zip(topics_data, topic_rows), key=lambda x: x[0]["priority"], reverse=True)

    # Compute weights
    weighted_topics = []
    for t_data, t_row in sorted_topics:
        page_count = t_row["end_page"] - t_row["start_page"] + 1
        weight = t_data["priority"] * math.sqrt(page_count)
        weighted_topics.append((t_data, weight))

    total_weight = sum(w for _, w in weighted_topics)

    rows = []
    current_day = 0
    day_minutes_used = 0.0

    for t_data, weight in weighted_topics:
        share = (weight / total_weight) * daily_budget * days if total_weight > 0 else daily_budget
        learn_mins = _round5(share * 0.6)
        quiz_mins = _round5(share * 0.4)

        for activity, mins in [("Learn", learn_mins), ("Quiz + review", quiz_mins)]:
            remaining = mins
            while remaining > 0:
                if day_minutes_used >= daily_budget:
                    current_day += 1
                    day_minutes_used = 0.0
                available = daily_budget - day_minutes_used
                block = min(remaining, available)
                block = _round5(block)
                if block <= 0:
                    break
                day_date = today.fromordinal(today.toordinal() + current_day)
                rows.append({
                    "date": day_date.isoformat(),
                    "topic_id": t_data["topic_id"],
                    "topic": t_data["name"],
                    "activity": activity,
                    "minutes": int(block),
                })
                day_minutes_used += block
                remaining -= block

    return {"days": days, "rows": rows}


def _round5(minutes: float) -> int:
    """Round to nearest 5 minutes."""
    return max(5, round(minutes / 5) * 5)


@app.get("/documents/{doc_id}/topics/{topic_id}/summary")
def get_summary(doc_id: int, topic_id: int):
    with get_db() as db:
        doc = db.execute("SELECT id FROM documents WHERE id=?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(404, "Document not found")

        topic = db.execute(
            "SELECT * FROM topics WHERE id=? AND doc_id=?", (topic_id, doc_id)
        ).fetchone()
        if not topic:
            raise HTTPException(404, "Topic not found")

        # Check cache
        cached = db.execute(
            "SELECT text FROM summaries WHERE topic_id=?", (topic_id,)
        ).fetchone()

        if cached:
            summary_text = cached["text"]
            cited = parse_cited_pages(summary_text)
            # Get page set from chunks in range
            chunk_pages_set = {
                r["page"] for r in db.execute(
                    "SELECT DISTINCT page FROM chunks WHERE doc_id=? AND page>=? AND page<=?",
                    (doc_id, topic["start_page"], topic["end_page"]),
                ).fetchall()
            }
            unverified = [p for p in cited if p not in chunk_pages_set]
            return {
                "topic_id": topic_id,
                "name": topic["name"],
                "summary": summary_text,
                "unverified_pages": unverified,
            }

        # Build context from topic chunks
        chunk_rows = db.execute(
            "SELECT page, text FROM chunks WHERE doc_id=? AND page>=? AND page<=? ORDER BY page, id",
            (doc_id, topic["start_page"], topic["end_page"]),
        ).fetchall()
        chunk_pages_set = {r["page"] for r in chunk_rows}

    context = "\n\n".join(f"[p{r['page']}] {r['text']}" for r in chunk_rows)
    prompt = (
        f"Write a summary of the topic '{topic['name']}' in 6-10 markdown bullet points. "
        f"Use ONLY the notes provided. Cite page numbers inline as [p#].\n\n"
        f"Notes:\n{context}"
    )
    summary_text = llm_text(prompt, max_tokens=1024)

    with get_db() as db:
        db.execute(
            "INSERT OR REPLACE INTO summaries (topic_id, text) VALUES (?, ?)",
            (topic_id, summary_text),
        )

    cited = parse_cited_pages(summary_text)
    unverified = [p for p in cited if p not in chunk_pages_set]

    return {
        "topic_id": topic_id,
        "name": topic["name"],
        "summary": summary_text,
        "unverified_pages": unverified,
    }
