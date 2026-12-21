from django.conf import settings
from django.db import models
from django.urls import reverse


class Genre(models.Model):
    name = models.CharField(max_length=50)
    key = models.CharField(max_length=100, unique=True)

    class Meta:
        ordering = ["key"]


class Item(models.Model):
    kind = models.CharField(max_length=8, choices=[("movies", "Фильмы"), ("books", "Книги")])
    title = models.CharField(max_length=180)
    search_title = models.CharField(max_length=400)
    creator = models.CharField(max_length=180, blank=True)
    year = models.PositiveSmallIntegerField(null=True, blank=True)
    description = models.TextField(blank=True, max_length=10000)
    genres = models.ManyToManyField(Genre, related_name="items")
    cover = models.FileField(upload_to="covers", blank=True)
    source = models.FileField(upload_to="files")
    edition = models.FileField(upload_to="editions", blank=True)
    pages = models.PositiveIntegerField(default=0)
    state = models.CharField(max_length=16, default="ready")
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created"]

    @property
    def movie(self):
        return self.kind == "movies"

    @property
    def extension(self):
        return self.source.name.rsplit(".", 1)[-1].lower()

    def get_absolute_url(self):
        return reverse("detail", args=[self.pk])


class Progress(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="progress")
    position = models.FloatField(default=0)
    text_offset = models.PositiveIntegerField(null=True, blank=True)
    percent = models.PositiveSmallIntegerField(default=0)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "item"], name="unique_position")]


class Bookmark(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="bookmarks")
    # One-based page for PDFs, zero-based UTF-16 offset for reflowable books.
    anchor = models.PositiveIntegerField()

    class Meta:
        ordering = ["anchor"]
        constraints = [
            models.UniqueConstraint(fields=["user", "item", "anchor"], name="unique_bookmark")
        ]
