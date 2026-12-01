"""Authorization helpers shared by the on-demand document access endpoints.

Every ``GET .../access`` route follows the same shape:

1. authenticate (router-level ``Depends(get_current_user)``),
2. load the owning row by ID and apply that entity's existing read rules,
3. take the S3 reference *from the database row* (never from the client),
4. call :func:`app.s3_storage.create_document_access` for a fresh short-lived URL.
"""
from __future__ import annotations

from fastapi import Response
from sqlalchemy import false as sql_false
from sqlmodel import Session, select

from app.dept_scope import get_user_allowed_depts
from app.models.interview import Interview
from app.models.user import User, UserRole
from app.team_member_scope import candidate_id_for_team_member


def mark_no_store(response: Response) -> None:
    """Signed URLs must never be cached by browsers, proxies, or CDNs."""
    response.headers["Cache-Control"] = "no-store, max-age=0"
    response.headers["Pragma"] = "no-cache"


def user_can_see_interview_where(session: Session, user: User, *conditions) -> bool:
    """True if at least one interview matching ``conditions`` is inside the user's normal
    interview visibility (team members: their own candidate's interviews; everyone else:
    their allowed departments). Used so a resume profile or candidate photo that appears
    on an interview the user can open is also openable, even across departments."""
    query = select(Interview.id).where(*conditions)
    if user.role == UserRole.TEAM_MEMBER:
        cid = candidate_id_for_team_member(session, user)
        if cid is None:
            return False
        query = query.where(Interview.candidate_id == cid)
    else:
        allowed = get_user_allowed_depts(user, session)
        if allowed is not None:
            if not allowed:
                query = query.where(sql_false())
            else:
                query = query.where(Interview.department_id.in_(allowed))
    return session.exec(query.limit(1)).first() is not None
