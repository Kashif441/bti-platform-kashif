"""
app/workers/log_consumer.py
Entry point for the Docker worker container.
Starts the RabbitMQ consumer that feeds events into the ML pipeline.
"""
from app.workers.pipeline_worker import start_consumer

if __name__ == "__main__":
    start_consumer()
