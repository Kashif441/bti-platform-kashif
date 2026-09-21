import json
import time
import pika
from datetime import datetime
from sqlalchemy.orm import Session
from app.core.database import SessionLocal
from app.core.config import settings
from app.models.event import NormalizedEvent
from app.models.user import User
from app.services.asset_service import enrich_event_with_tier

def get_rabbitmq_connection():
    parameters = pika.URLParameters(settings.RABBITMQ_URL)
    return pika.BlockingConnection(parameters)

def normalize_vpn_event(payload: dict) -> dict:
    return {
        "event_type": payload.get("action", "vpn_activity"),
        "resource_identifier": payload.get("ip_address"),
        "event_time": datetime.fromisoformat(payload.get("timestamp").replace("Z", "+00:00")),
        "metadata": {
            "device_id": payload.get("device_id")
        }
    }

def normalize_gitlab_event(payload: dict) -> dict:
    return {
        "event_type": payload.get("event_name", "git_activity"),
        "resource_identifier": f"repo:{payload.get('repository', '')}",
        "event_time": datetime.fromisoformat(payload.get("timestamp").replace("Z", "+00:00")),
        "metadata": {
            "project": payload.get("project"),
            "commit_count": payload.get("commit_count", 0)
        }
    }

def normalize_gdrive_event(payload: dict) -> dict:
    return {
        "event_type": payload.get("event_type", "drive_activity"),
        "resource_identifier": payload.get("doc_id"),
        "event_time": datetime.fromisoformat(payload.get("timestamp").replace("Z", "+00:00")),
        "metadata": {
            "doc_title": payload.get("doc_title")
        }
    }

def normalize_jira_event(payload: dict) -> dict:
    return {
        "event_type": payload.get("issue_event_type_name", "jira_activity"),
        "resource_identifier": f"jira:{payload.get('issue', {}).get('key', 'unknown')}",
        "event_time": datetime.fromisoformat(payload.get("timestamp").replace("Z", "+00:00")),
        "metadata": {
            "webhookEvent": payload.get("webhookEvent")
        }
    }

def normalize_slack_event(payload: dict) -> dict:
    return {
        "event_type": payload.get("event_type", "slack_activity"),
        "resource_identifier": payload.get("channel"),
        "event_time": datetime.fromisoformat(payload.get("timestamp").replace("Z", "+00:00")),
        "metadata": {
            "file_id": payload.get("file_id")
        }
    }

def process_message(ch, method, properties, body):
    try:
        msg = json.loads(body)
        source = msg.get("source")
        payload = msg.get("payload", {})
        raw_event_id = msg.get("raw_event_id")

        db: Session = SessionLocal()
        try:
            # Simple identity resolution fallback mapping
            user_email = payload.get("user_email") or payload.get("actor_email")
            if not user_email and source == "jira" and "user" in payload:
                user_email = payload["user"].get("emailAddress")
            
            user = None
            if user_email:
                user = db.query(User).filter(User.email == user_email).first()

            user_id = user.id if user else None # For production, missing users might be dropped or mapped to generic

            # Normalization
            normalized_data = None
            if source == "vpn":
                normalized_data = normalize_vpn_event(payload)
            elif source == "gitlab":
                normalized_data = normalize_gitlab_event(payload)
            elif source == "gdrive":
                normalized_data = normalize_gdrive_event(payload)
            elif source == "jira":
                normalized_data = normalize_jira_event(payload)
            elif source == "slack":
                normalized_data = normalize_slack_event(payload)

            if normalized_data and user_id:
                tier, d_score = enrich_event_with_tier(db, normalized_data["resource_identifier"])
                
                norm_event = NormalizedEvent(
                    raw_event_id=raw_event_id,
                    user_id=user_id,
                    event_type=normalized_data["event_type"],
                    resource_identifier=normalized_data["resource_identifier"],
                    asset_tier=tier,
                    event_time=normalized_data["event_time"],
                    metadata_=normalized_data["metadata"]
                )
                db.add(norm_event)
                db.commit()
                print(f"Successfully processed and normalized event {raw_event_id} from {source}")

        finally:
            db.close()

        ch.basic_ack(delivery_tag=method.delivery_tag)
    except Exception as e:
        print(f"Error processing message: {e}")
        # Reject message if fatal, requeue if transient
        ch.basic_reject(delivery_tag=method.delivery_tag, requeue=False)

def start_consumer():
    while True:
        try:
            connection = get_rabbitmq_connection()
            channel = connection.channel()
            channel.exchange_declare(exchange='log_events', exchange_type='topic', durable=True)
            
            result = channel.queue_declare(queue='', exclusive=True)
            queue_name = result.method.queue
            
            # Bind to all log.* routing keys
            channel.queue_bind(exchange='log_events', queue=queue_name, routing_key='log.*')
            
            print(' [*] Waiting for logs. To exit press CTRL+C')
            channel.basic_qos(prefetch_count=1)
            channel.basic_consume(queue=queue_name, on_message_callback=process_message)
            channel.start_consuming()
        except pika.exceptions.AMQPConnectionError:
            print("Connection was closed, retrying...")
            time.sleep(5)
        except KeyboardInterrupt:
            print("Stopping consumer...")
            break
        except Exception as e:
            print(f"Unexpected error: {e}")
            time.sleep(5)

if __name__ == "__main__":
    start_consumer()
