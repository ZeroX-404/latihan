import pytest

from app import create_app
from app.extensions import db


@pytest.fixture()
def app():
    app = create_app({
        "TESTING": True,
        "WTF_CSRF_ENABLED": False,
        "SQLALCHEMY_DATABASE_URI": "sqlite://",
        "SECRET_KEY": "test-secret",
        "FLAG_MASTER_KEY": "test-flag-master",
        "LAB_INVITE_CODE": "TEST-INVITE",
        "INSTRUCTOR_PASSWORD_HASH": "",
        "PHP_INTERNAL_SECRET": "test-php-secret",
        "APP_ENV": "test",
    })
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def register(client, username="alice"):
    return client.post("/register", data={
        "invite": "TEST-INVITE",
        "username": username,
        "password": "correct-horse-battery",
    }, follow_redirects=True)


@pytest.fixture()
def logged_in(client):
    register(client)
    response = client.post("/login", data={
        "username": "alice",
        "password": "correct-horse-battery",
    }, follow_redirects=True)
    assert response.status_code == 200
    return client
