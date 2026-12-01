"""Private S3 object storage helpers.

Policy: the database stores only S3 object *keys*. Authenticated API responses
hand out short-lived presigned GET URLs generated from those keys. Permanent
public S3 URLs are never stored or returned.

Presigned URLs embedded in list/detail responses are a convenience only — they
expire. Clients open documents through the per-document ``.../access`` endpoints,
which re-check authorization and call :func:`create_document_access` to sign a
fresh URL on every click (see ``app/document_access.py``).
"""
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
from urllib.parse import unquote, urlparse

from fastapi import HTTPException, status
from pydantic import BaseModel

logger = logging.getLogger(__name__)

# Default lifetime of a presigned GET URL returned by the API.
DEFAULT_URL_EXPIRY = 3600

# Lifetime of a URL handed out by an on-demand access endpoint. It is consumed
# immediately by the client that asked for it, so it can be short.
ACCESS_URL_EXPIRY = 300

Disposition = Literal["inline", "attachment"]

_client_cache: dict = {}


def get_s3_client(settings):
    """Shared S3 client. Credentials come from boto3's default provider chain — the EC2
    instance role in production, env vars / ~/.aws locally — never from app settings.

    SigV4 is pinned explicitly: without it, botocore presigns us-east-1 URLs with legacy
    SigV2, which AWS has deprecated (buckets created after June 2020 reject it)."""
    import boto3
    from botocore.config import Config

    region = settings.AWS_REGION
    if region not in _client_cache:
        _client_cache[region] = boto3.client(
            "s3",
            region_name=region,
            config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
        )
    return _client_cache[region]


def object_key(value: Optional[str]) -> Optional[str]:
    """Normalize a stored value or client-supplied value to a bare S3 object key.

    Accepts a bare key, a legacy permanent S3 URL, or a presigned URL (e.g. one the
    frontend echoes back on update) and returns just the key.
    """
    if value is None:
        return None
    v = value.strip()
    if not v:
        return None
    if v.startswith(("http://", "https://")):
        parsed = urlparse(v)
        path = unquote(parsed.path).lstrip("/")
        host = (parsed.hostname or "").lower()
        # Path-style URL (s3.<region>.amazonaws.com/<bucket>/<key>): drop the bucket segment.
        if host.startswith("s3.") or host.startswith("s3-") or host == "s3.amazonaws.com":
            path = path.split("/", 1)[1] if "/" in path else ""
        return path or None
    return v.lstrip("/")


def presigned_get_url(
    settings, value: Optional[str], expiry: int = DEFAULT_URL_EXPIRY
) -> Optional[str]:
    """Return a temporary presigned GET URL for a stored key (or legacy URL).

    Returns None (never a permanent public URL) if no key is stored or signing fails.
    """
    key = object_key(value)
    if not key or not settings.AWS_S3_BUCKET_NAME:
        return None
    try:
        return get_s3_client(settings).generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.AWS_S3_BUCKET_NAME, "Key": key},
            ExpiresIn=expiry,
        )
    except Exception:
        logger.warning("Failed to generate presigned URL for key %s", key)
        return None


# ─── On-demand document access ────────────────────────────────────────────────


class DocumentAccess(BaseModel):
    """A freshly signed, short-lived URL for one private document."""

    url: str
    expires_in: int
    expires_at: datetime
    filename: Optional[str] = None


_NOT_FOUND_CODES = {"404", "NoSuchKey", "NotFound"}
_DENIED_CODES = {"403", "AccessDenied", "Forbidden"}
_UNSAFE_FILENAME_CHARS = re.compile(r'[^A-Za-z0-9._ -]+')


def _safe_filename(name: str) -> str:
    cleaned = _UNSAFE_FILENAME_CHARS.sub("_", name).strip(" .") or "document"
    return cleaned[:150]


def create_document_access(
    settings,
    stored_value: Optional[str],
    *,
    filename: Optional[str] = None,
    disposition: Disposition = "inline",
    expiry: int = ACCESS_URL_EXPIRY,
    verify_exists: bool = True,
) -> DocumentAccess:
    """Sign a fresh GET URL for a document the caller has *already been authorized* to read.

    ``stored_value`` must come from the database (a key or a legacy S3 URL), never from
    the client. Raises HTTPException:
      404 — nothing stored, or the object is missing from the bucket
      502 — S3 refused the server's own request (IAM policy problem)
      503 — bucket not configured / no AWS credentials / S3 unreachable
    """
    from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError

    key = object_key(stored_value)
    if not key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    bucket = settings.AWS_S3_BUCKET_NAME
    if not bucket:
        logger.error("Document access requested but AWS_S3_BUCKET_NAME is not set")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Document storage is not configured")

    client = get_s3_client(settings)
    if verify_exists:
        try:
            client.head_object(Bucket=bucket, Key=key)
        except ClientError as e:
            code = str(e.response.get("Error", {}).get("Code", ""))
            if code in _NOT_FOUND_CODES:
                logger.warning("Document object missing from S3: key=%s", key)
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="The document file could not be found in storage",
                ) from None
            if code in _DENIED_CODES:
                # Without s3:ListBucket, S3 also answers 403 for a missing key.
                logger.error(
                    "S3 denied HeadObject for key=%s — check the instance role grants "
                    "s3:GetObject (and s3:ListBucket for accurate 404s) on the bucket",
                    key,
                )
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Document storage refused access to this file",
                ) from None
            logger.error("S3 HeadObject failed for key=%s (code=%s)", key, code)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Document storage is temporarily unavailable",
            ) from None
        except NoCredentialsError:
            logger.error("No AWS credentials available (instance role / env) for S3 document access")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Document storage is temporarily unavailable",
            ) from None
        except BotoCoreError as e:
            logger.error("S3 HeadObject failed for key=%s: %s", key, type(e).__name__)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Document storage is temporarily unavailable",
            ) from None

    name = _safe_filename(filename or key.rsplit("/", 1)[-1])
    params = {
        "Bucket": bucket,
        "Key": key,
        "ResponseContentDisposition": f'{disposition}; filename="{name}"',
    }
    try:
        url = client.generate_presigned_url("get_object", Params=params, ExpiresIn=expiry)
    except (BotoCoreError, ClientError) as e:
        logger.error("Failed to sign document URL for key=%s: %s", key, type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Document storage is temporarily unavailable",
        ) from None

    return DocumentAccess(
        url=url,
        expires_in=expiry,
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=expiry),
        filename=name,
    )
