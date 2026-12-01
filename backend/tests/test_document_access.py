"""On-demand document access: authorization, S3 failure handling, legacy references."""
import json
from datetime import datetime, timedelta, timezone
from unittest import mock
from urllib.parse import parse_qs, urlparse

import pytest
from botocore.exceptions import NoCredentialsError

from app import s3_storage
from app.config import get_settings
from app.email_ses import interview_document_portal_url, interview_notification_html
from app.models.interview import Interview
from app.models.message import (
    Message,
    MessageAttachment,
    MessageRead,
    MessageThread,
    MessageThreadKind,
    MessageThreadParticipant,
)
from app.models.user import UserRole

from .conftest import BUCKET, auth, expect_head, expect_head_error, new_id


def _signed_parts(url: str):
    parsed = urlparse(url)
    return parsed, {k: v[0] for k, v in parse_qs(parsed.query).items()}


def _assert_fresh_url(body: dict, key: str, disposition: str = "inline"):
    parsed, q = _signed_parts(body["url"])
    assert parsed.hostname.startswith(BUCKET)
    assert parsed.path == f"/{key}"
    assert q["X-Amz-Expires"] == str(s3_storage.ACCESS_URL_EXPIRY)
    signed_at = datetime.strptime(q["X-Amz-Date"], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    assert abs((datetime.now(timezone.utc) - signed_at).total_seconds()) < 30
    assert q["response-content-disposition"].startswith(disposition + ";")
    assert body["expires_in"] == s3_storage.ACCESS_URL_EXPIRY
    # Never leak the secret key; only the (dummy) access key id appears in a SigV4 URL.
    assert "test-secret-key" not in body["url"]


# ─── Interview documents ────────────────────────────────────────────────────


def test_interview_document_success_prefers_highlighted(client, world, s3):
    key = world.interview_a.interview_doc_highlighted_url
    expect_head(s3, key)
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(world.superadmin))
    assert r.status_code == 200, r.text
    _assert_fresh_url(r.json(), key)
    assert "no-store" in r.headers["cache-control"]


def test_interview_document_original_variant_and_download(client, world, s3):
    key = world.interview_a.interview_doc_url
    expect_head(s3, key)
    r = client.get(
        f"/api/v1/interviews/{world.interview_a.id}/document/access",
        params={"variant": "original", "disposition": "attachment"},
        headers=auth(world.manager_a),
    )
    assert r.status_code == 200, r.text
    _assert_fresh_url(r.json(), key, disposition="attachment")


def test_interview_resume_success(client, world, s3):
    key = world.interview_a.resume_url
    expect_head(s3, key)
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/resume/access", headers=auth(world.tm_alice))
    assert r.status_code == 200, r.text
    _assert_fresh_url(r.json(), key)


def test_unauthenticated_requests_are_rejected(client, world, s3):
    url = f"/api/v1/interviews/{world.interview_a.id}/document/access"
    assert client.get(url).status_code in (401, 403)  # HTTPBearer: missing header
    assert client.get(url, headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401


def test_team_member_cannot_open_another_candidates_document(client, world, s3):
    # Aaron is in the same department but the interview belongs to Alice.
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(world.tm_aaron))
    assert r.status_code == 404
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/resume/access", headers=auth(world.tm_aaron))
    assert r.status_code == 404


def test_bd_with_department_view_cannot_open_unowned_interview_document(client, world, s3):
    bd = world.user("bd@x.test", UserRole.BD, dept=world.dept_a,
                    allowed_dept_ids=json.dumps([str(world.dept_a.id)]))
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(bd))
    assert r.status_code == 403


def test_bd_can_open_document_of_interview_they_created(client, world, s3, session):
    bd = world.user("bd2@x.test", UserRole.BD, dept=world.dept_a,
                    allowed_dept_ids=json.dumps([str(world.dept_a.id)]))
    iv = session.get(Interview, world.interview_a.id)
    iv.created_by_user_id = bd.id
    session.add(iv)
    session.commit()
    expect_head(s3, world.interview_a.interview_doc_highlighted_url)
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(bd))
    assert r.status_code == 200, r.text


def test_missing_interview_and_missing_document(client, world, s3):
    r = client.get(f"/api/v1/interviews/{new_id()}/document/access", headers=auth(world.superadmin))
    assert r.status_code == 404
    r = client.get(f"/api/v1/interviews/{world.interview_bare.id}/document/access", headers=auth(world.superadmin))
    assert r.status_code == 404
    r = client.get(
        f"/api/v1/interviews/{world.interview_bare.id}/document/access",
        params={"variant": "highlighted"}, headers=auth(world.superadmin),
    )
    assert r.status_code == 404


