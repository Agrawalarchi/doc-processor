import os
import re
import json
import time
from datetime import datetime
from typing import Optional

import redis

from app.celery_app import celery_app
from app.config import settings
from app.database import SyncSessionLocal
from app.models import Document, ProcessingResult, ProcessingStep, DocumentStatus

# Synchronous Redis client for pub/sub publishing inside Celery workers
redis_client = redis.Redis.from_url(settings.REDIS_URL, decode_responses=True)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def publish(document_id: str, event: str, step: Optional[str] = None,
            message: Optional[str] = None, progress: Optional[int] = None):
    """Publish a progress event to Redis Pub/Sub and cache the latest state."""
    payload = {
        "event": event,
        "document_id": document_id,
        "step": step,
        "message": message,
        "progress": progress,
        "timestamp": datetime.utcnow().isoformat(),
    }
    data = json.dumps(payload)
    redis_client.publish(f"progress:{document_id}", data)
    redis_client.setex(f"status:{document_id}", 3600, data)


def upsert_step(db, document_id: str, step_name: str, status: str, message: str = None):
    """Create or update a ProcessingStep row."""
    step = (
        db.query(ProcessingStep)
        .filter(ProcessingStep.document_id == document_id, ProcessingStep.step_name == step_name)
        .first()
    )
    if not step:
        step = ProcessingStep(document_id=document_id, step_name=step_name,
                              status=status, message=message)
        db.add(step)
    else:
        step.status = status
        step.message = message
    if status == "running":
        step.started_at = datetime.utcnow()
    elif status in ("completed", "failed"):
        step.completed_at = datetime.utcnow()
    db.commit()


# ---------------------------------------------------------------------------
# Processing logic
# ---------------------------------------------------------------------------

def read_file_text(file_path: str, file_type: str) -> str:
    """Extract text from the uploaded file (real for text-like, mocked for binary)."""
    try:
        if file_type in ("text/plain", "text/csv", "text/markdown", "application/json",
                         "text/html", "text/xml", "application/xml"):
            with open(file_path, "r", encoding="utf-8", errors="replace") as f:
                return f.read()
        else:
            name = os.path.basename(file_path)
            return (
                f"[Simulated extraction for binary file: {name}]\n\n"
                "In production, libraries such as PyMuPDF (PDF), python-docx (Word), "
                "or Apache Tika would extract real text here.\n\n"
                "Lorem ipsum dolor sit amet, consectetur adipiscing elit. "
                "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua."
            )
    except Exception as exc:
        return f"[Error reading file: {exc}]"


def extract_keywords(text: str, n: int = 10) -> list:
    STOPWORDS = {
        "this", "that", "with", "from", "have", "will", "been", "were", "they",
        "their", "what", "when", "where", "which", "while", "also", "into",
        "than", "then", "some", "such", "very", "just", "more", "your", "each",
        "most", "make", "like", "only", "over", "after", "about", "would",
        "could", "should", "there", "these", "those", "being", "other", "both",
        "through", "before", "between", "during", "without", "again", "further",
    }
    words = re.findall(r"\b[a-zA-Z]{4,}\b", text.lower())
    freq: dict = {}
    for w in words:
        if w not in STOPWORDS:
            freq[w] = freq.get(w, 0) + 1
    return [w for w, _ in sorted(freq.items(), key=lambda x: x[1], reverse=True)[:n]]


def make_title(text: str, filename: str) -> str:
    for line in text.splitlines():
        line = line.strip()
        if line:
            return line[:100] + ("..." if len(line) > 100 else "")
    base = os.path.splitext(filename)[0]
    return base.replace("_", " ").replace("-", " ").title()


def classify(text: str, file_type: str, filename: str) -> str:
    tl = text.lower()
    fn = filename.lower()
    if file_type == "application/json" or fn.endswith(".json"):
        return "Data / JSON"
    if file_type == "text/csv" or fn.endswith(".csv"):
        return "Spreadsheet / CSV"
    for kw in ("invoice", "payment", "amount due", "total", "price"):
        if kw in tl:
            return "Financial"
    for kw in ("contract", "agreement", "terms and conditions", "party"):
        if kw in tl:
            return "Legal"
    for kw in ("abstract", "research", "study", "methodology", "conclusion"):
        if kw in tl:
            return "Research / Academic"
    for kw in ("report", "analysis", "findings", "executive summary"):
        if kw in tl:
            return "Report"
    for kw in ("agenda", "minutes", "meeting", "memo"):
        if kw in tl:
            return "Memo / Meeting"
    return "General Document"


