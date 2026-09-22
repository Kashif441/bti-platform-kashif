"""
clear_minio.py
Run directly from backend directory to clear all files in the MinIO bti-backups bucket.
"""
import sys
import os

try:
    from app.api.v1.endpoints.storage import get_s3_client, S3_BUCKET
except ImportError:
    from app.services.s3_service import get_s3_client
    S3_BUCKET = "bti-backups"

def main():
    print(f"Connecting to MinIO bucket '{S3_BUCKET}'...")
    s3 = get_s3_client()
    resp = s3.list_objects_v2(Bucket=S3_BUCKET)
    contents = resp.get("Contents", [])

    if not contents:
        print(f"Bucket '{S3_BUCKET}' is already empty!")
        return

    print(f"Found {len(contents)} object(s). Deleting...")
    for item in contents:
        key = item["Key"]
        s3.delete_object(Bucket=S3_BUCKET, Key=key)
        print(f"  🗑️ Deleted: {key}")

    print(f"\n✅ Success: All {len(contents)} object(s) removed from '{S3_BUCKET}'. Bucket is clean.")

if __name__ == "__main__":
    main()
