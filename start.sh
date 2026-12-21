set -eu
python manage.py migrate --noinput
python manage.py owner
exec gunicorn homekit.wsgi:application --bind 0.0.0.0:8000 --workers 2 --threads 4 --timeout 180 --access-logfile -
