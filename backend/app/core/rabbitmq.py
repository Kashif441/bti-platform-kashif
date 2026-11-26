"""
app/core/rabbitmq.py
Synchronous RabbitMQ publish helpers used by ingestion and storage endpoints.

Phase 2 (IDEM-01): commit_with_outbox() adds an outbox row to the caller's
open SQLAlchemy session, commits event+outbox atomically, then attempts an
immediate publish_event() call. If publish fails, the row stays 'pending'
and the scheduler retries it up to MAX_PUBLISH_ATTEMPTS times.
"""
import json
import os
import logging
from datetime import datetime
from typing import Optional
import pika

logger = logging.getLogger("bti.rabbitmq")

MAX_PUBLISH_ATTEMPTS = 5


def publish_event(payload: dict, queue_name: str = "raw_events") -> bool:
    """
    Publish a pipeline event payload to a RabbitMQ queue.

    F5 fix: uses publisher confirms (channel.confirm_delivery()) so that
    True means the broker has acknowledged receipt, not merely TCP delivery.
    Returns False — without raising — on:
      - UnroutableError: message could not be routed to any queue binding.
      - NackError: broker sent a negative acknowledgement.
      - Any other connection/channel error.
    """
    host = os.getenv("RABBITMQ_HOST", "localhost")
    port = int(os.getenv("RABBITMQ_PORT", "5672"))
    user = os.getenv("RABBITMQ_USER", "guest")
    password = os.getenv("RABBITMQ_PASS", "guest")

    connection = None
    try:
        credentials = pika.PlainCredentials(user, password)
        params = pika.ConnectionParameters(
            host=host,
            port=port,
            credentials=credentials,
            connection_attempts=2,
            retry_delay=1,
            socket_timeout=5,
        )
        connection = pika.BlockingConnection(params)
        channel = connection.channel()
        channel.queue_declare(queue=queue_name, durable=True)
        # Enable publisher confirms: basic_publish now blocks until broker acks/nacks.
        channel.confirm_delivery()
        channel.basic_publish(
            exchange="",
            routing_key=queue_name,
            body=json.dumps(payload),
            properties=pika.BasicProperties(delivery_mode=2),  # persistent message
            mandatory=True,  # required for UnroutableError to be raised
        )
        logger.info("Published event to queue '%s' for user=%s", queue_name, payload.get("user_id"))
        return True
    except pika.exceptions.UnroutableError:
        logger.error(
            "RabbitMQ: message unroutable for queue '%s' — verify queue binding", queue_name
        )
        return False
    except pika.exceptions.NackError:
        logger.error(
            "RabbitMQ: broker sent nack for queue '%s' — message not persisted", queue_name
        )
        return False
    except Exception as e:
        logger.warning("RabbitMQ publish failed: %s", e)
        return False
    finally:
        if connection is not None:
            try:
                connection.close()
            except Exception:
                pass


def commit_with_outbox(
    db,
    amqp_payload: dict,
    source: str,
    user_id: str,
    event_id: Optional[str],
    normalized_event_id: Optional[int] = None,
    queue_name: str = "raw_events",
) -> bool:
    """
    Add a RawEventsOutbox row to the caller's open session, commit the
    pending transaction (event + outbox atomically), then attempt an
    immediate publish_event() call.

    Call this AFTER db.flush() (so normalized_event_id is available) but
    BEFORE db.commit() — this function performs the commit itself.

    Returns True if the message was published on the first attempt.
    If publish fails the outbox row stays 'pending'; the scheduler retries.
    If the DB commit itself fails, falls back to a direct publish_event()
    call so pre-Phase-2 semantics are preserved.

    Never raises.
    """
    from app.models.outbox import RawEventsOutbox  # lazy import avoids circular deps

    outbox = RawEventsOutbox(
        normalized_event_id=normalized_event_id,
        source=source,
        user_id=user_id,
        event_id=event_id,
        payload=amqp_payload,
        queue_name=queue_name,
        state="pending",
    )
    db.add(outbox)

    try:
        db.commit()
    except Exception as commit_err:
        db.rollback()
        logger.error(
            "Phase2: event+outbox commit failed (%s); attempting direct publish as fallback", commit_err
        )
        return publish_event(amqp_payload, queue_name)

    published = publish_event(amqp_payload, queue_name)

    try:
        if published:
            outbox.state = "published"
        else:
            outbox.attempt_count = 1
            outbox.last_attempt_at = datetime.utcnow()
        db.commit()
    except Exception as state_err:
        logger.warning(
            "Phase2: outbox state update failed (%s); scheduler will pick up pending row", state_err
        )
        db.rollback()

    return published
