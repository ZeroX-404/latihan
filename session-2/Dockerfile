FROM php:8.3-fpm-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip nginx supervisor gettext-base libpq5 \
    && python3 -m venv /opt/venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
COPY . .

RUN mkdir -p /var/log/supervisor /run/nginx /var/lib/nginx /app/instance \
    && chown -R www-data:www-data /app/instance /var/log/supervisor /run/nginx /var/lib/nginx

COPY docker/nginx.conf.template /etc/nginx/templates/lab.conf.template
COPY docker/php-fpm-pool.conf /usr/local/etc/php-fpm.d/zz-lab.conf
COPY docker/supervisord.conf /etc/supervisor/conf.d/lab.conf
COPY docker/start.sh /usr/local/bin/lab-start
RUN chmod +x /usr/local/bin/lab-start

EXPOSE 80
ENTRYPOINT ["/usr/local/bin/lab-start"]
