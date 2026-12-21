import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Создаёт владельца при первом запуске"

    def handle(self, **options):
        users = get_user_model().objects
        if users.filter(username="owner").exists():
            return
        password = secrets.token_urlsafe(18)
        path = settings.STATE / "initial-password"
        path.write_text(password + "\n")
        path.chmod(0o600)
        users.create_user("owner", password=password)
        self.stdout.write("Первый вход: docker compose exec app cat /storage/state/initial-password")
