import io
import json
import tempfile
from pathlib import Path
from zipfile import ZipFile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import Client, TestCase, override_settings
from PIL import Image

from .books import read_book
from .models import Genre, Item, Progress


@override_settings(REQUIRE_LOGIN=False, PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class LibraryTests(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(override_settings(MEDIA_ROOT=Path(folder.name)))
        self.user = get_user_model().objects.create_user("owner", password="example-test-pass")

    def add_book(self):
        image = io.BytesIO()
        Image.new("RGB", (150, 200)).save(image, "PNG")
        response = self.client.post("/books/add/", {
            "title": "Белые ночи", "tags": "Драма, драма, Проза",
            "cover": SimpleUploadedFile("cover.png", image.getvalue()),
            "source": SimpleUploadedFile("text.TXT", "Санкт-Петербург".encode("cp1251")),
        })
        self.assertEqual(response.status_code, 302)
        return Item.objects.get()

    def test_open_library_and_old_login_links(self):
        book = self.add_book()
        for url in ["/", "/login/?next=/", "/password/", "/logout/"]:
            self.assertRedirects(self.client.get(url), "/movies/")
        response = Client().get("/books/")
        self.assertContains(response, book.title)
        self.assertContains(response, "Установить")
        self.assertNotContains(response, "Сменить пароль")
        self.assertNotContains(response, "/logout/")
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_owner_created_without_password(self):
        with tempfile.TemporaryDirectory() as folder, self.settings(STATE=Path(folder)):
            self.user.delete()
            call_command("owner")
            owner = get_user_model().objects.get(username="owner")
            self.assertFalse(owner.has_usable_password())
            self.assertFalse((Path(folder) / "initial-password").exists())
            with self.settings(REQUIRE_LOGIN=True):
                call_command("owner", stdout=io.StringIO())
                owner.refresh_from_db()
                self.assertTrue(owner.check_password((Path(folder) / "initial-password").read_text().strip()))
            call_command("owner")
            self.assertEqual(get_user_model().objects.get().pk, owner.pk)

    @override_settings(REQUIRE_LOGIN=True)
    def test_requires_login_for_pages_and_files(self):
        self.client.force_login(self.user)
        item = self.add_book()
        guest = Client()
        for url in ["/movies/", "/books/", item.get_absolute_url(), "/item/1/file/cover/",
                    "/item/1/file/text/", "/item/1/file/video/", "/item/1/file/download/"]:
            response = guest.get(url)
            self.assertEqual(response.status_code, 302)
            self.assertNotIn("X-Media", response)
        self.assertEqual(guest.post("/books/add/").status_code, 401)
        self.assertEqual(guest.post("/item/1/delete/").status_code, 401)
        self.assertEqual(guest.get("/health/").status_code, 200)

    def test_csrf(self):
        strict = Client(enforce_csrf_checks=True)
        self.assertEqual(strict.post("/movies/add/", {}).status_code, 403)

    def test_upload_filter_edit_delete(self):
        book = self.add_book()
        self.assertEqual(book.genres.count(), 2)
        self.assertEqual(json.loads(Path(book.edition.path).read_text()), [["p", "Санкт-Петербург"]])
        genre = Genre.objects.get(key="драма")
        self.assertContains(self.client.get("/books/", {"q": "БЕЛЫЕ", "genre": genre.pk}), book.title)
        self.assertNotContains(self.client.get("/movies/"), book.title)
        self.assertNotContains(self.client.get("/books/", {"q": "Лето"}), book.title)
        self.assertEqual(self.client.get(f"/item/{book.pk}/file/text/")["X-Media"], book.edition.name)
        self.assertEqual(self.client.get(f"/item/{book.pk}/file/video/").status_code, 404)
        url = book.get_absolute_url()
        files = [Path(f.path) for f in [book.cover, book.source, book.edition]]
        response = self.client.post(url + "edit/", {"title": "Озеро", "tags": "Сказка", "year": 2020})
        self.assertRedirects(response, url)
        book.refresh_from_db()
        self.assertEqual(book.search_title, "озеро")
        self.assertEqual(book.genres.get().name, "Сказка")
        self.assertTrue(all(f.exists() for f in files))
        self.assertEqual(self.client.get(url + "delete/").status_code, 405)
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(url + "delete/")
        self.assertFalse(Item.objects.exists())
        self.assertFalse(any(f.exists() for f in files))

    def test_bad_upload(self):
        for kind, ext in (("books", "pdf"), ("books", "epub"), ("books", "fb2"), ("movies", "mp4"),
                          ("movies", "html"), ("books", "exe")):
            response = self.client.post(f"/{kind}/add/", {
                "title": "A", "source": SimpleUploadedFile("file." + ext, b"invalid"),
            }, HTTP_X_REQUESTED_WITH="XMLHttpRequest")
            self.assertEqual(response.status_code, 422)
        self.assertFalse(Item.objects.exists())

    def test_progress_and_invalid_positions(self):
        book = self.add_book()
        url = book.get_absolute_url() + "progress/"
        for position in ("NaN", "-1", "1.1", "Infinity"):
            self.assertEqual(self.client.post(url, {"position": position, "percent": 10}).status_code, 400)
        self.assertEqual(self.client.post(url, {"position": 0.42, "percent": 42}).status_code, 204)
        self.assertContains(Client().get(book.get_absolute_url()), 'data-position="0.42"')
        self.assertEqual(Progress.objects.get().user, self.user)

    def test_fb2_text_only(self):
        source = io.BytesIO(b'<FictionBook><body><section><title><p>Part I</p></title>'
                            b'<p>One <strong>two</strong>.</p></section></body></FictionBook>')
        self.assertEqual(read_book(source, "fb2")[1], [["h", "Part I"], ["p", "One two."]])

    def test_epub_spine_order(self):
        data = io.BytesIO()
        with ZipFile(data, "w") as z:
            z.writestr("META-INF/container.xml", '<container><rootfile full-path="OPS/b.opf"/></container>')
            z.writestr("OPS/b.opf", '<package><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/>'
                       '<spine><itemref idref="b"/><itemref idref="a"/></spine></package>')
            z.writestr("OPS/a.xhtml", '<html><body><p>End</p></body></html>')
            z.writestr("OPS/b.xhtml", '<html><body><script>alert(1)</script><h1>Start</h1></body></html>')
        self.assertEqual(read_book(data, "epub")[1], [["h", "Start"], ["p", "End"]])
