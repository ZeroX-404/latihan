from datetime import datetime, timezone

from .extensions import db


def utcnow():
    return datetime.now(timezone.utc)


class User(db.Model):
    __tablename__ = "users"
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(48), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class SessionRecord(db.Model):
    __tablename__ = "sessions"
    id = db.Column(db.String(36), primary_key=True)
    token_hash = db.Column(db.String(64), unique=True, nullable=False, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    instructor = db.Column(db.Boolean, default=False, nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)


class ChallengeInstance(db.Model):
    __tablename__ = "challenge_instances"
    id = db.Column(db.String(36), primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = db.Column(db.String(48), nullable=False)
    state_json = db.Column(db.Text, nullable=False)
    access_token_hash = db.Column(db.String(64), unique=True, nullable=True, index=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
    __table_args__ = (db.UniqueConstraint("user_id", "slug", name="uq_instance_user_slug"),)


class ChallengeFlag(db.Model):
    __tablename__ = "challenge_flags"
    id = db.Column(db.Integer, primary_key=True)
    instance_id = db.Column(db.String(36), db.ForeignKey("challenge_instances.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = db.Column(db.String(48), nullable=False)
    flag = db.Column(db.String(100), nullable=False)
    __table_args__ = (db.UniqueConstraint("instance_id", "slug", name="uq_flag_instance_slug"),)


class ChallengeProgress(db.Model):
    __tablename__ = "challenge_progress"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = db.Column(db.String(48), nullable=False)
    solved = db.Column(db.Boolean, default=False, nullable=False)
    solved_at = db.Column(db.DateTime(timezone=True), nullable=True)
    points = db.Column(db.Integer, default=0, nullable=False)
    __table_args__ = (db.UniqueConstraint("user_id", "slug", name="uq_progress_user_slug"),)


class Submission(db.Model):
    __tablename__ = "submissions"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = db.Column(db.String(48), nullable=False)
    accepted = db.Column(db.Boolean, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class HintUnlock(db.Model):
    __tablename__ = "hint_unlocks"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = db.Column(db.String(48), nullable=False)
    level = db.Column(db.Integer, nullable=False)
    unlocked_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)
    __table_args__ = (db.UniqueConstraint("user_id", "slug", "level", name="uq_hint_user_slug_level"),)


class UserProfile(db.Model):
    __tablename__ = "user_profiles"
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name = db.Column(db.String(80), nullable=False, default="Learner")
    bio = db.Column(db.String(240), nullable=False, default="")


class RateLimitHit(db.Model):
    __tablename__ = "rate_limit_hits"
    id = db.Column(db.Integer, primary_key=True)
    bucket = db.Column(db.String(120), nullable=False, index=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False, index=True)
