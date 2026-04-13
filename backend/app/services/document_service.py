import os
import uuid
from datetime import datetime
from typing import Optional, List, Tuple

import aiofiles
from fastapi import UploadFile, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload

from app.config import settings
from app.models import Document, ProcessingResult, ProcessingStep, DocumentStatus
from app.workers.processing_tasks import process_document


# ---------------------------------------------------------------------------
# File storage
# ---------------------------------------------------------------------------

async def _save_upload(file: UploadFile) -> Tuple[str, str, int]:
    """Persist upload to disk. Returns (stored_name, abs_path, byte_size)."""
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    ext = os.path.splitext(file.filename or "")[1]
    stored_name = f"{uuid.uuid4()}{ext}"
    file_path = os.path.join(settings.UPLOAD_DIR, stored_name)

    size = 0
    async with aiofiles.open(file_path, "wb") as f:
        while chunk := await file.read(64 * 1024):
            size += len(chunk)
            if size > settings.MAX_FILE_SIZE:
                await f.close()
                os.unlink(file_path)
                raise HTTPException(413, "File exceeds maximum allowed size (50 MB)")
            await f.write(chunk)

    return stored_name, file_path, size


# ---------------------------------------------------------------------------
# CRUD helpers
# ---------------------------------------------------------------------------

async def create_document(db: AsyncSession, file: UploadFile) -> Document:
    stored_name, file_path, file_size = await _save_upload(file)

    doc = Document(
        filename=stored_name,
        original_filename=file.filename or stored_name,
        file_type=file.content_type or "application/octet-stream",
        file_size=file_size,
        file_path=file_path,
        status=DocumentStatus.QUEUED,
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)

    task = process_document.delay(str(doc.id))
    doc.celery_task_id = task.id
    await db.commit()
    return doc


async def list_documents(
    db: AsyncSession,
    search: Optional[str],
    status: Optional[str],
    sort_by: str,
    sort_order: str,
    page: int,
    page_size: int,
) -> Tuple[List[Document], int]:
    q = select(Document).options(selectinload(Document.result))

    if search:
        q = q.where(Document.original_filename.ilike(f"%{search}%"))
    if status:
        q = q.where(Document.status == status)

    total: int = await db.scalar(select(func.count()).select_from(q.subquery()))

    sort_col = getattr(Document, sort_by, Document.created_at)
    q = q.order_by(sort_col.desc() if sort_order == "desc" else sort_col.asc())
    q = q.offset((page - 1) * page_size).limit(page_size)

    rows = await db.execute(q)
    return list(rows.scalars().all()), total


async def get_document(db: AsyncSession, document_id: str) -> Document:
    q = (
        select(Document)
        .options(selectinload(Document.result), selectinload(Document.steps))
        .where(Document.id == document_id)
    )
    row = await db.execute(q)
    doc = row.scalar_one_or_none()
    if not doc:
        raise HTTPException(404, "Document not found")
    return doc


async def retry_document(db: AsyncSession, document_id: str) -> Document:
    doc = await get_document(db, document_id)
    if doc.status != DocumentStatus.FAILED:
        raise HTTPException(400, f"Only failed documents can be retried (current: {doc.status})")

    # Clear old steps so the UI shows fresh progress
    for step in doc.steps:
        await db.delete(step)

    doc.status = DocumentStatus.QUEUED
    doc.error_message = None
    await db.commit()

    task = process_document.delay(str(doc.id))
    doc.celery_task_id = task.id
    await db.commit()
    await db.refresh(doc)
    return doc


async def update_result(db: AsyncSession, document_id: str, data: dict) -> ProcessingResult:
    doc = await get_document(db, document_id)
    if not doc.result:
        raise HTTPException(404, "No processing result found for this document")
    if doc.result.is_finalized:
        raise HTTPException(400, "Cannot edit a finalised document")

    for key, value in data.items():
        if value is not None and hasattr(doc.result, key):
            setattr(doc.result, key, value)

    await db.commit()
    await db.refresh(doc.result)
    return doc.result


async def finalize_document(db: AsyncSession, document_id: str) -> ProcessingResult:
    doc = await get_document(db, document_id)
    if doc.status != DocumentStatus.COMPLETED:
        raise HTTPException(400, "Only completed documents can be finalised")
    if not doc.result:
        raise HTTPException(404, "No processing result found")

    doc.result.is_finalized = True
    doc.result.finalized_at = datetime.utcnow()
    await db.commit()
    await db.refresh(doc.result)
    return doc.result
