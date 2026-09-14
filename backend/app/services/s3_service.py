# backend/app/services/s3_service.py
import boto3
from botocore.client import Config
from app.core.config import settings
import io

def _get_client():
    return boto3.client(
        's3',
        endpoint_url=settings.MINIO_URL,          # e.g. http://localhost:9000
        aws_access_key_id=settings.MINIO_USER,
        aws_secret_access_key=settings.MINIO_PASS,
        config=Config(signature_version='s3v4'),
        region_name='us-east-1'
    )

BUCKET = "bti-evidence"

def ensure_bucket():
    """Create bucket if it doesn't exist."""
    client = _get_client()
    try:
        client.head_bucket(Bucket=BUCKET)
    except:
        client.create_bucket(Bucket=BUCKET)
    return BUCKET

def upload_file(file_bytes: bytes, filename: str, content_type: str = "application/octet-stream") -> str:
    """Upload a file to MinIO. Returns the S3 key."""
    ensure_bucket()
    client = _get_client()
    key = f"evidence/{filename}"
    client.put_object(
        Bucket=BUCKET,
        Key=key,
        Body=file_bytes,
        ContentType=content_type
    )
    return key

def list_files(prefix: str = "evidence/") -> list:
    """List all files in the bucket under prefix."""
    client = _get_client()
    response = client.list_objects_v2(Bucket=BUCKET, Prefix=prefix)
    return [obj['Key'] for obj in response.get('Contents', [])]

def get_presigned_url(key: str, expires_in: int = 3600) -> str:
    """Generate a pre-signed URL valid for `expires_in` seconds."""
    client = _get_client()
    url = client.generate_presigned_url(
        'get_object',
        Params={'Bucket': BUCKET, 'Key': key},
        ExpiresIn=expires_in
    )
    return url
