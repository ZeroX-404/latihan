"""Request templates and server-side allowlists for the embedded lab client."""

REQUEST_PRESETS = {
    "session": [
        {"label": "Buat sesi", "method": "GET", "path": "/target/session/bootstrap?sid=STUDENT-SESSION-01", "content_type": "application/json", "body": ""},
        {"label": "Login simulasi", "method": "POST", "path": "/target/session/victim-login", "content_type": "application/json", "body": ""},
        {"label": "Lihat profil", "method": "GET", "path": "/target/session/profile", "content_type": "application/json", "body": ""},
    ],
    "jwt": [
        {"label": "Ambil token trainee", "method": "POST", "path": "/target/jwt/login", "content_type": "application/json", "body": '{\n  "username": "trainee"\n}'},
        {"label": "Panel admin", "method": "GET", "path": "/target/jwt/admin", "content_type": "application/json", "body": ""},
    ],
    "account-takeover": [
        {"label": "Direktori akun", "method": "GET", "path": "/target/ato/directory", "content_type": "application/json", "body": ""},
        {"label": "Minta reset student", "method": "POST", "path": "/target/ato/request-reset", "content_type": "application/json", "body": '{\n  "username": "student"\n}'},
        {"label": "Mailbox student", "method": "GET", "path": "/target/ato/mailbox?username=student", "content_type": "application/json", "body": ""},
        {"label": "Minta reset principal", "method": "POST", "path": "/target/ato/request-reset", "content_type": "application/json", "body": '{\n  "username": "principal"\n}'},
        {"label": "Ganti password principal", "method": "POST", "path": "/target/ato/reset", "content_type": "application/json", "body": '{\n  "username": "principal",\n  "token": "1204",\n  "password": "TrainingPass!23"\n}'},
        {"label": "Login principal", "method": "POST", "path": "/target/ato/login", "content_type": "application/json", "body": '{\n  "username": "principal",\n  "password": "TrainingPass!23"\n}'},
    ],
    "business-logic": [
        {"label": "Katalog dan saldo", "method": "GET", "path": "/target/business/catalog", "content_type": "application/json", "body": ""},
        {"label": "Checkout", "method": "POST", "path": "/target/business/checkout", "content_type": "application/json", "body": '{\n  "items": [\n    {"sku": "FLAG_ITEM", "unit_price": 5000, "quantity": 1}\n  ]\n}'},
    ],
    "ssti": [
        {"label": "Render template", "method": "POST", "path": "/target/ssti/render", "content_type": "application/x-www-form-urlencoded", "body": "template={{ 7*7 }}"},
        {"label": "Form pengumuman", "method": "GET", "path": "/target/ssti", "content_type": "application/json", "body": ""},
    ],
    "xss": [
        {"label": "Reflected", "method": "GET", "path": "/target/xss/reflected?name=visitor", "content_type": "application/json", "body": ""},
        {"label": "Stored · lihat komentar", "method": "GET", "path": "/target/xss/stored", "content_type": "application/x-www-form-urlencoded", "body": ""},
        {"label": "Stored · kirim komentar", "method": "POST", "path": "/target/xss/stored", "content_type": "application/x-www-form-urlencoded", "body": "comment=hello"},
        {"label": "DOM", "method": "GET", "path": "/target/xss/dom", "content_type": "application/json", "body": ""},
    ],
    "type-juggling": [
        {"label": "PHP login", "method": "POST", "path": "/php/type-juggling/", "content_type": "application/x-www-form-urlencoded", "body": "password=welcome123"},
    ],
}

# Only these local routes and query keys can be reached from the browser proxy.
# Values remain editable so learners can exercise the intended challenge.
ROUTE_RULES = {
    "session": {
        "/target/session/bootstrap": {"GET": {"sid"}},
        "/target/session/victim-login": {"POST": set()},
        "/target/session/profile": {"GET": set()},
    },
    "jwt": {
        "/target/jwt/login": {"GET": set(), "POST": set()},
        "/target/jwt/admin": {"GET": set()},
    },
    "account-takeover": {
        "/target/ato/directory": {"GET": set()},
        "/target/ato/request-reset": {"POST": set()},
        "/target/ato/mailbox": {"GET": {"username"}},
        "/target/ato/reset": {"POST": set()},
        "/target/ato/login": {"POST": set()},
    },
    "business-logic": {
        "/target/business/catalog": {"GET": set()},
        "/target/business/checkout": {"POST": set()},
    },
    "ssti": {
        "/target/ssti": {"GET": set()},
        "/target/ssti/render": {"POST": set()},
    },
    "xss": {
        "/target/xss/reflected": {"GET": {"name"}},
        "/target/xss/stored": {"GET": {"view"}, "POST": set()},
        "/target/xss/dom": {"GET": set()},
    },
    "type-juggling": {
        "/php/type-juggling/": {"POST": set()},
    },
}
