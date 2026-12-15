import hashlib
import hmac
import json
import os
import re
import secrets
import urllib.error
import urllib.request
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit

import jwt
from flask import Blueprint, current_app, g, jsonify, redirect, render_template, request, make_response, abort, url_for
from jinja2.sandbox import SandboxedEnvironment

from ..extensions import db
from ..models import ChallengeInstance, ChallengeProgress, HintUnlock, Submission
from ..security import consume_limit, login_required, token_hash
from ..challenges.catalog import BY_SLUG, CHALLENGES
from ..challenges.sandbox import REQUEST_PRESETS, ROUTE_RULES
from ..challenges.state import ensure_instance, flag_for, issue_access_token, mark_solved, reset_instance, save_state, state_of, progress_for

bp = Blueprint("challenges", __name__)
target_bp = Blueprint("targets", __name__)


def _instance(slug):
    if slug not in BY_SLUG:
        abort(404)
    return ensure_instance(g.current_user, slug)


@bp.get("/dashboard")
@login_required
def dashboard():
    progress = progress_for(g.current_user.id)
    solved_points = sum(row.points for row in progress.values() if row.solved)
    return render_template("dashboard.html", challenges=CHALLENGES, progress=progress, points=solved_points)


@bp.get("/challenge/<slug>")
@login_required
def challenge(slug):
    if slug not in BY_SLUG:
        abort(404)
    inst = _instance(slug)
    unlocked = {row.level for row in HintUnlock.query.filter_by(user_id=g.current_user.id, slug=slug).all()}
    sandbox = REQUEST_PRESETS.get(slug, [])
    target_url = next((preset["path"] for preset in sandbox if preset["method"] == "GET"), None)
    response = make_response(render_template("challenge.html", challenge=BY_SLUG[slug], instance=inst,
                                             unlocked=unlocked, solved=progress_for(g.current_user.id).get(slug),
                                             sandbox_presets=sandbox, target_url=target_url))
    if slug == "type-juggling":
        token = issue_access_token(inst)
        response.set_cookie("lab_instance", token, path="/php/", httponly=True,
                            secure=current_app.config["APP_ENV"] == "production", samesite="Strict")
    return response


@bp.post("/api/flags")
@login_required
def submit_flag():
    slug = request.form.get("slug", "")
    submitted = request.form.get("flag", "").strip()
    if slug not in BY_SLUG:
        abort(404)
    inst = _instance(slug)
    accepted = hmac.compare_digest(submitted, flag_for(inst) or "")
    db.session.add(Submission(user_id=g.current_user.id, slug=slug, accepted=accepted))
    if accepted:
        mark_solved(g.current_user.id, slug)
    db.session.commit()
    if request.accept_mimetypes.best == "application/json":
        if accepted:
            return jsonify(accepted=True, message="Flag benar. Progres challenge tersimpan.",
                           points=BY_SLUG[slug]["points"])
        return jsonify(accepted=False, message="Flag belum cocok. Periksa format dan instance challenge."), 400
    return redirect(url_for("challenges.challenge", slug=slug) + ("?result=correct" if accepted else "?result=incorrect"))


def _sandbox_error(message, status=400):
    return jsonify(error="invalid_request", message=message), status


def _validate_sandbox_path(slug, method, target):
    if not isinstance(target, str) or len(target) > 2048 or not target.startswith("/"):
        return None
    if target.startswith("//") or any(ord(char) < 32 or char == "\\" for char in target):
        return None
    parsed = urlsplit(target)
    if parsed.scheme or parsed.netloc or parsed.fragment or not parsed.path.startswith("/"):
        return None
    decoded_path = unquote(parsed.path)
    if decoded_path != parsed.path or "%" in parsed.path:
        return None
    methods = ROUTE_RULES.get(slug, {}).get(parsed.path)
    if not methods or method not in methods:
        return None
    query_fields = parse_qsl(parsed.query, keep_blank_values=True, max_num_fields=16)
    allowed_query_keys = methods[method]
    if any(key not in allowed_query_keys or len(value) > 1024 for key, value in query_fields):
        return None
    return parsed