def test_client_cannot_choose_the_object_key(client, world, s3):
    """Extra query params are ignored — the key always comes from the DB row."""
    key = world.interview_a.interview_doc_highlighted_url
    expect_head(s3, key)
    r = client.get(
        f"/api/v1/interviews/{world.interview_a.id}/document/access",
        params={"key": "backups/secret.sql.gz", "s3_key": "other/thing.pdf"},
        headers=auth(world.superadmin),
    )
    assert r.status_code == 200
    assert urlparse(r.json()["url"]).path == f"/{key}"


def test_invalid_variant_rejected(client, world, s3):
    r = client.get(
        f"/api/v1/interviews/{world.interview_a.id}/document/access",
        params={"variant": "../../backups"}, headers=auth(world.superadmin),
    )
    assert r.status_code == 422


# ─── S3 failures ─────────────────────────────────────────────────────────────


def test_object_missing_from_s3_returns_404(client, world, s3):
    expect_head_error(s3, world.interview_a.interview_doc_highlighted_url, "404", 404)
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(world.superadmin))
    assert r.status_code == 404
    assert "storage" in r.json()["detail"]


def test_s3_permission_failure_returns_502(client, world, s3):
    expect_head_error(s3, world.interview_a.interview_doc_highlighted_url, "AccessDenied", 403)
    r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(world.superadmin))
    assert r.status_code == 502


def test_missing_aws_credentials_returns_503_without_leaking(client, world):
    fake = mock.Mock()
    fake.head_object.side_effect = NoCredentialsError()
    s3_storage._client_cache.clear()
    s3_storage._client_cache["us-east-1"] = fake
    try:
        r = client.get(f"/api/v1/interviews/{world.interview_a.id}/document/access", headers=auth(world.superadmin))
    finally:
        s3_storage._client_cache.clear()
    assert r.status_code == 503
    assert "credential" not in r.text.lower()


# ─── Legacy references and expiry ────────────────────────────────────────────

LEGACY_EXPIRED_PRESIGNED = (
    "https://test-private-bucket.s3.amazonaws.com/interview_docs/legacy/old.pdf"
    "?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20240101T000000Z&X-Amz-Expires=3600"
    "&X-Amz-Signature=deadbeef"
)


@pytest.mark.parametrize(
    "stored, key",
    [
        ("https://test-private-bucket.s3.amazonaws.com/interview_docs/legacy/a.pdf", "interview_docs/legacy/a.pdf"),
        ("https://test-private-bucket.s3.us-east-1.amazonaws.com/interview_docs/legacy/b.pdf", "interview_docs/legacy/b.pdf"),
        ("https://s3.us-east-1.amazonaws.com/test-private-bucket/interview_docs/legacy/c.pdf", "interview_docs/legacy/c.pdf"),
        ("https://test-private-bucket.s3.amazonaws.com/interview_docs/legacy/My%20File.pdf", "interview_docs/legacy/My File.pdf"),
        (LEGACY_EXPIRED_PRESIGNED, "interview_docs/legacy/old.pdf"),
    ],
)
def test_legacy_full_url_records_get_a_fresh_url(client, world, s3, session, stored, key):
    iv = session.get(Interview, world.interview_bare.id)
    iv.interview_doc_url = stored
    session.add(iv)
    session.commit()
    expect_head(s3, key)
    r = client.get(f"/api/v1/interviews/{iv.id}/document/access", headers=auth(world.superadmin))
    assert r.status_code == 200, r.text
    _, q = _signed_parts(r.json()["url"])
    assert q["X-Amz-Date"] != "20240101T000000Z"
    assert "deadbeef" not in r.json()["url"]
    # The stored reference is left exactly as it was (no destructive rewrite).
    session.expire_all()
    assert session.get(Interview, iv.id).interview_doc_url == stored


def test_every_click_gets_a_newly_signed_url(client, world, s3):
    key = world.interview_a.interview_doc_highlighted_url
    url = f"/api/v1/interviews/{world.interview_a.id}/document/access"
    expect_head(s3, key)
    first = client.get(url, headers=auth(world.superadmin)).json()
    later = datetime.now(timezone.utc) + timedelta(days=30)
    expect_head(s3, key)
    # A month later: the first URL is long dead, but the same button just signs a new one.
    with mock.patch("botocore.auth.get_current_datetime", return_value=later.replace(tzinfo=None)):
        second = client.get(url, headers=auth(world.superadmin)).json()
    _, q1 = _signed_parts(first["url"])
    _, q2 = _signed_parts(second["url"])
    assert q1["X-Amz-Date"] != q2["X-Amz-Date"]
    assert q2["X-Amz-Date"].startswith(later.strftime("%Y%m%d"))
    assert q1["X-Amz-Signature"] != q2["X-Amz-Signature"]


