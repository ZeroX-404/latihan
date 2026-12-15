import hashlib
from datetime import timedelta, timezone
from functools import wraps

from flask import abort, current_app, g, request

from .extensions import db
from .models import RateLimitHit, SessionRecord, User, utcnow


def token_hash(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def load_identity():
    g.current_user = None
    g.instructor = False
    now = utcnow()
    for cookie_name, instructor in ((current_app.config["AUTH_COOKIE"], False),
                                    (current_app.config["INSTRUCTOR_COOKIE"], True)):
        raw = request.cookies.get(cookie_name)
        if not raw:
            continue
        record = SessionRecord.query.filter_by(token_hash=token_hash(raw), instructor=instructor).first()
        expires_at = record.expires_at if record else None
        if expires_at and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if not record or expires_at <= now:
            continue
        if instructor:
            g.instructor = True
        elif record.user_id:
            g.current_user = db.session.get(User, record.user_id)


def login_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not getattr(g, "current_user", None):
            abort(401)
        return fn(*args, **kwargs)
    return wrapped


def instructor_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not getattr(g, "instructor", False):
            abort(401)
        return fn(*args, **kwargs)
    return wrapped


def consume_limit(bucket, limit, seconds):
    now = utcnow()
    cutoff = now - timedelta(seconds=seconds)
    RateLimitHit.query.filter(RateLimitHit.bucket == bucket, RateLimitHit.created_at < cutoff).delete(synchronize_session=False)
    count = RateLimitHit.query.filter(RateLimitHit.bucket == bucket, RateLimitHit.created_at >= cutoff).count()
    if count >= limit:
        return False
    db.session.add(RateLimitHit(bucket=bucket, created_at=now))
    db.session.commit()
    return True
