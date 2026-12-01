"""
Smoke tests for Study Buddy backend.
Runs offline using FastAPI TestClient with LLM mocked.
Prints PASS/FAIL per check. Exits non-zero on any failure.
"""

import json
import os
import sys
import io
import re
import tempfile
import unittest.mock as mock
from datetime import date, timedelta

# Use a temp DB for tests
os.environ.setdefault("GEMINI_API_KEY", "test-key")
_tmpdb = tempfile.mktemp(suffix=".db")
os.environ["STUDY_DB"] = _tmpdb

# Ensure both project root and backend dir are in sys.path
_backend_dir = os.path.dirname(os.path.abspath(__file__))
_root_dir = os.path.dirname(_backend_dir)
if _root_dir not in sys.path:
    sys.path.insert(0, _root_dir)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

# Patch before importing main so the lazy client uses our fake key
import importlib
try:
    import backend.main as main_module  # noqa: E402
except ImportError:
    import main as main_module  # noqa: E402

# Re-init the DB for the temp file
main_module.STUDY_DB = _tmpdb
main_module.init_db()

from fastapi.testclient import TestClient  # noqa: E402

app = main_module.app
client = TestClient(app, raise_server_exceptions=True)

PASS = []
FAIL = []


def check(name: str, cond: bool, detail: str = ""):
    if cond:
        PASS.append(name)
        print(f"  PASS  {name}")
    else:
        FAIL.append(name)
        print(f"  FAIL  {name}" + (f" — {detail}" if detail else ""))


# ---------------------------------------------------------------------------
# LLM mock helpers
# ---------------------------------------------------------------------------

FAKE_TOPICS = json.dumps([
    {"name": "Introduction", "start": 1, "end": 2},
    {"name": "Core Concepts", "start": 3, "end": 4},
    {"name": "Advanced Topics", "start": 5, "end": 6},
    {"name": "Summary", "start": 7, "end": 8},
])

FAKE_QUESTIONS = json.dumps([
    {
        "q": "What is 2+2?",
        "options": ["1", "2", "3", "4"],
        "answer": 3,
        "why": "Basic arithmetic.",
        "page": 1,
        "level": "easy",
    },
    {
        "q": "What color is the sky?",
        "options": ["red", "blue", "green", "yellow"],
        "answer": 1,
        "why": "Sky appears blue due to scattering.",
        "page": 2,
        "level": "easy",
    },
    {
        "q": "Capital of France?",
        "options": ["London", "Berlin", "Paris", "Madrid"],
        "answer": 2,
        "why": "Paris is the capital.",
        "page": 2,
        "level": "medium",
    },
    {
        "q": "Speed of light?",
        "options": ["3e8 m/s", "3e6 m/s", "3e10 m/s", "3e4 m/s"],
        "answer": 0,
        "why": "Speed of light in vacuum.",
        "page": 1,
        "level": "medium",
    },
    {
        "q": "Hardest natural substance?",
        "options": ["Gold", "Iron", "Diamond", "Quartz"],
        "answer": 2,
        "why": "Diamond is the hardest known natural material.",
        "page": 2,
        "level": "hard",
    },
])

FAKE_SUMMARY = "- Topic summary bullet [p1]\n- Another point [p2]\n- More detail [p3]"


def make_llm_text_side_effect(*, topics=FAKE_TOPICS, questions=FAKE_QUESTIONS, summary=FAKE_SUMMARY, ask_answer="The answer is 42 [p1]", keywords="alpha beta gamma delta epsilon zeta eta theta"):
    """Returns a side_effect function for llm_text."""
    def side_effect(prompt, max_tokens=1024, system=None):
        p = prompt.lower()
        if "keywords" in p or "synonyms" in p:
            return keywords
        if "bullet" in p or "summary" in p:
            return summary
        if "answer the question" in p:
            return ask_answer
        # Default
        return "generic response"
    return side_effect


def make_llm_json_side_effect(*, topics=FAKE_TOPICS, questions=FAKE_QUESTIONS):
    def side_effect(prompt, max_tokens=2048, system=None):
        p = prompt.lower()
        if "topic" in p or "coherent topics" in p or "preview" in p:
            return json.loads(topics)
        if "multiple-choice" in p or "mcq" in p or "5 mcqs" in p or "5 multiple" in p or "study material" in p:
            return json.loads(questions)
        return []
    return side_effect


# ---------------------------------------------------------------------------
# Utility
# ---------------------------------------------------------------------------

def make_txt_file(content: str = None) -> bytes:
    if content is None:
        # Generate ~700 words across 2 pseudo-pages
        words = " ".join(f"word{i}" for i in range(700))
        content = words
    return content.encode()


