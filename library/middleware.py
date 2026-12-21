from django.conf import settings
from django.contrib.auth.views import redirect_to_login
from django.http import HttpResponse
from django.shortcuts import redirect
from django.utils.cache import add_never_cache_headers


class PrivateLibrary:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.get_host()
        if request.path == "/health/":
            return HttpResponse("ok")
        request.login_required = settings.REQUIRE_LOGIN
        if not request.login_required:
            if request.path in ("/login/", "/logout/", "/password/"):
                return redirect("catalog", kind="movies")
        elif request.path != "/login/" and not request.user.is_authenticated:
            if request.method not in ("GET", "HEAD"):
                return HttpResponse("Сессия истекла. Войдите снова.", status=401)
            return redirect_to_login(request.get_full_path())
        if request.path == "/login/" and int(request.META.get("CONTENT_LENGTH") or 0) > 16384:
            return HttpResponse(status=413)
        response = self.get_response(request)
        add_never_cache_headers(response)
        return response