def _sandbox_headers(slug, header_rows):
    if not isinstance(header_rows, list) or len(header_rows) > 12:
        return None
    headers = {}
    blocked = {"host", "cookie", "set-cookie", "content-length", "transfer-encoding", "connection",
               "proxy-authorization", "proxy-connection", "te", "trailer", "upgrade", "origin",
               "referer", "x-lab-internal", "x-csrftoken", "x-csrf-token", "forwarded",
               "x-forwarded-host", "x-forwarded-proto"}
    for row in header_rows:
        if not isinstance(row, dict):
            return None
        name = str(row.get("name", "")).strip()
        value = str(row.get("value", ""))
        normalized = name.casefold()
        if not re.fullmatch(r"[!#$%&'*+.^_`|~0-9A-Za-z-]+", name) or normalized in blocked:
            return None
        if normalized == "authorization" and slug != "jwt":
            return None
        if not name or len(value) > 2048 or "\r" in value or "\n" in value:
            return None
        if normalized in headers:
            return None
        headers[normalized] = (name, value)
    content_type = headers.get("content-type", ("", ""))[1].split(";", 1)[0].strip().casefold()
    if content_type not in {"", "application/json", "application/x-www-form-urlencoded", "text/plain"}:
        return None
    return {name: value for name, value in headers.values()}


def _response_headers(response_headers):
    allowed = {"content-type", "cache-control", "content-security-policy", "x-content-type-options", "set-cookie"}
    return [{"name": name, "value": value[:2048]}
            for name, value in response_headers
            if name.casefold() in allowed]


@bp.post("/api/challenges/<slug>/request")
@login_required
def sandbox_request(slug):
    if slug not in BY_SLUG or slug not in ROUTE_RULES:
        abort(404)
    if not consume_limit(f"sandbox:{g.current_user.id}:{slug}", 90, 60):
        return jsonify(error="rate_limit", message="Batas request lab tercapai. Tunggu sebentar."), 429
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _sandbox_error("Request sandbox harus berupa JSON.")
    method = str(payload.get("method", "")).upper()
    if method not in {"GET", "POST"}:
        return _sandbox_error("Method yang didukung lab hanya GET dan POST.")
    parsed = _validate_sandbox_path(slug, method, payload.get("path"))
    if not parsed:
        return _sandbox_error("Path atau method tidak termasuk endpoint challenge ini.", 403)
    target = parsed.path + (("?" + parsed.query) if parsed.query else "")
    headers = _sandbox_headers(slug, payload.get("headers", []))
    if headers is None:
        return _sandbox_error("Header ini tidak diizinkan. Gunakan Content-Type, Accept, atau Authorization khusus JWT.")
    body = payload.get("body", "")
    if not isinstance(body, str) or len(body.encode("utf-8")) > 12 * 1024:
        return _sandbox_error("Body maksimal 12 KB.", 413)
    if method == "GET" and body.strip():
        return _sandbox_error("Request GET tidak menerima body. Pindahkan nilai ke query string.")
    content_type = headers.get("Content-Type", "").split(";", 1)[0].strip().casefold()
    if content_type == "application/json" and body.strip():
        try:
            json.loads(body)
        except (ValueError, TypeError):
            return _sandbox_error("Body JSON tidak valid.")

    auth_cookie = request.cookies.get(current_app.config["AUTH_COOKIE"], "")
    cookie_parts = [f"{current_app.config['AUTH_COOKIE']}={auth_cookie}"] if auth_cookie else []
    lab_sid = request.cookies.get("lab_sid", "")
    if slug == "session" and lab_sid:
        cookie_parts.append("lab_sid=" + quote(lab_sid, safe="-_.~"))

    if slug == "type-juggling":
        if not auth_cookie:
            return jsonify(error="login_required"), 401
        instance = _instance(slug)
        candidate_token = request.cookies.get("lab_instance", "")
        if (candidate_token and instance.access_token_hash
                and hmac.compare_digest(instance.access_token_hash, token_hash(candidate_token))):
            access_token = candidate_token
        else:
            access_token = issue_access_token(instance)
        port = int(os.environ.get("PORT", "80"))
        outbound_headers = dict(headers)
        outbound_headers["Cookie"] = "lab_instance=" + quote(access_token, safe="-_.~")
        outbound = urllib.request.Request(
            f"http://127.0.0.1:{port}/php/type-juggling/",
            data=body.encode("utf-8"), method="POST", headers=outbound_headers,
        )
        try:
            with urllib.request.urlopen(outbound, timeout=5) as target_response:
                response_body = target_response.read(64 * 1024 + 1)
                status_code = target_response.status
                target_headers = target_response.headers.items()
        except urllib.error.HTTPError as exc:
            response_body = exc.read(64 * 1024 + 1)
            status_code = exc.code
            target_headers = exc.headers.items()
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            current_app.logger.exception("PHP target proxy failed")
            return jsonify(error="target_unavailable", message="Target PHP belum dapat dijangkau dari server lab."), 502
        alias_cookie = make_response(jsonify(
            status=status_code,
            headers=_response_headers(target_headers),
            body=response_body[:64 * 1024].decode("utf-8", "replace"),
        ))
        alias_cookie.set_cookie("lab_instance", access_token, path="/php/", httponly=True,
                                secure=current_app.config["APP_ENV"] == "production", samesite="Strict")
        alias_cookie.set_cookie("lab_instance", access_token,
                                path=f"/api/challenges/{slug}/request", httponly=True,
                                secure=current_app.config["APP_ENV"] == "production", samesite="Strict")
        return alias_cookie

    inner_headers = dict(headers)
    if cookie_parts:
        inner_headers["Cookie"] = "; ".join(cookie_parts)
    try:
        with current_app.test_client(use_cookies=False) as client:
            target_response = client.open(target, method=method, headers=inner_headers,
                                          data=body.encode("utf-8") if body else None)
            response_body = target_response.get_data()
            status_code = target_response.status_code
            target_headers = list(target_response.headers.items())
            target_json = target_response.get_json(silent=True)
    except Exception:
        current_app.logger.exception("In-process sandbox target dispatch failed")
        return jsonify(error="target_unavailable", message="Target lab gagal memproses request."), 502

    result = jsonify(status=status_code,
                     headers=_response_headers(target_headers),
                     body=response_body[:64 * 1024].decode("utf-8", "replace"))
    # Keep the target's HttpOnly lab cookie scoped to the sandbox proxy as well.
    if slug == "session" and isinstance(target_json, dict) and target_json.get("session_id"):
        sid = str(target_json["session_id"])
        result.set_cookie("lab_sid", sid, max_age=12 * 3600,
                          path=f"/api/challenges/{slug}/request", httponly=True,
                          secure=current_app.config["APP_ENV"] == "production", samesite="Lax")
    return result