def upload_doc(content: bytes = None, filename: str = "test.txt") -> dict:
    if content is None:
        content = make_txt_file()
    files = {"file": (filename, io.BytesIO(content), "text/plain")}
    r = client.post("/documents", files=files)
    r.raise_for_status()
    return r.json()


# ---------------------------------------------------------------------------
# Test 1: Health check
# ---------------------------------------------------------------------------

print("\n[1] Health check")
r = client.get("/health")
check("health returns 200", r.status_code == 200)
check("health body ok", r.json() == {"status": "ok"})

# ---------------------------------------------------------------------------
# Test 2 & 3: Upload .txt successfully, returns topics
# ---------------------------------------------------------------------------

print("\n[2-3] Upload .txt")
with mock.patch.object(main_module, "llm_text", side_effect=make_llm_text_side_effect()), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):

    content = make_txt_file()
    files = {"file": ("notes.txt", io.BytesIO(content), "text/plain")}
    r = client.post("/documents", files=files)

check("upload returns 200", r.status_code == 200, str(r.text))
doc = r.json()
check("upload returns id", "id" in doc)
check("upload returns topics", "topics" in doc and len(doc["topics"]) > 0, str(doc))
doc_id = doc["id"]

# ---------------------------------------------------------------------------
# Test 4 & 5: Ask question — answer found, citation verification
# ---------------------------------------------------------------------------

print("\n[4-5] Ask question")

# First, we need a document to ask about
# Already uploaded above. Let's ask a question.

# Case 1: good answer with verified citation
def _llm_text_ask_verified(prompt, max_tokens=1024, system=None):
    p = prompt.lower()
    if "keywords" in p or "synonyms" in p:
        return "word1 word2 word3 word4 word5 word6 word7 word8"
    if "answer the question" in p:
        return "The answer is here [p1]"
    return "generic"

with mock.patch.object(main_module, "llm_text", side_effect=_llm_text_ask_verified), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):
    r = client.post(f"/documents/{doc_id}/ask", json={"question": "word1 word2 word3"})

check("ask returns 200", r.status_code == 200, str(r.text))
ask_resp = r.json()
check("ask found=True or False present", "found" in ask_resp)

# Case 2: unverified citation (cite page 999 which is not in retrieved set)
def _llm_text_ask_unverified(prompt, max_tokens=1024, system=None):
    p = prompt.lower()
    if "keywords" in p or "synonyms" in p:
        return "word1 word2 word3 word4 word5 word6 word7 word8"
    if "answer the question" in p:
        return "See page [p999] for details."
    return "generic"

with mock.patch.object(main_module, "llm_text", side_effect=_llm_text_ask_unverified), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):
    r2 = client.post(f"/documents/{doc_id}/ask", json={"question": "word1 word2 word3"})

r2_data = r2.json()
check("unverified pages flagged", r2_data.get("unverified_pages") and 999 in r2_data["unverified_pages"],
      str(r2_data))

# ---------------------------------------------------------------------------
# Test 6: No answers leaked before submit (quiz response)
# ---------------------------------------------------------------------------

print("\n[6] Quiz — no answer key leaked")

# Get a topic_id
with mock.patch.object(main_module, "llm_text", side_effect=make_llm_text_side_effect()), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):

    topics_r = client.get("/documents")
    # Get topics from the uploaded doc
    with main_module.get_db() as db:
        topic_row = db.execute("SELECT id FROM topics WHERE doc_id=? LIMIT 1", (doc_id,)).fetchone()
    topic_id = topic_row["id"]

    r_quiz = client.post(f"/documents/{doc_id}/quiz", json={"topic_id": topic_id})

check("quiz returns 200", r_quiz.status_code == 200, str(r_quiz.text))
quiz_resp = r_quiz.json()
check("quiz has quiz_id", "quiz_id" in quiz_resp)
check("quiz review=false", quiz_resp.get("review") == False)

# Check no "answer" key in question objects
qs = quiz_resp.get("questions", [])
no_answer_leaked = all("answer" not in q for q in qs)
check("no answer key in quiz questions", no_answer_leaked, str(qs[:1]))

quiz_id = quiz_resp["quiz_id"]

# ---------------------------------------------------------------------------
# Test 7: Shuffle and page nulling (page outside range → null)
# ---------------------------------------------------------------------------

print("\n[7] Shuffle & page nulling")

