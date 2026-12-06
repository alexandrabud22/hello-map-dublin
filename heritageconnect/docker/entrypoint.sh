#!/bin/sh

# Stop startup if migrations or static file collection fail.
set -e

# "docker compose run web <command>" runs only that command
# (for example a release step such as "python manage.py migrate").
if [ "$#" -gt 0 ]; then
    exec "$@"
fi

# Locally these steps run on every start for convenience.
# On the server (compose.deploy.yaml) RUN_RELEASE_TASKS=false, and they are
# run once as a separate release step, as in Lab 10.
if [ "${RUN_RELEASE_TASKS:-true}" = "true" ]; then
    echo "==> Applying database migrations"
    python manage.py migrate --noinput

    echo "==> Collecting static files"
    python manage.py collectstatic --noinput --clear --verbosity 0

    # Load the sample map data on a new database, and make sure the demo user exists.
    echo "==> Loading sample data (only if the database is empty)"
    python manage.py load_heritage_data --if-empty
    python manage.py create_demo_user

    # The OpenStreetMap heritage places are NOT downloaded here: Overpass can
    # take minutes when busy, and the web server must start quickly (health
    # check). Run "python manage.py load_heritage_sites --if-empty" by hand.
else
    echo "==> Skipping release tasks (run them as a separate release step)"
fi

# Only reload changed code when debug mode is enabled.
RELOAD_FLAG=""
case "$(echo "${DEBUG:-False}" | tr '[:upper:]' '[:lower:]')" in
    true|1|yes) RELOAD_FLAG="--reload"; echo "==> Development mode (auto-reload on)";;
    *) echo "==> Production mode";;
esac

echo "==> Starting Gunicorn"
exec gunicorn hello_map.wsgi:application \
    --bind 0.0.0.0:8000 \
    --workers "${GUNICORN_WORKERS:-3}" \
    --timeout 60 \
    --access-logfile - \
    --error-logfile - \
    $RELOAD_FLAG
