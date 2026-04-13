import asyncio
import json

import redis.asyncio as aioredis
from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.config import settings

router = APIRouter(prefix="/api/progress", tags=["progress"])


@router.get("/{document_id}")
async def stream_progress(document_id: str):
    """
    Server-Sent Events endpoint.
    The frontend opens this with EventSource; we forward every Redis
    Pub/Sub message published by the Celery worker.
    """

    async def generator():
        client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
        pubsub = client.pubsub()
        try:
            await pubsub.subscribe(f"progress:{document_id}")

            # Immediately send the latest cached state (if any) so the
            # client does not have to wait for the next published event.
            cached = await client.get(f"status:{document_id}")
            if cached:
                yield f"data: {cached}\n\n"

            idle = 0
            while idle < 150:          # ~75 s max idle before giving up
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=0.5)
                if msg and msg["type"] == "message":
                    yield f"data: {msg['data']}\n\n"
                    try:
                        evt = json.loads(msg["data"]).get("event", "")
                        if evt in ("job_completed", "job_failed"):
                            break
                    except Exception:
                        pass
                    idle = 0
                else:
                    idle += 1
                    yield ": keepalive\n\n"
                    await asyncio.sleep(0.5)
        finally:
            await pubsub.unsubscribe(f"progress:{document_id}")
            await pubsub.aclose()
            await client.aclose()

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{document_id}/status")
async def poll_status(document_id: str):
    """Polling fallback — returns the last cached progress event from Redis."""
    client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
    try:
        raw = await client.get(f"status:{document_id}")
        return json.loads(raw) if raw else {"event": "unknown", "document_id": document_id, "progress": 0}
    finally:
        await client.aclose()