# Create a fresh upload and quiz with a question having page outside range
OUT_OF_RANGE_QUESTIONS = json.dumps([
    {"q": "Q1?", "options": ["A","B","C","D"], "answer": 0, "why": "Because.", "page": 9999, "level": "easy"},
    {"q": "Q2?", "options": ["A","B","C","D"], "answer": 1, "why": "Because.", "page": 1, "level": "easy"},
    {"q": "Q3?", "options": ["A","B","C","D"], "answer": 2, "why": "Because.", "page": 2, "level": "medium"},
    {"q": "Q4?", "options": ["A","B","C","D"], "answer": 3, "why": "Because.", "page": 1, "level": "medium"},
    {"q": "Q5?", "options": ["A","B","C","D"], "answer": 0, "why": "Because.", "page": 2, "level": "hard"},
])

def _llm_json_out_of_range(prompt, max_tokens=2048, system=None):
    p = prompt.lower()
    if "topic" in p or "coherent" in p or "preview" in p:
        return json.loads(FAKE_TOPICS)
    return json.loads(OUT_OF_RANGE_QUESTIONS)

with mock.patch.object(main_module, "llm_text", side_effect=make_llm_text_side_effect()), \
     mock.patch.object(main_module, "llm_json", side_effect=_llm_json_out_of_range):

    # Upload fresh doc
    files2 = {"file": ("notes2.txt", io.BytesIO(make_txt_file()), "text/plain")}
    r_up2 = client.post("/documents", files=files2)
    doc2_id = r_up2.json()["id"]

    with main_module.get_db() as db:
        t2 = db.execute("SELECT id FROM topics WHERE doc_id=? LIMIT 1", (doc2_id,)).fetchone()
    topic2_id = t2["id"]

    r_q2 = client.post(f"/documents/{doc2_id}/quiz", json={"topic_id": topic2_id})

check("second quiz 200", r_q2.status_code == 200, str(r_q2.text))
q2_resp = r_q2.json()
# Check that page 9999 was nulled
pages_in_q2 = []
# We need to look at DB since we don't return page in response... actually spec says stored in DB
# But we can check: the first question should have page=null (we return index, q, options, level but NOT page in response)
# Actually the spec says response is {index, q, options, level} — page is NOT in response
# We verify by checking the stored questions in DB
with main_module.get_db() as db:
    stored = db.execute("SELECT questions FROM quizzes WHERE id=?", (q2_resp["quiz_id"],)).fetchone()
stored_qs = json.loads(stored["questions"])
pages = [sq.get("page") for sq in stored_qs]
check("page 9999 nulled", None in pages or pages[0] is None, f"pages={pages}")

# ---------------------------------------------------------------------------
# Test 8: Submit scoring correct
# ---------------------------------------------------------------------------

print("\n[8] Submit quiz — correct scoring")

# Use quiz_id from test 6
# We need to know which answers are correct
with main_module.get_db() as db:
    stored_quiz = db.execute("SELECT questions FROM quizzes WHERE id=?", (quiz_id,)).fetchone()
stored_questions = json.loads(stored_quiz["questions"])
correct_answers = [q["answer"] for q in stored_questions]

r_submit = client.post(f"/quizzes/{quiz_id}/submit", json={"answers": correct_answers})
check("submit returns 200", r_submit.status_code == 200, str(r_submit.text))
sub = r_submit.json()
check("score == total (all correct)", sub.get("score") == sub.get("total"), str(sub))
check("results present", "results" in sub and len(sub["results"]) == len(correct_answers))
check("topic in submit response", "topic" in sub and "mastery" in sub["topic"])

# ---------------------------------------------------------------------------
# Test 9: Submit 409 on double submit
# ---------------------------------------------------------------------------

print("\n[9] Double submit → 409")
r_dup = client.post(f"/quizzes/{quiz_id}/submit", json={"answers": correct_answers})
check("double submit 409", r_dup.status_code == 409, str(r_dup.status_code))

# ---------------------------------------------------------------------------
# Test 10: Submit 422 on wrong answer count
# ---------------------------------------------------------------------------

print("\n[10] Wrong answer count → 422")
# Create a new quiz
with mock.patch.object(main_module, "llm_text", side_effect=make_llm_text_side_effect()), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):
    r_qnew = client.post(f"/documents/{doc_id}/quiz", json={"topic_id": topic_id})

qnew_id = r_qnew.json()["quiz_id"]
r_422 = client.post(f"/quizzes/{qnew_id}/submit", json={"answers": [0]})  # wrong count
check("wrong count 422", r_422.status_code == 422, str(r_422.status_code))

# ---------------------------------------------------------------------------
# Test 11: Mistakes → review → resolved → 404 no more mistakes
# ---------------------------------------------------------------------------

print("\n[11] Mistakes → review → resolved → 404")