# ─── Resume profiles ─────────────────────────────────────────────────────────


def test_resume_profile_in_scope(client, world, s3):
    expect_head(s3, "resumes/profile-a.pdf")
    r = client.get(f"/api/v1/resume-profiles/{world.profile_a.id}/resume/access", headers=auth(world.manager_a))
    assert r.status_code == 200, r.text
    _assert_fresh_url(r.json(), "resumes/profile-a.pdf")
    assert "Profile A resume.pdf" in r.json()["url"].replace("%20", " ")


def test_resume_profile_cross_department_forbidden(client, world, s3):
    r = client.get(f"/api/v1/resume-profiles/{world.profile_b.id}/resume/access", headers=auth(world.manager_a))
    assert r.status_code == 403


def test_resume_profile_visible_through_an_interview(client, world, s3, session):
    session.add(Interview(company_id=world.company.id, resume_profile_id=world.profile_b.id, role="Eng", round="R1",
                          department_id=world.dept_a.id))
    session.commit()
    expect_head(s3, "resumes/profile-b.pdf")
    r = client.get(f"/api/v1/resume-profiles/{world.profile_b.id}/resume/access", headers=auth(world.manager_a))
    assert r.status_code == 200, r.text


def test_resume_profile_without_resume_and_unknown_id(client, world, s3, session):
    world.profile_a.resume_url = None
    session.add(world.profile_a)
    session.commit()
    r = client.get(f"/api/v1/resume-profiles/{world.profile_a.id}/resume/access", headers=auth(world.superadmin))
    assert r.status_code == 404
    r = client.get(f"/api/v1/resume-profiles/{new_id()}/resume/access", headers=auth(world.superadmin))
    assert r.status_code == 404


# ─── Candidate avatars ───────────────────────────────────────────────────────


def test_candidate_avatar_scoping(client, world, s3):
    expect_head(s3, "candidate_avatars/alice.jpg")
    r = client.get(f"/api/v1/candidates/{world.cand_a.id}/avatar/access", headers=auth(world.manager_a))
    assert r.status_code == 200, r.text
    r = client.get(f"/api/v1/candidates/{world.cand_a.id}/avatar/access", headers=auth(world.manager_b))
    assert r.status_code == 403
    r = client.get(f"/api/v1/candidates/{world.cand_a2.id}/avatar/access", headers=auth(world.manager_a))
    assert r.status_code == 404  # no photo


# ─── Message attachments ─────────────────────────────────────────────────────


@pytest.fixture()
def dm(world, session):
    thread = MessageThread(kind=MessageThreadKind.DM)
    session.add(thread)
    session.commit()
    for u in (world.manager_a, world.tm_alice):
        session.add(MessageThreadParticipant(thread_id=thread.id, user_id=u.id))
    msg = Message(thread_id=thread.id, sender_id=world.manager_a.id, body="see attached")
    session.add(msg)
    session.commit()
    att = MessageAttachment(message_id=msg.id, s3_key="message_attachments/t/file.pdf",
                            filename="Offer letter.pdf", content_type="application/pdf",
                            thumbnail_s3_key="message_attachments/t/file-thumb.jpg")
    session.add(att)
    session.commit()
    session.refresh(att)
    session.refresh(msg)
    return thread, msg, att


def test_attachment_participant_access(client, world, s3, dm):
    _, _, att = dm
    expect_head(s3, att.s3_key)
    r = client.get(f"/api/v1/messages/attachments/{att.id}/access",
                   params={"disposition": "attachment"}, headers=auth(world.tm_alice))
    assert r.status_code == 200, r.text
    _assert_fresh_url(r.json(), att.s3_key, disposition="attachment")
    assert r.json()["filename"] == "Offer letter.pdf"

    expect_head(s3, att.thumbnail_s3_key)
    r = client.get(f"/api/v1/messages/attachments/{att.id}/access",
                   params={"variant": "thumbnail"}, headers=auth(world.tm_alice))
    assert r.status_code == 200
    _assert_fresh_url(r.json(), att.thumbnail_s3_key)


