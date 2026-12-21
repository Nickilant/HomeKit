import math

from django.conf import settings
from django.contrib import messages
from django.contrib.auth import get_user_model
from django.contrib.auth.views import LoginView, PasswordChangeView
from django.core.cache import cache
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import OuterRef, Subquery
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_http_methods, require_POST

from .books import pdf_page
from .forms import ItemForm
from .models import Bookmark, Genre, Item, Progress


class Login(LoginView):
    template_name = "login.html"
    redirect_authenticated_user = True

    def post(self, request, *args, **kwargs):
        ip = request.META.get("HTTP_X_FORWARDED_FOR", request.META["REMOTE_ADDR"]).split(",")[-1].strip()
        key = "login_" + ip
        tries = cache.get(key, 0)
        if tries >= 8:
            return render(request, self.template_name, {"locked": True}, status=429)
        response = super().post(request, *args, **kwargs)
        if request.user.is_authenticated:
            cache.delete(key)
        else:
            cache.set(key, tries + 1, 300)
        return response


class Password(PasswordChangeView):
    template_name = "password.html"
    success_url = "/movies/"

    def form_valid(self, form):
        result = super().form_valid(form)
        if self.request.user.username == "owner":
            (settings.STATE / "initial-password").unlink(missing_ok=True)
        messages.success(self.request, "Пароль изменён")
        return result


def progress_owner(request):
    # Keep the original owner's bookmarks across changes to the login setting.
    if settings.REQUIRE_LOGIN:
        return request.user
    return get_user_model().objects.only("pk").get(username="owner")


def kind_name(kind):
    if kind not in ("movies", "books"):
        raise Http404
    return "Фильмы" if kind == "movies" else "Книги"


def catalog(request, kind):
    title = kind_name(kind)
    q = request.GET.get("q", "").strip()[:180]
    genre = request.GET.get("genre", "")
    genres = Genre.objects.filter(items__kind=kind).distinct()
    items = Item.objects.filter(kind=kind).prefetch_related("genres")
    selected = next((g for g in genres if str(g.pk) == genre), None)
    if q:
        items = items.filter(search_title__contains=q.casefold())
    if selected:
        items = items.filter(genres=selected)
    progress = Progress.objects.filter(user=progress_owner(request), item=OuterRef("pk"))
    items = items.annotate(percent=Subquery(progress.values("percent")[:1]))
    page = Paginator(items, 36).get_page(request.GET.get("page"))
    return render(request, "catalog.html", {
        "kind": kind, "heading": title, "genres": genres, "selected": selected,
        "q": q, "page": page, "movie": kind == "movies",
    })


def editor(request, kind=None, pk=None):
    if pk:
        item = get_object_or_404(Item, pk=pk)
    else:
        kind_name(kind)
        item = Item(kind=kind)
    form = ItemForm(instance=item)
    if request.method == "POST":
        form = ItemForm(request.POST, request.FILES, instance=item)
        if form.is_valid():
            item = form.save()
            messages.success(request, "Изменения сохранены" if pk else "Добавлено в коллекцию")
            if request.headers.get("X-Requested-With") == "XMLHttpRequest":
                return JsonResponse({"url": item.get_absolute_url()})
            return redirect(item)
        if request.headers.get("X-Requested-With") == "XMLHttpRequest":
            return JsonResponse({"errors": form.errors}, status=422)
    return render(request, "editor.html", {
        "item": item, "form": form, "kind": item.kind,
        "genres": Genre.objects.filter(items__kind=item.kind).distinct(),
        "accept": ",".join("." + ext for ext in form.extensions),
    })


def detail(request, pk):
    item = get_object_or_404(Item, pk=pk)
    progress = item.progress.filter(user=progress_owner(request)).first()
    return render(request, "detail.html", {"item": item, "kind": item.kind, "progress": progress})


@require_POST
def delete(request, pk):
    item = get_object_or_404(Item, pk=pk)
    with transaction.atomic():
        item.refresh_from_db()
        files = [f for f in (item.source, item.cover, item.edition) if f]
        item.delete()
        for file in files:
            transaction.on_commit(lambda f=file: f.delete(save=False))
    messages.success(request, "Удалено из коллекции")
    return redirect("catalog", kind=item.kind)


@require_POST
def convert(request, pk):
    item = get_object_or_404(Item, pk=pk, kind="movies")
    if not item.edition and item.state in ("ready", "error"):
        Item.objects.filter(pk=pk).update(state="queued")
    return redirect(item)


def text_offset(item, value):
    offset = int(value)
    # The UTF-8 edition, including JSON markup, bounds all UTF-16 offsets.
    if item.movie or item.pages or not item.edition or not 0 <= offset < item.edition.size:
        raise ValueError
    return offset


@require_http_methods(["GET", "POST"])
def bookmarks(request, pk):
    book = get_object_or_404(Item, pk=pk, kind="books")
    user = progress_owner(request)
    saved = Bookmark.objects.filter(item=book, user=user)
    if request.method == "POST":
        try:
            value = request.POST["anchor"]
            if book.pages:
                anchor = int(value)
                if not 1 <= anchor <= book.pages:
                    raise ValueError
            else:
                anchor = text_offset(book, value)
        except (KeyError, ValueError):
            return HttpResponse(status=400)
        action = request.POST.get("action")
        if action == "add":
            Bookmark.objects.get_or_create(item=book, user=user, anchor=anchor)
        elif action == "remove":
            saved.filter(anchor=anchor).delete()
        else:
            return HttpResponse(status=400)
    return JsonResponse({"anchors": list(saved.values_list("anchor", flat=True))})


@require_POST
def save_progress(request, pk):
    item = get_object_or_404(Item, pk=pk)
    try:
        position = float(request.POST["position"])
        percent = int(request.POST["percent"])
        offset = text_offset(item, request.POST["offset"]) if "offset" in request.POST else None
        maximum = 10**7 if item.movie else item.pages or 1
        if not (math.isfinite(position) and 0 <= position <= maximum and 0 <= percent <= 100):
            raise ValueError
    except (KeyError, ValueError):
        return HttpResponse(status=400)
    Progress.objects.update_or_create(
        user=progress_owner(request), item=item,
        defaults={"position": position, "percent": percent, "text_offset": offset},
    )
    return HttpResponse(status=204)


def media(request, pk, part):
    item = get_object_or_404(Item, pk=pk)
    if part == "download":
        return FileResponse(item.source.open(), as_attachment=True,
                            filename=f"{item.title}.{item.extension}", content_type="application/octet-stream")
    if part == "cover":
        file = item.cover
    elif part == "video" and item.movie:
        file = item.edition or item.source
    elif part == "text" and not item.movie and not item.pages:
        file = item.edition
    else:
        raise Http404
    if not file:
        raise Http404
    # Only Caddy can serve the internal volume. It handles byte ranges and HEAD.
    return HttpResponse(headers={"X-Media": file.name})


def page_image(request, pk, number):
    item = get_object_or_404(Item, pk=pk, kind="books")
    if not 1 <= number <= item.pages:
        raise Http404
    return HttpResponse(pdf_page(item.source.path, number), content_type="image/jpeg")