@bp.post("/api/hints/<slug>/<int:level>")
@login_required
def unlock_hint(slug, level):
    challenge = BY_SLUG.get(slug)
    if not challenge or level < 1 or level > len(challenge["hints"]):
        abort(404)
    _instance(slug)
    row = HintUnlock.query.filter_by(user_id=g.current_user.id, slug=slug, level=level).first()
    if not row:
        db.session.add(HintUnlock(user_id=g.current_user.id, slug=slug, level=level))
        db.session.commit()
    return redirect(url_for("challenges.challenge", slug=slug) + "#hints")


@bp.post("/api/challenges/<slug>/reset")
@login_required
def reset(slug):
    if slug not in BY_SLUG:
        abort(404)
    reset_instance(g.current_user, slug)
    return redirect(url_for("challenges.challenge", slug=slug) + "?result=reset")


@bp.post("/api/xss/proof")
@login_required
def xss_proof():
    _instance("xss")
    mark_solved(g.current_user.id, "xss")
    return jsonify(flag=flag_for(_instance("xss")), message="Proof JavaScript diterima oleh harness lokal.")


@target_bp.get("/target/session/bootstrap")
@login_required
def session_bootstrap():
    sid = request.args.get("sid", "")
    if not sid or len(sid) > 64 or not sid.replace("-", "").isalnum():
        return jsonify(error="invalid_session_id"), 400
    inst = _instance("session")
    state = state_of(inst)
    state["sessions"].setdefault(sid, {"role": "anonymous"})
    save_state(inst, state)
    response = jsonify(message="Sesi lab dibuat.", session_id=sid)
    response.set_cookie("lab_sid", sid, path="/target/session/", httponly=True,
                        secure=current_app.config["APP_ENV"] == "production", samesite="Lax")
    return response


