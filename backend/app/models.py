import uuid
import enum
from datetime import datetime

from sqlalchemy import (
    Column, String, Integer, Boolean, DateTime,
    Text, ForeignKey, JSON, Enum as SAEnum,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base


class DocumentStatus(str, enum.Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class Document(Base):
    __tablename__ = "documents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    filename = Column(String(255), nullable=False)           # stored filename (uuid-based)
    original_filename = Column(String(255), nullable=False)  # user's original filename
    file_type = Column(String(100), nullable=False)
    file_size = Column(Integer, nullable=False)
    file_path = Column(String(500), nullable=False)
    status = Column(SAEnum(DocumentStatus), nullable=False, default=DocumentStatus.QUEUED)
    celery_task_id = Column(String(255), nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    result = relationship("ProcessingResult", back_populates="document", uselist=False, cascade="all, delete-orphan")
    steps = relationship("ProcessingStep", back_populates="document", order_by="ProcessingStep.created_at", cascade="all, delete-orphan")


class ProcessingResult(Base):
    __tablename__ = "processing_results"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id = Column(UUID(as_uuid=True), ForeignKey("documents.id"), nullable=False, unique=True)
    title = Column(String(500), nullable=True)
    category = Column(String(100), nullable=True)
    summary = Column(Text, nullable=True)
    keywords = Column(JSON, nullable=True)
    raw_text = Column(Text, nullable=True)
    custom_fields = Column(JSON, nullable=True, default=dict)
    is_finalized = Column(Boolean, default=False, nullable=False)
    finalized_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    document = relationship("Document", back_populates="result")


class ProcessingStep(Base):
    __tablename__ = "processing_steps"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id = Column(UUID(as_uuid=True), ForeignKey("documents.id"), nullable=False)
    step_name = Column(String(100), nullable=False)
    status = Column(String(50), nullable=False, default="pending")  # pending | running | completed | failed
    message = Column(Text, nullable=True)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    document = relationship("Document", back_populates="steps")
