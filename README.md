# Async Document Processor

A production-style full-stack application for asynchronous document processing.

---

## Tech Stack

| Layer      | Technology |
|------------|-----------|
| Frontend   | React 18 (Vite, plain JavaScript) |
| Backend    | Python 3.11 · FastAPI |
| Database   | PostgreSQL 16 |
| Worker     | Celery 5 |
| Broker / Pub-Sub | Redis 7 |
| Progress   | Server-Sent Events (SSE) over Redis Pub/Sub |
| Container  | Docker Compose |

---

## Architecture

```
Browser
  │
  ├─ React (Vite dev or Nginx)
  │     └─ calls /api/* → FastAPI
  │     └─ opens EventSource /api/progress/{id} → SSE stream
  │
  └─ FastAPI (uvicorn)
        ├─ POST /api/documents/upload  → saves file → queues Celery task
        ├─ GET  /api/documents          → list with search / filter / sort
        ├─ GET  /api/documents/{id}     → detail + steps + result
        ├─ POST /api/documents/{id}/retry
        ├─ PUT  /api/documents/{id}/review
        ├─ POST /api/documents/{id}/finalize
        ├─ GET  /api/documents/{id}/export?format=json|csv
        └─ GET  /api/progress/{id}     → SSE (subscribes to Redis channel)

  Celery Worker (separate process / container)
        └─ process_document task
              ├─ reads file, extracts text
              ├─ derives title / category / summary / keywords
              ├─ publishes progress events to Redis Pub/Sub
              └─ persists ProcessingResult to PostgreSQL
```

### Processing Pipeline (Celery task)

```
job_started (5%)
  → document_parsing_started (20%)
  → document_parsing_completed (40%)
  → field_extraction_started (55%)
  → field_extraction_completed (75%)
  → storing_results (88%)
  → job_completed (100%)   ← or job_failed
```

---

## Quick Start — Docker (Recommended)

### Prerequisites
- Docker Desktop installed and running

### Run

```bash
git clone <repo-url>
cd async-doc-processor
docker compose up --build
```

| Service   | URL |
|-----------|-----|
| Frontend  | http://localhost:3000 |
| API docs  | http://localhost:8000/docs |
| API       | http://localhost:8000 |

---

## Local Development (without Docker)

### 1. Start infrastructure

```bash
# Redis
docker run -d -p 6379:6379 redis:7-alpine

# PostgreSQL
docker run -d -p 5432:5432 \
  -e POSTGRES_USER=docuser \
  -e POSTGRES_PASSWORD=docpass \
  -e POSTGRES_DB=docprocessor \
  postgres:16-alpine
```

### 2. Backend

```bash
cd backend
python -m venv venv
# Windows
venv\Scripts\activate
# macOS / Linux
source venv/bin/activate

pip install -r requirements.txt

cp .env.example .env   # adjust values if needed

# Terminal 1 — API server
uvicorn app.main:app --reload --port 8000

# Terminal 2 — Celery worker
celery -A app.celery_app worker --loglevel=info
```

### 3. Frontend

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

The Vite dev server proxies `/api/*` to `http://localhost:8000` automatically.

---

## Environment Variables (backend)

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql+asyncpg://docuser:docpass@localhost:5432/docprocessor` | Async SQLAlchemy URL (FastAPI) |
| `SYNC_DATABASE_URL` | `postgresql://docuser:docpass@localhost:5432/docprocessor` | Sync SQLAlchemy URL (Celery) |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis broker + pub/sub |
| `UPLOAD_DIR` | `./uploads` | Directory to store uploaded files |
| `MAX_FILE_SIZE` | `52428800` | Max upload size in bytes (50 MB) |

---

## API Reference

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/documents/upload` | Upload one or more files |
| `GET`  | `/api/documents` | List documents (search, filter, sort, paginate) |
| `GET`  | `/api/documents/{id}` | Full document detail |
| `POST` | `/api/documents/{id}/retry` | Retry a failed job |
| `PUT`  | `/api/documents/{id}/review` | Update extracted fields |
| `POST` | `/api/documents/{id}/finalize` | Lock / finalize a document |
| `GET`  | `/api/documents/{id}/export?format=json\|csv` | Export result |
| `GET`  | `/api/progress/{id}` | SSE progress stream |
| `GET`  | `/api/progress/{id}/status` | Latest progress (polling fallback) |

Interactive docs available at **http://localhost:8000/docs**

---

## Features

- Upload multiple files at once (drag-and-drop or browse)
- Multi-step async processing via Celery (never blocks the API)
- Real-time progress via Server-Sent Events (Redis Pub/Sub → SSE)
- Dashboard: search, filter by status, sort, pagination
- Auto-refresh while documents are in flight
- Detail page: live progress tracker + step-by-step timeline
- Edit extracted fields (title, category, summary, keywords)
- Finalize (lock) a reviewed document
- Retry failed jobs (clears old steps, re-queues)
- Export as JSON or CSV

---

## Assumptions & Trade-offs

- **File storage is local filesystem** — in production, swap `UPLOAD_DIR` for S3 / GCS.
- **Text extraction is real for text files** (`.txt`, `.csv`, `.json`, `.md`) and simulated for binary formats (PDF, DOCX, etc.). Integrate PyMuPDF or python-docx for real extraction.
- **No authentication** — add OAuth2 / JWT via FastAPI's security utilities if needed.
- **Single-node Celery** — scale horizontally by adding more `worker` replicas in Compose.
- **SSE instead of WebSockets** — simpler to implement and proxy; sufficient for one-directional progress events.

---

## Limitations

- Binary file text extraction is mocked (real OCR/parsing not included).
- No file deduplication.
- Export includes only processed fields, not the raw file bytes.
- No cancellation of in-progress Celery tasks.