# Submit the new quiz with ALL WRONG to generate misses
with main_module.get_db() as db:
    stored_qnew = db.execute("SELECT questions FROM quizzes WHERE id=?", (qnew_id,)).fetchone()
stored_qnew_qs = json.loads(stored_qnew["questions"])

# Wrong answers: pick answer that is NOT correct for each
wrong_answers = [(q["answer"] + 1) % 4 for q in stored_qnew_qs]
r_wrong = client.post(f"/quizzes/{qnew_id}/submit", json={"answers": wrong_answers})
check("wrong submit 200", r_wrong.status_code == 200, str(r_wrong.text))

# Should now have misses
with main_module.get_db() as db:
    miss_count = db.execute("SELECT COUNT(*) as cnt FROM misses WHERE doc_id=? AND resolved=0", (doc_id,)).fetchone()["cnt"]
check("misses recorded", miss_count > 0, f"miss_count={miss_count}")

# Start review
r_review = client.post(f"/documents/{doc_id}/review", json={})
check("review 200", r_review.status_code == 200, str(r_review.text))
rev_resp = r_review.json()
check("review=True", rev_resp.get("review") == True)
review_quiz_id = rev_resp["quiz_id"]

# Submit review with ALL CORRECT
with main_module.get_db() as db:
    rev_stored = db.execute("SELECT questions FROM quizzes WHERE id=?", (review_quiz_id,)).fetchone()
rev_qs = json.loads(rev_stored["questions"])
rev_correct = [q["answer"] for q in rev_qs]

r_rev_submit = client.post(f"/quizzes/{review_quiz_id}/submit", json={"answers": rev_correct})
check("review submit 200", r_rev_submit.status_code == 200, str(r_rev_submit.text))

# Check misses resolved
with main_module.get_db() as db:
    open_misses = db.execute("SELECT COUNT(*) as cnt FROM misses WHERE doc_id=? AND resolved=0", (doc_id,)).fetchone()["cnt"]
check("misses resolved after correct review", open_misses == 0, f"open_misses={open_misses}")

# Try review again — should 404
r_no_review = client.post(f"/documents/{doc_id}/review", json={})
check("404 no more mistakes", r_no_review.status_code == 404, f"{r_no_review.status_code}: {r_no_review.text}")

# ---------------------------------------------------------------------------
# Test 12: Summary caching (second call doesn't call LLM again)
# ---------------------------------------------------------------------------

print("\n[12] Summary caching")

llm_call_count = 0

def _counting_llm_text(prompt, max_tokens=1024, system=None):
    global llm_call_count
    p = prompt.lower()
    if "keywords" in p or "synonyms" in p:
        return "kw1 kw2 kw3 kw4 kw5 kw6 kw7 kw8"
    if "summary" in p or "bullet" in p:
        llm_call_count += 1
        return FAKE_SUMMARY
    return "generic"

with mock.patch.object(main_module, "llm_text", side_effect=_counting_llm_text), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):

    # First call
    llm_call_count = 0
    r_sum1 = client.get(f"/documents/{doc_id}/topics/{topic_id}/summary")
    calls_after_first = llm_call_count

    # Second call
    r_sum2 = client.get(f"/documents/{doc_id}/topics/{topic_id}/summary")
    calls_after_second = llm_call_count

check("summary first call 200", r_sum1.status_code == 200, str(r_sum1.text))
check("summary second call 200", r_sum2.status_code == 200, str(r_sum2.text))
check("LLM called only once for summary", calls_after_first == 1 and calls_after_second == 1,
      f"calls: first={calls_after_first}, second={calls_after_second}")
check("summaries match", r_sum1.json().get("summary") == r_sum2.json().get("summary"))

# ---------------------------------------------------------------------------
# Test 13: Plan 422 on past exam
# ---------------------------------------------------------------------------

print("\n[13] Plan 422 on past exam")
past = (date.today() - timedelta(days=1)).isoformat()
r_plan_past = client.get(f"/documents/{doc_id}/plan?exam={past}&hours=2")
check("past exam 422", r_plan_past.status_code == 422, f"{r_plan_past.status_code}: {r_plan_past.text}")

# ---------------------------------------------------------------------------
# Test 14: Plan 422 on hours > 16
# ---------------------------------------------------------------------------

print("\n[14] Plan 422 on hours > 16")
future = (date.today() + timedelta(days=10)).isoformat()
r_plan_hrs = client.get(f"/documents/{doc_id}/plan?exam={future}&hours=20")
check("hours > 16 → 422", r_plan_hrs.status_code == 422, f"{r_plan_hrs.status_code}: {r_plan_hrs.text}")