# ---------------------------------------------------------------------------
# Celery task
# ---------------------------------------------------------------------------

@celery_app.task(bind=True, name="process_document", max_retries=3)
def process_document(self, document_id: str):
    """
    Multi-step async document processing pipeline.

    Steps
    -----
    1. job_started              – mark document as PROCESSING
    2. document_parsing         – read / extract raw text from file
    3. field_extraction         – derive title, category, summary, keywords
    4. storing_results          – persist ProcessingResult to DB
    5. job_completed            – mark document as COMPLETED
    """
    db = SyncSessionLocal()
    try:
        doc = db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError(f"Document {document_id} not found")

        # ── Step 1: job started ──────────────────────────────────────────────
        doc.status = DocumentStatus.PROCESSING
        doc.celery_task_id = self.request.id
        db.commit()

        publish(document_id, "job_started", message="Job started", progress=5)
        upsert_step(db, document_id, "job_started", "completed", "Job picked up by worker")

        # ── Step 2: parsing ──────────────────────────────────────────────────
        time.sleep(1)
        publish(document_id, "document_parsing_started",
                step="parsing", message="Parsing document…", progress=20)
        upsert_step(db, document_id, "document_parsing", "running", "Parsing file content")

        time.sleep(1.5)
        raw_text = read_file_text(doc.file_path, doc.file_type)

        publish(document_id, "document_parsing_completed",
                step="parsing", message="Parsing complete", progress=40)
        upsert_step(db, document_id, "document_parsing", "completed",
                    f"Extracted {len(raw_text)} characters")

        # ── Step 3: field extraction ─────────────────────────────────────────
        time.sleep(0.5)
        publish(document_id, "field_extraction_started",
                step="extraction", message="Extracting structured fields…", progress=55)
        upsert_step(db, document_id, "field_extraction", "running", "Extracting fields")

        time.sleep(1.5)
        title = make_title(raw_text, doc.original_filename)
        category = classify(raw_text, doc.file_type, doc.original_filename)
        keywords = extract_keywords(raw_text)
        summary = (raw_text[:500] + "…") if len(raw_text) > 500 else raw_text

        publish(document_id, "field_extraction_completed",
                step="extraction", message="Field extraction complete", progress=75)
        upsert_step(db, document_id, "field_extraction", "completed",
                    f"Extracted {len(keywords)} keywords")

        # ── Step 4: store results ────────────────────────────────────────────
        time.sleep(0.4)
        publish(document_id, "storing_results",
                step="storing", message="Saving results to database…", progress=88)
        upsert_step(db, document_id, "storing_results", "running", "Persisting to DB")

        result = (
            db.query(ProcessingResult)
            .filter(ProcessingResult.document_id == document_id)
            .first()
        )
        if not result:
            result = ProcessingResult(document_id=document_id)
            db.add(result)

        result.title = title
        result.category = category
        result.summary = summary
        result.keywords = keywords
        result.raw_text = raw_text[:10_000]
        result.custom_fields = result.custom_fields or {}

        doc.status = DocumentStatus.COMPLETED
        db.commit()

        upsert_step(db, document_id, "storing_results", "completed", "Results persisted")

        # ── Step 5: done ─────────────────────────────────────────────────────
        time.sleep(0.2)
        publish(document_id, "job_completed", message="Processing complete ✓", progress=100)
        upsert_step(db, document_id, "job_completed", "completed", "All steps finished")

        return {"status": "completed", "document_id": document_id}

    except Exception as exc:
        db.rollback()
        try:
            doc = db.query(Document).filter(Document.id == document_id).first()
            if doc:
                doc.status = DocumentStatus.FAILED
                doc.error_message = str(exc)
                db.commit()
        except Exception:
            pass

        publish(document_id, "job_failed", message=f"Failed: {exc}", progress=0)

        if self.request.retries < self.max_retries:
            raise self.retry(exc=exc, countdown=2 ** self.request.retries)
        raise

    finally:
        db.close()
