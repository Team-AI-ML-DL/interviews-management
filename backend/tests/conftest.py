"""Test harness: in-memory SQLite + the real routers + a stubbed S3 client.

Nothing here talks to PostgreSQL or AWS. Environment variables are set *before* the app
is imported so a developer's local ``.env`` (real DB URL, real secrets) is never used.
"""
import os

os.environ.update(
    {
        "DATABASE_URL": "postgresql://test:test@127.0.0.1:1/never-connected",
        "JWT_SECRET_KEY": "test-only-secret",
        "AWS_S3_BUCKET_NAME": "test-private-bucket",
        "AWS_REGION": "us-east-1",
        "CLIENT_URL": "https://portal.example.test",
        "MASTER_PASSWORD": "",
    }
)

import json
import uuid
from datetime import datetime, timedelta

import boto3
import pytest
from botocore.stub import Stubber
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

import app.models  # noqa: F401 — registers every table on SQLModel.metadata
from app import s3_storage
from app.config import get_settings
from app.database import get_session
from app.models.candidate import Candidate
from app.models.company import Company
from app.models.department import Department
from app.models.interview import Interview
from app.models.resume_profile import ResumeProfile
from app.models.user import User, UserRole
from app.routers import backup, candidates, interviews, messages, resume_profiles

BUCKET = "test-private-bucket"


@pytest.fixture()
def engine():
    eng = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    SQLModel.metadata.create_all(eng)
    yield eng
    eng.dispose()


@pytest.fixture()
def session(engine):
    with Session(engine) as s:
        yield s


@pytest.fixture()
def client(engine):
    app = FastAPI()
    for r in (interviews, resume_profiles, candidates, messages, backup):
        app.include_router(r.router)

    def _session_override():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[get_session] = _session_override
    return TestClient(app)


@pytest.fixture()
def s3():
    """A real boto3 S3 client (so presigning is genuine SigV4) with network calls stubbed.

    Dummy static credentials are used *only* here so signing works offline; production code
    relies on the default provider chain (EC2 instance role) — see test_iam_role_client.
    """
    from botocore.config import Config

    real = boto3.client(
        "s3",
        region_name="us-east-1",
        aws_access_key_id="AKIATESTTESTTESTTEST",
        aws_secret_access_key="test-secret-key",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )
    stubber = Stubber(real)
    s3_storage._client_cache.clear()
    s3_storage._client_cache["us-east-1"] = real
    with stubber:
        yield stubber
    s3_storage._client_cache.clear()


def expect_head(stubber: Stubber, key: str) -> None:
    stubber.add_response("head_object", {"ContentLength": 10}, {"Bucket": BUCKET, "Key": key})


def expect_head_error(stubber: Stubber, key: str, code: str, status: int) -> None:
    stubber.add_client_error(
        "head_object",
        service_error_code=code,
        http_status_code=status,
        expected_params={"Bucket": BUCKET, "Key": key},
    )


def auth(user: User) -> dict:
    token = jwt.encode(
        {"user_id": str(user.id), "exp": datetime.utcnow() + timedelta(hours=1)},
        get_settings().JWT_SECRET_KEY,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


class World:
    """Two departments, users in various roles, and documents in each department."""

    def __init__(self, session: Session):
        self.s = session
        self.dept_a = self._add(Department(name="Dept A", slug="a"))
        self.dept_b = self._add(Department(name="Dept B", slug="b"))
        self.company = self._add(Company(name="Acme"))

        self.superadmin = self.user("admin@x.test", UserRole.SUPERADMIN)
        self.manager_a = self.user("lead-a@x.test", UserRole.DEPT_LEAD, dept=self.dept_a)
        self.manager_b = self.user("lead-b@x.test", UserRole.DEPT_LEAD, dept=self.dept_b)

        self.cand_a = self._add(
            Candidate(
                name="Alice", email="alice@x.test", department_id=self.dept_a.id,
                department_ids=json.dumps([str(self.dept_a.id)]),
                avatar_url="candidate_avatars/alice.jpg",
            )
        )
        self.cand_a2 = self._add(
            Candidate(
                name="Aaron", email="aaron@x.test", department_id=self.dept_a.id,
                department_ids=json.dumps([str(self.dept_a.id)]),
            )
        )
        self.tm_alice = self.user("alice@x.test", UserRole.TEAM_MEMBER, dept=self.dept_a)
        self.tm_aaron = self.user("aaron@x.test", UserRole.TEAM_MEMBER, dept=self.dept_a)

        self.profile_a = self._add(
            ResumeProfile(name="Profile A", department_id=self.dept_a.id,
                          resume_url="resumes/profile-a.pdf")
        )
        self.profile_b = self._add(
            ResumeProfile(name="Profile B", department_id=self.dept_b.id,
                          resume_url="resumes/profile-b.pdf")
        )
        self.interview_a = self._add(
            Interview(
                company_id=self.company.id, candidate_id=self.cand_a.id, role="Eng", round="R1",
                resume_profile_id=self.profile_a.id, department_id=self.dept_a.id,
                interview_doc_url="interview_docs/a/doc.pdf",
                interview_doc_highlighted_url="interview_docs/a/doc_highlighted.pdf",
                resume_url="interview_resumes/a/resume.pdf",
                created_by_user_id=self.superadmin.id,
            )
        )
        self.interview_bare = self._add(
            Interview(
                company_id=self.company.id, candidate_id=self.cand_a.id, role="Eng", round="R1",
                resume_profile_id=self.profile_a.id, department_id=self.dept_a.id,
            )
        )

    def _add(self, obj):
        self.s.add(obj)
        self.s.commit()
        self.s.refresh(obj)
        return obj

    def user(self, email, role, dept=None, **kw) -> User:
        return self._add(
            User(email=email, full_name=email.split("@")[0], hashed_password="x", role=role,
                 department_id=dept.id if dept else None, must_change_password=False, **kw)
        )


@pytest.fixture()
def world(session) -> World:
    return World(session)


def new_id() -> str:
    return str(uuid.uuid4())
