"""
app/core/rabbitmq.py
Synchronous RabbitMQ publish helper used by ingestion and storage endpoints.
"""
import json
import os
import logging
import pika

logger = logging.getLogger("bti.rabbitmq")


def publish_event(payload: dict, queue_name: str = "raw_events") -> bool:
    """
    Publish a pipeline event payload to a RabbitMQ queue.
    Returns True on success, False on failure (non-blocking — never raises).
    """
    host = os.getenv("RABBITMQ_HOST", "localhost")
    port = int(os.getenv("RABBITMQ_PORT", "5672"))
    user = os.getenv("RABBITMQ_USER", "guest")
    password = os.getenv("RABBITMQ_PASS", "guest")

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
        channel.basic_publish(
            exchange="",
            routing_key=queue_name,
            body=json.dumps(payload),
            properties=pika.BasicProperties(delivery_mode=2),  # persistent message
        )
        connection.close()
        logger.info(f"Published event to queue '{queue_name}' for user={payload.get('user_id')}")
        return True
    except Exception as e:
        logger.warning(f"RabbitMQ publish failed (event will not be pipeline-processed): {e}")
        return False
