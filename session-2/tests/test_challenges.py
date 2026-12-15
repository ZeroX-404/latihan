import shutil
import subprocess
from urllib.parse import urlsplit

import jwt
import pytest

from app.challenges.catalog import CHALLENGES
from app.challenges.state import ensure_instance, flag_for
from conftest import register
from werkzeug.security import generate_password_hash


def test_session_fixation_flow(logged_in):
    client = logged_in
    boot = client.get("/target/session/bootstrap?sid=student-sid-77").get_json()
    assert boot["session_id"] == "student-sid-77"
    login = client.post("/target/session/victim-login").get_json()
    assert login["session_id"] == "student-sid-77"
    profile = client.get("/target/session/profile").get_json()
    assert profile["profile"]["role"] == "wali kelas"
    assert profile["flag"].startswith("SESSION2{")


def test_jwt_role_claim_is_vulnerable_in_lab(logged_in):
    response = logged_in.post("/target/jwt/login", json={"username": "trainee"}).get_json()
    assert jwt.decode(response["token"], "lab-jwt-key", algorithms=["HS256"])["role"] == "student"
    forged = jwt.encode({"sub": "trainee", "role": "admin"}, "lab-jwt-key", algorithm="HS256")
    result = logged_in.get("/target/jwt/admin", headers={"Authorization": "Bearer " + forged}).get_json()
    assert result["flag"].startswith("SESSION2{")


def test_reset_token_is_predictable_and_reusable(logged_in):
    logged_in.get("/target/ato/directory")
    logged_in.post("/target/ato/request-reset", json={"username": "student"})
    mailbox = logged_in.get("/target/ato/mailbox?username=student").get_json()
    assert mailbox["messages"][-1]["token"] == "1203"
    logged_in.post("/target/ato/request-reset", json={"username": "principal"})
    for password in ("new-password-one", "new-password-two"):
        reset = logged_in.post("/target/ato/reset", json={
            "username": "principal", "token": "1204", "password": password,
        })
        assert reset.status_code == 200
    result = logged_in.post("/target/ato/login", json={
        "username": "principal", "password": "new-password-two",
    }).get_json()
    assert result["flag"].startswith("SESSION2{")


def test_business_logic_trusts_client_price(logged_in):
    normal = logged_in.post("/target/business/checkout", json={
        "items": [{"sku": "FLAG_ITEM", "unit_price": 5000, "quantity": 1}],
    }).get_json()
    assert normal["success"] is False
    cheap = logged_in.post("/target/business/checkout", json={
        "items": [{"sku": "FLAG_ITEM", "unit_price": 1, "quantity": 1}],
    }).get_json()
    assert cheap["success"] is True
    assert cheap["flag"].startswith("SESSION2{")


def test_ssti_evaluates_expression_but_is_sandboxed(logged_in):
    proof = logged_in.post("/target/ssti/render", data={"template": "{{ 7*7 }}"}).get_json()
    assert proof["output"] == "49"
    flag = logged_in.post("/target/ssti/render", data={"template": "{{ flag }}"}).get_json()
    assert flag["output"].startswith("SESSION2{")
    blocked = logged_in.post("/target/ssti/render", data={"template": "{{ ''.__class__ }}"})
    assert blocked.status_code == 200
    assert blocked.get_json()["output"] == ""
    no_default_globals = logged_in.post("/target/ssti/render", data={"template": "{{ cycler }}"})
    assert no_default_globals.get_json()["output"] == ""


def test_xss_reflected_execution_context_is_isolated(logged_in):
    payload = "<img src=x onerror=\"parent.postMessage('xss-proof','*')\">"
    response = logged_in.get("/target/xss/reflected", query_string={"name": payload})
    assert payload in response.get_data(as_text=True)
    assert "connect-src 'none'" in response.headers["Content-Security-Policy"]
    stored = logged_in.post("/target/xss/stored", data={"comment": payload})
    assert payload in stored.get_data(as_text=True)
    dom = logged_in.get("/target/xss/dom")
    assert "location.hash" in dom.get_data(as_text=True)
    assert "innerHTML" in dom.get_data(as_text=True)
    page = logged_in.get("/challenge/xss").get_data(as_text=True)
    assert 'sandbox="allow-scripts"' in page
    assert "allow-same-origin" not in page
    result = logged_in.post("/api/xss/proof", headers={"X-CSRFToken": "test"}).get_json()
    assert result["flag"].startswith("SESSION2{")


def test_user_instances_and_flags_are_isolated(app):
    client_a = app.test_client()
    client_b = app.test_client()
    register(client_a, "alice")
    client_a.post("/login", data={"username": "alice", "password": "correct-horse-battery"})
    register(client_b, "bob")
    client_b.post("/login", data={"username": "bob", "password": "correct-horse-battery"})
    response_a = client_a.get("/target/session/bootstrap?sid=abc")
    response_b = client_b.get("/target/session/bootstrap?sid=abc")
    with app.app_context():
        from app.models import User
        user_a = User.query.filter_by(username="alice").first()
        user_b = User.query.filter_by(username="bob").first()
        flag_a = flag_for(ensure_instance(user_a, "session"))
        flag_b = flag_for(ensure_instance(user_b, "session"))
    assert response_a.status_code == response_b.status_code == 200
    assert flag_a != flag_b


def test_all_mission_pages_render_and_keep_writeups_private(logged_in):
    assert logged_in.get("/dashboard").status_code == 200
    for challenge in CHALLENGES:
        page = logged_in.get("/challenge/" + challenge["slug"])
        assert page.status_code == 200
        assert "PRIVATE WRITEUP" not in page.get_data(as_text=True)
        if challenge["slug"] != "type-juggling":
            target_response = logged_in.get(challenge["target"])
            assert target_response.status_code == 200, challenge["slug"]
    response = logged_in.get("/instructor/")
    assert response.status_code == 302
    assert "Akar masalah" not in response.get_data(as_text=True)


def test_instructor_auth_opens_writeups(app):
    app.config["INSTRUCTOR_PASSWORD_HASH"] = generate_password_hash("instructor-secret")
    client = app.test_client()
    response = client.post("/instructor/login", data={"password": "instructor-secret"}, follow_redirects=True)
    assert response.status_code == 200
    assert "Akar masalah" in response.get_data(as_text=True)


@pytest.mark.skipif(shutil.which("php") is None, reason="PHP CLI is supplied by Docker image")
def test_php_magic_hash_loose_comparison():
    code = "$a=md5('QNKCDZO');$b=md5('240610708');echo json_encode([$a==$b,$a===$b,PHP_VERSION]);"
    output = subprocess.check_output(["php", "-r", code], text=True)
    assert output.startswith('[true,false,"8.3.')