@target_bp.post("/target/session/victim-login")
@login_required
def session_victim_login():
    sid = request.cookies.get("lab_sid", "")
    inst = _instance("session")
    state = state_of(inst)
    if not sid or sid not in state["sessions"]:
        return jsonify(error="session_not_found"), 401
    state["sessions"][sid]["role"] = "teacher"
    save_state(inst, state)
    return jsonify(message="Login simulasi wali kelas berhasil.", session_id=sid,
                   note="Periksa apakah ID sesi berubah setelah autentikasi.")


@target_bp.get("/target/session/profile")
@login_required
def session_profile():
    sid = request.cookies.get("lab_sid", "")
    inst = _instance("session")
    state = state_of(inst)
    session = state["sessions"].get(sid, {})
    if session.get("role") != "teacher":
        return jsonify(error="forbidden", message="Sesi belum memiliki akses wali kelas."), 403
    return jsonify(profile={"role": "wali kelas", "display": "Bu Rani"}, flag=flag_for(inst))


@target_bp.route("/target/jwt/login", methods=["GET", "POST"])
@login_required
def jwt_login():
    if request.method == "GET":
        return jsonify(method="POST", content_type="application/json", example={"username": "trainee"})
    body = request.get_json(silent=True) or request.form
    username = str(body.get("username", "trainee"))
    token = jwt.encode({"sub": username, "role": "student"}, "lab-jwt-key", algorithm="HS256")
    return jsonify(token=token, algorithm="HS256", note="Token lab untuk akun biasa.")


@target_bp.get("/target/business/catalog")
@login_required
def business_catalog():
    state = state_of(_instance("business-logic"))
    return jsonify(balance=state["balance"], currency="kredit", products=[
        {"sku": "FLAG_ITEM", "name": "Arsip Misteri", "unit_price": 5000},
        {"sku": "NOTEBOOK", "name": "Buku Catatan", "unit_price": 30},
    ])


