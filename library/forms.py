import io
import json
import uuid
from pathlib import Path

from django import forms
from django.core.files.base import ContentFile
from django.db import transaction
from PIL import Image, ImageOps

from .books import read_book
from .models import Genre, Item

MOVIES = ("mp4", "webm", "mkv", "mov", "avi", "m4v")
BOOKS = ("epub", "fb2", "txt", "pdf")
MIB = 1024**2


class ItemForm(forms.ModelForm):
    tags = forms.CharField(required=False, max_length=600)
    cover = forms.FileField(required=False)
    source = forms.FileField(required=False)

    class Meta:
        model = Item
        fields = ["title", "creator", "year", "description"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["source"].required = not self.instance.pk
        if self.instance.pk:
            self.initial["tags"] = ", ".join(self.instance.genres.values_list("name", flat=True))
        self.extensions = MOVIES if self.instance.movie else BOOKS

    def clean_year(self):
        value = self.cleaned_data["year"]
        if value is not None and not 1 <= value <= 9999:
            raise forms.ValidationError("Укажите год от 1 до 9999.")
        return value

    def clean_tags(self):
        tags = {}
        for part in self.cleaned_data["tags"].split(","):
            name = " ".join(part.split())
            if name:
                tags[name.casefold()] = name
        if len(tags) > 12 or any(len(t) > 50 for t in tags.values()):
            raise forms.ValidationError("Можно добавить до 12 жанров длиной до 50 символов.")
        return tags

    def clean_cover(self):
        cover = self.cleaned_data["cover"]
        if not cover:
            return None
        if cover.size > 12 * MIB:
            raise forms.ValidationError("Максимальный размер обложки — 12 МБ.")
        try:
            with Image.open(cover, formats=["JPEG", "PNG", "WEBP"]) as img:
                if img.width * img.height > 30_000_000:
                    raise ValueError
                img.thumbnail((1000, 1500))
                buf = io.BytesIO()
                ImageOps.exif_transpose(img).convert("RGB").save(buf, "JPEG", quality=88)
                return ContentFile(buf.getvalue(), name=f"{uuid.uuid4().hex}.jpg")
        except (ValueError, OSError, SyntaxError, Image.DecompressionBombError):
            raise forms.ValidationError("Выберите корректный JPG, PNG или WebP до 30 Мп.")

    def clean_source(self):
        if self.instance.pk:
            return None
        source = self.cleaned_data["source"]
        ext = Path(source.name).suffix[1:].lower()
        if ext not in self.extensions:
            raise forms.ValidationError("Этот формат не поддерживается.")
        self.edition = None
        if self.instance.movie:
            if source.size > 100 * 1024**3:
                raise forms.ValidationError("Максимальный размер фильма — 100 ГБ.")
            head = source.read(64)
            if not (b"ftyp" in head or head.startswith((b"\x1aE\xdf\xa3", b"RIFF")) or
                    (ext == "mov" and head[4:8] in (b"moov", b"mdat", b"wide"))):
                raise forms.ValidationError("Файл не похож на видео. Проверьте формат.")
            if ext not in ("mp4", "webm"):
                self.instance.state = "queued"
        else:
            limit = {"pdf": 256, "txt": 12, "fb2": 64, "epub": 128}[ext]
            if source.size > limit * MIB:
                raise forms.ValidationError(f"Для {ext.upper()} допустимо до {limit} МБ.")
            try:
                self.instance.pages, rows = read_book(source, ext)
            except Exception as exc:
                raise forms.ValidationError("Книга повреждена, защищена или имеет неподдерживаемую структуру.") from exc
            if rows:
                data = json.dumps(rows, ensure_ascii=False).encode()
                self.edition = ContentFile(data, name=f"{uuid.uuid4().hex}.json")
        source.seek(0)
        source.name = f"{uuid.uuid4().hex}.{ext}"
        return source

    def save(self):
        item = self.instance
        item.search_title = item.title.casefold()
        old_cover = item.cover.name
        uploads = []
        if self.cleaned_data["cover"]:
            uploads.append(("cover", self.cleaned_data["cover"]))
        if not item.pk:
            uploads.append(("source", self.cleaned_data["source"]))
            if self.edition:
                uploads.append(("edition", self.edition))
        saved = []
        try:
            for field, file in uploads:
                dest = getattr(item, field)
                dest.save(file.name, file, save=False)
                saved.append(dest)
            with transaction.atomic():
                if item.pk:
                    fields = ["title", "search_title", "creator", "description", "year"]
                    if self.cleaned_data["cover"]:
                        fields.append("cover")
                    item.save(update_fields=fields)
                else:
                    item.save()
                item.genres.set([
                    Genre.objects.get_or_create(key=key, defaults={"name": name})[0]
                    for key, name in self.cleaned_data["tags"].items()
                ])
        except Exception:
            for dest in saved:
                dest.delete(save=False)
            raise
        if old_cover and old_cover != item.cover.name:
            transaction.on_commit(lambda: item.cover.storage.delete(old_cover))
        return item
