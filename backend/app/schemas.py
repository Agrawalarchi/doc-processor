from pydantic import BaseModel, UUID4
from typing import Optional, List, Any, Dict
from datetime import datetime
from app.models import DocumentStatus


class ProcessingStepOut(BaseModel):
    step_name: str
    status: str
    message: Optional[str] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ProcessingResultOut(BaseModel):
    id: UUID4
    document_id: UUID4
    title: Optional[str] = None
    category: Optional[str] = None
    summary: Optional[str] = None
    keywords: Optional[List[str]] = None
    custom_fields: Optional[Dict[str, Any]] = None
    is_finalized: bool
    finalized_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class DocumentOut(BaseModel):
    id: UUID4
    filename: str
    original_filename: str
    file_type: str
    file_size: int
    status: DocumentStatus
    celery_task_id: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    result: Optional[ProcessingResultOut] = None
    steps: List[ProcessingStepOut] = []

    class Config:
        from_attributes = True


class UpdateResultIn(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    summary: Optional[str] = None
    keywords: Optional[List[str]] = None
    custom_fields: Optional[Dict[str, Any]] = None
