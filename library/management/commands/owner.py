import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Создаёт владельца при первом запуске"

    def handle(self, **options):
        users = get_user_model().objects
        owner = users.filter(username="owner").first()
        if not settings.REQUIRE_LOGIN:
            if owner is None:
                users.create_user("owner", password=None)
            return
        if owner is not None and owner.has_usable_password():
            return
        password = secrets.token_urlsafe(18)
        path = settings.STATE / "initial-password"
        path.write_text(password + "\n")
        path.chmod(0o600)
        if owner is None:
            users.create_user("owner", password=password)
        else:
            owner.set_password(password)
            owner.save(update_fields=["password"])
        self.stdout.write("Первый вход: docker compose exec app cat /storage/state/initial-password")
