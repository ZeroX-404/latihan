import hashlib
import hmac
import json
import secrets
import uuid

from flask import current_app

from ..extensions import db
from ..models import ChallengeFlag, ChallengeInstance, ChallengeProgress, HintUnlock, User, utcnow
from .catalog import BY_SLUG


def initial_state(slug):
    if slug == "session":
        return {"sessions": {}}
    if slug == "account-takeover":
        return {"accounts": {
            "student": {"id": 1203, "password_hash": "", "reset_token": None, "mailbox": []},
            "principal": {"id": 1204, "password_hash": "", "reset_token": None, "mailbox": []},
        }}
    if slug == "business-logic":
        return {"balance": 250, "purchases": [], "voucher_uses": 0}
    if slug == "xss":
        return {"comments": []}
    return {}


def make_flag(user_id, slug, instance_id):
    key = current_app.config["FLAG_MASTER_KEY"].encode("utf-8")
    value = f"{user_id}:{slug}:{instance_id}".encode("utf-8")
    digest = hmac.new(key, value, hashlib.sha256).hexdigest()[:20]
    return f"SESSION2{{{digest}}}"


def ensure_instance(user: User, slug: str):
    if slug not in BY_SLUG:
        raise KeyError(slug)
    instance = ChallengeInstance.query.filter_by(user_id=user.id, slug=slug).first()
    if instance:
        return instance
    instance_id = str(uuid.uuid4())
    instance = ChallengeInstance(id=instance_id, user_id=user.id, slug=slug,
                                 state_json=json.dumps(initial_state(slug), separators=(",", ":")))
    db.session.add(instance)
    db.session.flush()
    db.session.add(ChallengeFlag(instance_id=instance_id, slug=slug, flag=make_flag(user.id, slug, instance_id)))
    db.session.commit()
    return instance


def state_of(instance):
    return json.loads(instance.state_json)


def save_state(instance, state):
    instance.state_json = json.dumps(state, separators=(",", ":"))
    db.session.add(instance)
    db.session.commit()


def flag_for(instance):
    row = ChallengeFlag.query.filter_by(instance_id=instance.id, slug=instance.slug).first()
    return row.flag if row else None


def issue_access_token(instance):
    token = secrets.token_urlsafe(32)
    instance.access_token_hash = hashlib.sha256(token.encode()).hexdigest()
    db.session.commit()
    return token


def mark_solved(user_id, slug):
    row = ChallengeProgress.query.filter_by(user_id=user_id, slug=slug).first()
    if row is None:
        row = ChallengeProgress(user_id=user_id, slug=slug)
        db.session.add(row)
    if not row.solved:
        row.solved = True
        row.solved_at = utcnow()
        row.points = BY_SLUG[slug]["points"]
    db.session.commit()
    return row


def reset_instance(user, slug):
    instance = ChallengeInstance.query.filter_by(user_id=user.id, slug=slug).first()
    if instance:
        db.session.delete(instance)
    ChallengeProgress.query.filter_by(user_id=user.id, slug=slug).delete()
    HintUnlock.query.filter_by(user_id=user.id, slug=slug).delete()
    db.session.commit()
    return ensure_instance(user, slug)


def progress_for(user_id):
    return {row.slug: row for row in ChallengeProgress.query.filter_by(user_id=user_id).all()}
