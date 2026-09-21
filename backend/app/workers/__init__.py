"""
app/workers/__init__.py
BTI Platform Background Workers Package.
Exposes core streaming pipeline orchestrator and asynchronous consumers.
"""
from app.workers.pipeline_worker import process_event, start_consumer

__all__ = [
    "process_event",
    "start_consumer",
]
