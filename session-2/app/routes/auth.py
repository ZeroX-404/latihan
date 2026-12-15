from datetime import timedelta
import secrets
import uuid

from flask import Blueprint, current_app, flash, g, make_response, redirect, render_template, request, url_for
from werkzeug.security import check_password_hash, generate_password_hash

from ..extensions import db
from ..models import SessionRecord, User, UserProfile, utcnow
from ..security import consume_limit, token_hash

bp = Blueprint("auth", __name__)


def _set_auth_cookie(response, name, raw):
    response.set_cookie(name, raw, max_age=12 * 3600, httponly=True, secure=current_app.config["APP_ENV"] == "production", samesite="Lax", path="/")
    return response


@bp.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        username = request.form.get("username", "").strip().lower()
        password = request.form.get("password", "")
        invite = request.form.get("invite", "")
        if not consume_limit("register:" + (request.remote_addr or "unknown"), 100, 3600):
            return "Rate limit", 429
        if invite != current_app.config["LAB_INVITE_CODE"]:
            flash("Kode undangan tidak valid.")
        elif len(username) < 3 or len(username) > 48 or not username.replace("_", "").isalnum():
            flash("Username harus 3–48 karakter (huruf, angka, underscore).")
        elif len(password) < 10:
            flash("Password minimal 10 karakter.")
        elif User.query.filter_by(username=username).first():
            flash("Username sudah digunakan.")
        else:
            user = User(username=username, password_hash=generate_password_hash(password))
            db.session.add(user)
            db.session.flush()
            db.session.add(UserProfile(user_id=user.id, display_name=username))
            db.session.commit()
            flash("Akun dibuat. Silakan masuk.")
            return redirect(url_for("auth.login"))
    return render_template("register.html")


@bp.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        username = request.form.get("username", "").strip().lower()
        password = request.form.get("password", "")
        if not consume_limit("login:" + username + ":" + (request.remote_addr or "unknown"), 8, 300):
            return "Rate limit", 429
        user = User.query.filter_by(username=username).first()
        if user and check_password_hash(user.password_hash, password):
            raw = secrets.token_urlsafe(32)
            record = SessionRecord(id=str(uuid.uuid4()), token_hash=token_hash(raw), user_id=user.id,
                                   instructor=False, expires_at=utcnow() + current_app.config["SESSION_TTL"])
            db.session.add(record)
            db.session.commit()
            response = make_response(redirect(url_for("challenges.dashboard")))
            return _set_auth_cookie(response, current_app.config["AUTH_COOKIE"], raw)
        flash("Username atau password tidak cocok.")
    return render_template("login.html")


@bp.post("/logout")
def logout():
    raw = request.cookies.get(current_app.config["AUTH_COOKIE"])
    if raw:
        SessionRecord.query.filter_by(token_hash=token_hash(raw), instructor=False).delete()
        db.session.commit()
    response = make_response(redirect(url_for("auth.login")))
    response.delete_cookie(current_app.config["AUTH_COOKIE"], path="/")
    return response


@bp.route("/instructor/login", methods=["GET", "POST"])
def instructor_login():
    if request.method == "POST":
        password = request.form.get("password", "")
        stored = current_app.config["INSTRUCTOR_PASSWORD_HASH"]
        if not consume_limit("instructor-login:" + (request.remote_addr or "unknown"), 5, 300):
            return "Rate limit", 429
        if stored and check_password_hash(stored, password):
            raw = secrets.token_urlsafe(32)
            db.session.add(SessionRecord(id=str(uuid.uuid4()), token_hash=token_hash(raw), instructor=True,
                                         expires_at=utcnow() + current_app.config["SESSION_TTL"]))
            db.session.commit()
            response = make_response(redirect(url_for("instructor.index")))
            return _set_auth_cookie(response, current_app.config["INSTRUCTOR_COOKIE"], raw)
        flash("Password instruktur tidak cocok atau belum dikonfigurasi.")
    return render_template("instructor_login.html")


@bp.post("/instructor/logout")
def instructor_logout():
    raw = request.cookies.get(current_app.config["INSTRUCTOR_COOKIE"])
    if raw:
        SessionRecord.query.filter_by(token_hash=token_hash(raw), instructor=True).delete()
        db.session.commit()
    response = make_response(redirect(url_for("auth.instructor_login")))
    response.delete_cookie(current_app.config["INSTRUCTOR_COOKIE"], path="/")
    return response