# Also test valid plan
r_plan_ok = client.get(f"/documents/{doc_id}/plan?exam={future}&hours=2")
check("valid plan 200", r_plan_ok.status_code == 200, str(r_plan_ok.text))
plan_data = r_plan_ok.json()
check("plan has rows", "rows" in plan_data and len(plan_data["rows"]) > 0)
check("plan has days", "days" in plan_data and plan_data["days"] > 0)

# ---------------------------------------------------------------------------
# Test 15: Delete document and verify gone
# ---------------------------------------------------------------------------

print("\n[15] Delete document")

# Upload a doc to delete
with mock.patch.object(main_module, "llm_text", side_effect=make_llm_text_side_effect()), \
     mock.patch.object(main_module, "llm_json", side_effect=make_llm_json_side_effect()):
    files_del = {"file": ("todelete.txt", io.BytesIO(make_txt_file()), "text/plain")}
    r_del_up = client.post("/documents", files=files_del)
del_doc_id = r_del_up.json()["id"]

# Delete it
r_del = client.delete(f"/documents/{del_doc_id}")
check("delete 200", r_del.status_code == 200, str(r_del.text))

# Verify gone
r_ask_gone = client.post(f"/documents/{del_doc_id}/ask", json={"question": "test"})
check("deleted doc 404 on ask", r_ask_gone.status_code == 404, str(r_ask_gone.status_code))

# Verify not in list
r_docs = client.get("/documents")
doc_ids_in_list = [d["id"] for d in r_docs.json()]
check("deleted doc not in list", del_doc_id not in doc_ids_in_list)

# ---------------------------------------------------------------------------
# Test 16: Progress endpoint returns correct structure
# ---------------------------------------------------------------------------

print("\n[16] Progress endpoint structure")
r_prog = client.get(f"/documents/{doc_id}/progress")
check("progress 200", r_prog.status_code == 200, str(r_prog.text))
prog = r_prog.json()
check("progress has topics", "topics" in prog and isinstance(prog["topics"], list))
check("progress has answered", "answered" in prog and isinstance(prog["answered"], int))
check("progress has readiness", "readiness" in prog and isinstance(prog["readiness"], float))
check("progress has mistakes_open", "mistakes_open" in prog and isinstance(prog["mistakes_open"], int))
check("progress has weak_topic_ids", "weak_topic_ids" in prog and isinstance(prog["weak_topic_ids"], list))
check("progress has suggested_topic_id", "suggested_topic_id" in prog)
# Check topic structure
if prog["topics"]:
    t = prog["topics"][0]
    check("topic has mastery/confidence/priority", all(k in t for k in ("mastery","confidence","priority")))

# ---------------------------------------------------------------------------
# Test 17: Gemini LLM wrapper (lazy client, 502 error, llm_json retries)
# ---------------------------------------------------------------------------

print("\n[17] Gemini LLM wrapper")
main_module._gemini_client = None
fake_resp = mock.MagicMock()
fake_resp.text = "```json\n{\"ok\": true}\n```"
fake_client = mock.MagicMock()
fake_client.models.generate_content.return_value = fake_resp

with mock.patch("google.genai.Client", return_value=fake_client) as mock_client_cls:
    parsed = main_module.llm_json("Return json", max_tokens=128, system="Be concise")
    check("lazy client created once", mock_client_cls.call_count == 1)
    check("llm_json strips fences", parsed == {"ok": True})

# Verify llm_json retries up to 2 times (3 attempts total) on invalid JSON then raises 502
bad_resp = mock.MagicMock()
bad_resp.text = "not json"
fake_client.models.generate_content.reset_mock()
fake_client.models.generate_content.return_value = bad_resp
raised_502_json = False
try:
    main_module.llm_json("Return json")
except main_module.HTTPException as exc:
    raised_502_json = (exc.status_code == 502 and exc.detail == "LLM call failed, try again")
check("llm_json retries 2x then 502", raised_502_json and fake_client.models.generate_content.call_count == 3)

# Verify llm_text raises 502 on SDK failure
fake_client.models.generate_content.side_effect = RuntimeError("API error")
raised_502_text = False
try:
    main_module.llm_text("Hi")
except main_module.HTTPException as exc:
    raised_502_text = (exc.status_code == 502 and exc.detail == "LLM call failed, try again")
check("llm_text raises 502 on failure", raised_502_text)
main_module._gemini_client = None

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------

print(f"\n{'='*50}")
print(f"Results: {len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print(f"\nFailed checks:")
    for f in FAIL:
        print(f"  - {f}")
print(f"{'='*50}")

# Cleanup
import os as _os
try:
    _os.unlink(_tmpdb)
except Exception:
    pass

sys.exit(0 if not FAIL else 1)
