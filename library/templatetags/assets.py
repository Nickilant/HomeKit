from functools import cache
from hashlib import sha256

from django import template
from django.conf import settings
from django.templatetags.static import static

register = template.Library()


@register.simple_tag
@cache
def asset(name):
    """Use a new URL when the stylesheet or script in the app image changes."""
    content = (settings.BASE_DIR / "static" / name).read_bytes()
    version = sha256(content).hexdigest()[:16]
    return f"{static(name)}?v={version}"
