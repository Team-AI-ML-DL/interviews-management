# Rizviz Analytics Portal - Backend

A FastAPI service with PostgreSQL (SQLModel) that powers the analytics portal.

## Prerequisites

- Python 3.12+
- PostgreSQL database running

## Setup Instructions

**1. Create & Activate Virtual Environment**

```bash
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
```

**2. Install Dependencies**

```bash
pip install -r requirements.txt
```

**3. Configure Environment Variables**
Copy the example environment file and configure your database credentials:

```bash
cp .env.example .env
```

Ensure your `DATABASE_URL` in `.env` is correct. Example:
`DATABASE_URL=postgresql://user:password@localhost:5432/rizviz-interviews-ai`

**4. Seed Database (Optional)**
If you want to initialize the database with records from the Excel spreadsheet:

```bash
python -m app.seed
```

_Note: This automatically creates the schema tables on the first run._

## Running the Server

Start the local development server with live reload:

```bash
uvicorn app.main:app --reload --port 8000
```

The API will be available at: http://localhost:8000
Interactive API Docs (Swagger): http://localhost:8000/docs

## Running Tests

```bash
pip install -r requirements-dev.txt
pytest
```

Tests use in-memory SQLite and a stubbed S3 client — they never touch PostgreSQL or AWS,
and they override `DATABASE_URL`/`JWT_SECRET_KEY` so a local `.env` is never used.

## Private Documents (S3)

The bucket stays private. The database stores S3 object **keys** (legacy rows holding full
S3 URLs are still read correctly). Every View/Download button calls an authenticated
endpoint that re-checks permissions and signs a fresh URL valid for 5 minutes:

| Document | Endpoint |
|---|---|
| Interview document (highlighted copy if any) | `GET /api/v1/interviews/{id}/document/access?variant=auto\|original\|highlighted&disposition=inline\|attachment` |
| Interview resume | `GET /api/v1/interviews/{id}/resume/access` |
| Resume profile resume | `GET /api/v1/resume-profiles/{id}/resume/access` |
| Candidate photo | `GET /api/v1/candidates/{id}/avatar/access` |
| Message attachment / PDF thumbnail | `GET /api/v1/messages/attachments/{id}/access?variant=file\|thumbnail` |
| Database backup (superadmin) | `GET /api/v1/admin/backup/download?key=backups/<file>.sql.gz` |

Each returns `{url, expires_in, expires_at, filename}` with `Cache-Control: no-store`.
`*_url` fields in list/detail responses are still returned for backward compatibility but
expire after an hour — clients must not reuse them for View/Download. Emails link to
`{CLIENT_URL}/documents/interviews/{id}`, which never expires (sign-in required).

### AWS credentials and IAM

The S3 client uses boto3's default credential chain (EC2 instance role in production) and
SigV4 signing. No `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` are needed on EC2. The
instance role needs:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::rizviz-interviews-prod/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::rizviz-interviews-prod"
    }
  ]
}
```

`s3:ListBucket` lets missing files return 404 instead of 403 (without it S3 reports a missing
key as AccessDenied, which the API surfaces as 502) and powers the backup list.
Objects are uploaded without ACLs (bucket uses *Bucket owner enforced*).

### Bucket CORS

Browsers upload directly to S3 (presigned PUT) and the web app `fetch()`es avatars, so the
bucket needs a CORS rule for the frontend origins (opening documents in a tab does not):

```json
[
  {
    "AllowedOrigins": ["https://<your-vercel-domain>", "http://localhost:3000"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```
