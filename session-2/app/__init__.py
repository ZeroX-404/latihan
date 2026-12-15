import os
from datetime import timedelta

from flask import Flask, jsonify, redirect, render_template, request, url_for
from sqlalchemy import text

from .extensions import csrf, db, migrate
from .security import load_identity


def create_app(test_config=None):
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_mapping(
        SECRET_KEY=os.environ.get("SECRET_KEY", "development-only-change-me"),
        SQLALCHEMY_DATABASE_URI=os.environ.get("DATABASE_URL", ""),
        SQLALCHEMY_TRACK_MODIFICATIONS=False,
        FLAG_MASTER_KEY=os.environ.get("FLAG_MASTER_KEY", ""),
        LAB_INVITE_CODE=os.environ.get("LAB_INVITE_CODE", ""),
        INSTRUCTOR_PASSWORD_HASH=os.environ.get("INSTRUCTOR_PASSWORD_HASH", ""),
        PHP_INTERNAL_SECRET=os.environ.get("PHP_INTERNAL_SECRET", ""),
        AUTH_COOKIE="session_id",
        INSTRUCTOR_COOKIE="instructor_session",
        SESSION_TTL=timedelta(hours=12),
        APP_ENV=os.environ.get("APP_ENV", "development"),
        MAX_CONTENT_LENGTH=1024 * 1024,
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
    )
    if test_config:
        app.config.update(test_config)
    if not app.config["SQLALCHEMY_DATABASE_URI"]:
        app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///" + os.path.join(app.instance_path, "dev.db")
    database_url = app.config["SQLALCHEMY_DATABASE_URI"]
    if database_url.startswith("postgres://"):
        app.config["SQLALCHEMY_DATABASE_URI"] = database_url.replace("postgres://", "postgresql+psycopg://", 1)
    elif database_url.startswith("postgresql://"):
        app.config["SQLALCHEMY_DATABASE_URI"] = database_url.replace("postgresql://", "postgresql+psycopg://", 1)
    if not app.config["FLAG_MASTER_KEY"]:
        app.config["FLAG_MASTER_KEY"] = app.config["SECRET_KEY"] + "-local-flags"
    if not app.config["LAB_INVITE_CODE"]:
        app.config["LAB_INVITE_CODE"] = "LOCAL-ONLY"
    if not app.config["PHP_INTERNAL_SECRET"]:
        app.config["PHP_INTERNAL_SECRET"] = app.config["SECRET_KEY"] + "-php-bridge"
    app.config["SESSION_COOKIE_SECURE"] = app.config["APP_ENV"] == "production"
    app.config["SESSION_COOKIE_HTTPONLY"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    os.makedirs(app.instance_path, exist_ok=True)

    db.init_app(app)
    migrate.init_app(app, db)
    csrf.init_app(app)
    from . import models  # noqa: F401

    @app.before_request
    def identity():
        load_identity()

    from .routes.auth import bp as auth_bp
    from .routes.challenges import bp as challenges_bp, target_bp
    from .routes.instructor import bp as instructor_bp
    app.register_blueprint(auth_bp)
    app.register_blueprint(challenges_bp)
    app.register_blueprint(target_bp)
    app.register_blueprint(instructor_bp)
    csrf.exempt(target_bp)
    csrf.exempt("challenges.internal_php_win")

    @app.get("/healthz")
    def healthz():
        try:
            db.session.execute(text("SELECT 1"))
            return jsonify(status="ok", database="ok")
        except Exception:
            app.logger.exception("Health check database query failed")
            db.session.rollback()
            return jsonify(status="degraded", database="unavailable"), 503

    @app.get("/")
    def home():
        from flask import g
        if g.current_user:
            return redirect(url_for("challenges.dashboard"))
        return render_template("home.html")

    @app.errorhandler(401)
    def unauthenticated(_error):
        if request.path.startswith("/target/") or request.path.startswith("/api/"):
            return jsonify(error="login_required"), 401
        return redirect(url_for("auth.login", next=request.path))

    @app.errorhandler(404)
    def not_found(_error):
        if request.path.startswith("/target/") or request.path.startswith("/api/"):
            return jsonify(error="not_found"), 404
        return render_template("error.html", code=404, message="Halaman tidak ditemukan."), 404

    @app.errorhandler(429)
    def rate_limited(_error):
        return jsonify(error="rate_limit", message="Terlalu banyak request. Coba lagi sebentar."), 429

    return app
