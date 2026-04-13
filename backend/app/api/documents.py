import csv
import io
import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas import UpdateResultIn
from app.services.document_service import (
    create_document,
    finalize_document,
    get_document,
    list_documents,
    retry_document,
    update_result,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])


# ── Upload ────────────────────────────────────────────────────────────────────

@router.post("/upload", status_code=201)
async def upload_documents(
    files: list[UploadFile] = File(...),
    db: AsyncSession = Depends(get_db),
):
    """Accept one or more files, persist them, and queue Celery tasks."""
    created = []
    for f in files:
        doc = await create_document(db, f)
        created.append({"id": str(doc.id), "filename": doc.original_filename, "status": doc.status})
    return {"uploaded": len(created), "documents": created}


# ── List ──────────────────────────────────────────────────────────────────────

@router.get("")
async def get_documents(
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    sort_by: str = Query("created_at"),
    sort_order: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    docs, total = await list_documents(db, search, status, sort_by, sort_order, page, page_size)
    items = [
        {
            "id": str(d.id),
            "filename": d.original_filename,
            "file_type": d.file_type,
            "file_size": d.file_size,
            "status": d.status,
            "error_message": d.error_message,
            "created_at": d.created_at.isoformat(),
            "updated_at": d.updated_at.isoformat(),
            "is_finalized": d.result.is_finalized if d.result else False,
        }
        for d in docs
    ]
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": max(1, (total + page_size - 1) // page_size),
    }


# ── Detail ────────────────────────────────────────────────────────────────────

@router.get("/{document_id}")
async def get_document_detail(document_id: str, db: AsyncSession = Depends(get_db)):
    doc = await get_document(db, document_id)
    return {
        "id": str(doc.id),
        "filename": doc.original_filename,
        "file_type": doc.file_type,
        "file_size": doc.file_size,
        "status": doc.status,
        "celery_task_id": doc.celery_task_id,
        "error_message": doc.error_message,
        "created_at": doc.created_at.isoformat(),
        "updated_at": doc.updated_at.isoformat(),
        "result": (
            {
                "id": str(doc.result.id),
                "title": doc.result.title,
                "category": doc.result.category,
                "summary": doc.result.summary,
                "keywords": doc.result.keywords,
                "custom_fields": doc.result.custom_fields,
                "is_finalized": doc.result.is_finalized,
                "finalized_at": doc.result.finalized_at.isoformat() if doc.result.finalized_at else None,
                "created_at": doc.result.created_at.isoformat(),
                "updated_at": doc.result.updated_at.isoformat(),
            }
            if doc.result
            else None
        ),
        "steps": [
            {
                "step_name": s.step_name,
                "status": s.status,
                "message": s.message,
                "started_at": s.started_at.isoformat() if s.started_at else None,
                "completed_at": s.completed_at.isoformat() if s.completed_at else None,
            }
            for s in doc.steps
        ],
    }


# ── Retry ─────────────────────────────────────────────────────────────────────

@router.post("/{document_id}/retry")
async def retry(document_id: str, db: AsyncSession = Depends(get_db)):
    doc = await retry_document(db, document_id)
    return {"id": str(doc.id), "status": doc.status, "celery_task_id": doc.celery_task_id}


# ── Review / Edit ─────────────────────────────────────────────────────────────

@router.put("/{document_id}/review")
async def review(document_id: str, body: UpdateResultIn, db: AsyncSession = Depends(get_db)):
    result = await update_result(db, document_id, body.model_dump(exclude_none=True))
    return {
        "id": str(result.id),
        "title": result.title,
        "category": result.category,
        "summary": result.summary,
        "keywords": result.keywords,
        "custom_fields": result.custom_fields,
        "is_finalized": result.is_finalized,
        "updated_at": result.updated_at.isoformat(),
    }


# ── Finalize ──────────────────────────────────────────────────────────────────

@router.post("/{document_id}/finalize")
async def finalize(document_id: str, db: AsyncSession = Depends(get_db)):
    result = await finalize_document(db, document_id)
    return {
        "id": str(result.id),
        "is_finalized": result.is_finalized,
        "finalized_at": result.finalized_at.isoformat() if result.finalized_at else None,
    }


# ── Export ────────────────────────────────────────────────────────────────────

@router.get("/{document_id}/export")
async def export(
    document_id: str,
    format: str = Query("json", pattern="^(json|csv)$"),
    db: AsyncSession = Depends(get_db),
):
    doc = await get_document(db, document_id)
    if not doc.result:
        from fastapi import HTTPException
        raise HTTPException(404, "No processing result found")

    payload = {
        "document_id": str(doc.id),
        "filename": doc.original_filename,
        "file_type": doc.file_type,
        "file_size_bytes": doc.file_size,
        "status": doc.status,
        "title": doc.result.title,
        "category": doc.result.category,
        "summary": doc.result.summary,
        "keywords": doc.result.keywords,
        "custom_fields": doc.result.custom_fields,
        "is_finalized": doc.result.is_finalized,
        "finalized_at": doc.result.finalized_at.isoformat() if doc.result.finalized_at else None,
        "processed_at": doc.result.created_at.isoformat(),
    }

    safe_name = doc.original_filename.replace(" ", "_")

    if format == "json":
        return JSONResponse(
            content=payload,
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.export.json"'},
        )

    # CSV — flatten lists/dicts to JSON strings
    buf = io.StringIO()
    writer = csv.writer(buf)
    flat = {k: (json.dumps(v) if isinstance(v, (list, dict)) else v) for k, v in payload.items()}
    writer.writerow(flat.keys())
    writer.writerow(flat.values())

    return StreamingResponse(
        io.BytesIO(buf.getvalue().encode()),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.export.csv"'},
    )