@target_bp.get("/target/jwt/admin")
@login_required
def jwt_admin():
    token = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    try:
        claims = jwt.decode(token, "lab-jwt-key", algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return jsonify(error="invalid_token"), 401
    if claims.get("role") != "admin":
        return jsonify(error="forbidden", role=claims.get("role", "unknown")), 403
    return jsonify(message="Panel arsip admin terbuka.", flag=flag_for(_instance("jwt")))


@target_bp.get("/target/ato/directory")
@login_required
def ato_directory():
    return jsonify(accounts=[{"username": "student", "id": 1203}, {"username": "principal", "id": 1204}])


@target_bp.post("/target/ato/request-reset")
@login_required
def ato_request_reset():
    body = request.get_json(silent=True) or request.form
    username = str(body.get("username", ""))
    inst = _instance("account-takeover")
    state = state_of(inst)
    account = state["accounts"].get(username)
    if not account:
        return jsonify(error="account_not_found"), 404
    account["reset_token"] = str(account["id"])
    account["mailbox"].append({"subject": "Password reset", "token": account["reset_token"]})
    save_state(inst, state)
    return jsonify(message="Email reset masuk ke mailbox simulasi akun.", mailbox="/target/ato/mailbox?username=" + quote(username))


@target_bp.get("/target/ato/mailbox")
@login_required
def ato_mailbox():
    username = request.args.get("username", "student")
    if username != "student":
        return jsonify(error="mailbox_private"), 403
    state = state_of(_instance("account-takeover"))
    return jsonify(messages=state["accounts"]["student"]["mailbox"])


@target_bp.post("/target/ato/reset")
@login_required
def ato_reset():
    body = request.get_json(silent=True) or request.form
    username, token, password = map(str, (body.get("username", ""), body.get("token", ""), body.get("password", "")))
    inst = _instance("account-takeover")
    state = state_of(inst)
    account = state["accounts"].get(username)
    if not account or not account["reset_token"] or not hmac.compare_digest(token, account["reset_token"]):
        return jsonify(error="invalid_reset_token"), 403
    account["password_hash"] = hashlib.sha256(password.encode()).hexdigest()
    save_state(inst, state)
    return jsonify(message="Password akun simulasi diperbarui.", token_reusable=True)


@target_bp.post("/target/ato/login")
@login_required
def ato_login():
    body = request.get_json(silent=True) or request.form
    username, password = str(body.get("username", "")), str(body.get("password", ""))
    inst = _instance("account-takeover")
    account = state_of(inst)["accounts"].get(username)
    digest = hashlib.sha256(password.encode()).hexdigest()
    if not account or not account["password_hash"] or not hmac.compare_digest(digest, account["password_hash"]):
        return jsonify(error="invalid_credentials"), 401
    if username == "principal":
        return jsonify(message="Login principal berhasil.", flag=flag_for(inst))
    return jsonify(message="Login student berhasil.", role="student")


@target_bp.post("/target/business/checkout")
@login_required
def business_checkout():
    body = request.get_json(silent=True) or {}
    items = body.get("items", [])
    inst = _instance("business-logic")
    state = state_of(inst)
    if not isinstance(items, list) or not items or len(items) > 5:
        return jsonify(error="invalid_items"), 400
    item = items[0]
    try:
        sku = str(item.get("sku", ""))
        price = int(item.get("unit_price"))
        quantity = int(item.get("quantity"))
    except (AttributeError, TypeError, ValueError):
        return jsonify(error="invalid_item"), 400
    if sku != "FLAG_ITEM" or abs(price) > 100000 or abs(quantity) > 20:
        return jsonify(error="item_not_available"), 400
    total = price * quantity
    state["balance"] -= total
    state["purchases"].append({"sku": sku, "price": price, "quantity": quantity})
    save_state(inst, state)
    won = sku == "FLAG_ITEM" and quantity > 0 and total <= 250
    return jsonify(balance=state["balance"], total=total, purchased=sku, success=won,
                   flag=flag_for(inst) if won else None,
                   message="Pesanan selesai." if won else "Pesanan diproses; periksa saldo dan validasi harga.")


@target_bp.post("/target/ssti/render")
@login_required
def ssti_render():
    source = request.form.get("template", "")
    if len(source) > 256:
        return jsonify(error="input_too_long"), 413
    inst = _instance("ssti")
    env = SandboxedEnvironment(autoescape=True)
    env.globals.clear()
    try:
        rendered = env.from_string(source).render(flag=flag_for(inst), notice="Pengumuman sekolah")
    except Exception as exc:
        return jsonify(error="template_error", detail=type(exc).__name__), 400
    return jsonify(output=rendered)


@target_bp.get("/target/ssti")
@login_required
def ssti_landing():
    return """<!doctype html><meta charset=utf-8><title>Pengumuman Sekolah</title>
<h1>Announcement Builder</h1><form method=post action=/target/ssti/render>
<label>Template <input name=template value='Halo {{ notice }}'></label><button>Render</button></form>"""


def _frame_response(body):
    response = make_response(body)
    response.headers["Content-Security-Policy"] = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


@target_bp.get("/target/xss/reflected")
@login_required
def xss_reflected():
    name = request.args.get("name", "visitor")
    return _frame_response("<!doctype html><meta charset=utf-8><p>Notice: " + name + "</p>")


@target_bp.route("/target/xss/stored", methods=["GET", "POST"])
@login_required
def xss_stored():
    inst = _instance("xss")
    state = state_of(inst)
    if request.method == "POST":
        text = request.form.get("comment", "")
        if len(text) > 500:
            return "comment too long", 413
        state["comments"].append(text)
        state["comments"] = state["comments"][-20:]
        save_state(inst, state)
    comments = "".join("<li>" + comment + "</li>" for comment in state["comments"])
    return _frame_response("<!doctype html><meta charset=utf-8><h3>Notices</h3><ul>" + comments + "</ul>")


@target_bp.get("/target/xss/dom")
@login_required
def xss_dom():
    page = """<!doctype html><meta charset=utf-8><div id='greeting'></div><script>
const input = decodeURIComponent(location.hash.slice(1));
document.getElementById('greeting').innerHTML = input;
</script>"""
    return _frame_response(page)


@bp.post("/internal/php-win")
def internal_php_win():
    secret = request.headers.get("X-Lab-Internal", "")
    if not hmac.compare_digest(secret, current_app.config["PHP_INTERNAL_SECRET"]):
        return jsonify(error="unauthorized"), 401
    body = request.get_json(silent=True) or {}
    token = str(body.get("instance_token", ""))
    inst = ChallengeInstance.query.filter_by(access_token_hash=token_hash(token), slug="type-juggling").first()
    if not token or not inst:
        return jsonify(error="invalid_lab_instance"), 403
    return jsonify(flag=flag_for(inst))
