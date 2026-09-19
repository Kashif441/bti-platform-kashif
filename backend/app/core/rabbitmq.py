import json
import pika
from pika.adapters.blocking_connection import BlockingConnection
from app.core.config import settings

def get_rabbitmq_connection() -> BlockingConnection:
    parameters = pika.URLParameters(settings.RABBITMQ_URL)
    connection = pika.BlockingConnection(parameters)
    return connection

def setup_rabbitmq():
    try:
        connection = get_rabbitmq_connection()
        channel = connection.channel()
        channel.exchange_declare(exchange='log_events', exchange_type='topic', durable=True)
        connection.close()
        print("RabbitMQ setup completed successfully.")
    except Exception as e:
        print(f"Failed to setup RabbitMQ: {e}")

def publish_event(routing_key: str, payload: dict):
    connection = get_rabbitmq_connection()
    channel = connection.channel()
    channel.basic_publish(
        exchange='log_events',
        routing_key=routing_key,
        body=json.dumps(payload),
        properties=pika.BasicProperties(
            delivery_mode=2,  # make message persistent
        )
    )
    connection.close()