def test_attachment_non_participant_forbidden(client, world, s3, dm):
    _, _, att = dm
    r = client.get(f"/api/v1/messages/attachments/{att.id}/access", headers=auth(world.tm_aaron))
    assert r.status_code == 403


def test_attachment_hidden_after_delete_or_clear(client, world, s3, dm, session):
    thread, msg, att = dm
    session.add(MessageRead(user_id=world.tm_alice.id, thread_id=thread.id,
                            cleared_at=msg.created_at + timedelta(seconds=1)))
    session.commit()
    r = client.get(f"/api/v1/messages/attachments/{att.id}/access", headers=auth(world.tm_alice))
    assert r.status_code == 404

    msg.deleted_at = datetime.utcnow()
    session.add(msg)
    session.commit()
    r = client.get(f"/api/v1/messages/attachments/{att.id}/access", headers=auth(world.manager_a))
    assert r.status_code == 404
    r = client.get(f"/api/v1/messages/attachments/{new_id()}/access", headers=auth(world.manager_a))
    assert r.status_code == 404


# ─── Backups ─────────────────────────────────────────────────────────────────


def test_backup_download_superadmin_only_and_key_validated(client, world, s3):
    good = "backups/rizviz-db-20260101-000000Z.sql.gz"
    r = client.get("/api/v1/admin/backup/download", params={"key": good}, headers=auth(world.manager_a))
    assert r.status_code == 403
    for bad in ("interview_docs/a/doc.pdf", "backups/../interview_docs/a.sql.gz",
                "backups/nested/x.sql.gz", "/backups/x.sql.gz"):
        r = client.get("/api/v1/admin/backup/download", params={"key": bad}, headers=auth(world.superadmin))
        assert r.status_code == 400, bad
    expect_head(s3, good)
    r = client.get("/api/v1/admin/backup/download", params={"key": good}, headers=auth(world.superadmin))
    assert r.status_code == 200, r.text
    _assert_fresh_url(r.json(), good, disposition="attachment")


# ─── IAM role / uploads / email ──────────────────────────────────────────────


def test_s3_client_uses_default_credential_chain():
    """No static keys are passed, so on EC2 boto3 resolves the instance-role credentials."""
    s3_storage._client_cache.clear()
    with mock.patch("boto3.client") as factory:
        s3_storage.get_s3_client(get_settings())
    s3_storage._client_cache.clear()
    factory.assert_called_once()
    args, kwargs = factory.call_args
    assert args == ("s3",)
    assert kwargs["region_name"] == "us-east-1"
    assert not {"aws_access_key_id", "aws_secret_access_key", "aws_session_token"} & set(kwargs)
    assert kwargs["config"].signature_version == "s3v4"


def test_backup_module_shares_the_document_client():
    from app import backup_db

    sentinel = object()
    s3_storage._client_cache.clear()
    s3_storage._client_cache["us-east-1"] = sentinel
    try:
        assert backup_db.get_s3_client(get_settings()) is sentinel
    finally:
        s3_storage._client_cache.clear()


def test_presigned_upload_unchanged_and_has_no_acl(client, world, s3):
    r = client.post(
        f"/api/v1/interviews/{world.interview_a.id}/presign-upload",
        json={"upload_type": "resume", "content_type": "application/pdf"},
        headers=auth(world.superadmin),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["s3_key"].startswith(f"interview_resumes/{world.interview_a.id}/")
    _, q = _signed_parts(body["upload_url"])
    assert "x-amz-acl" not in {k.lower() for k in q}
    assert "x-amz-acl" not in q.get("X-Amz-SignedHeaders", "")

    r = client.post(
        f"/api/v1/interviews/{world.interview_a.id}/confirm-upload",
        json={"upload_type": "resume", "s3_key": "interview_resumes/someone-else/x.pdf"},
        headers=auth(world.superadmin),
    )
    assert r.status_code == 400


def test_email_links_to_permanent_portal_url(world):
    url = interview_document_portal_url(get_settings(), world.interview_a)
    assert url == f"https://portal.example.test/documents/interviews/{world.interview_a.id}"
    assert interview_document_portal_url(get_settings(), world.interview_bare) is None
    html = interview_notification_html(
        candidate_name="Alice", company_name="Acme", role="Eng", round_name="R1",
        interview_date=None, time_est=None, time_pkt=None, interviewer=None,
        interview_link=None, is_phone_call=False,
        interview_doc_url="https://signed.example/x", interview_doc_portal_url=url,
    )
    assert f'href="{url}"' in html
    assert "https://signed.example/x" in html
