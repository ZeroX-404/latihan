#!/bin/sh
set -eu
: "${PORT:=80}"
: "${DATABASE_URL:?Set DATABASE_URL}"
: "${SECRET_KEY:?Set SECRET_KEY}"
: "${FLAG_MASTER_KEY:?Set FLAG_MASTER_KEY}"
: "${LAB_INVITE_CODE:?Set LAB_INVITE_CODE}"
: "${INSTRUCTOR_PASSWORD_HASH:?Set INSTRUCTOR_PASSWORD_HASH}"
: "${PHP_INTERNAL_SECRET:?Set PHP_INTERNAL_SECRET}"
export PORT DATABASE_URL
envsubst '${PORT}' < /etc/nginx/templates/lab.conf.template > /etc/nginx/conf.d/default.conf
rm -f /etc/nginx/sites-enabled/default
exec /usr/bin/supervisord -c /etc/supervisor/conf.d/lab.conf
