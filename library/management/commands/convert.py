import json
import logging
import subprocess
import time
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import close_old_connections

from library.models import Item


def encode(source, target):
    options = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm,avi"]
    probe = subprocess.run(
        ["ffprobe", "-v", "error", *options, "-select_streams", "v:0", "-show_entries",
         "stream=codec_name,pix_fmt", "-of", "json", source],
        capture_output=True, check=True, timeout=90,
    )
    stream = json.loads(probe.stdout)["streams"][0]
    video = ["-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "22",
             "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-pix_fmt", "yuv420p"]
    if stream["codec_name"] == "h264" and stream.get("pix_fmt") == "yuv420p":
        video = ["-c:v", "copy"]
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-y", *options, "-threads", "2", "-i", source,
        "-map", "0:v:0", "-map", "0:a:0?", *video, "-c:a", "aac", "-ac", "2",
        "-b:a", "160k", "-movflags", "+faststart", target,
    ], check=True)


class Command(BaseCommand):
    help = "Один фоновый процесс для подготовки файлов MP4"

    def handle(self, **options):
        folder = settings.MEDIA_ROOT / "editions"
        folder.mkdir(exist_ok=True)
        movies = Item.objects.filter(kind="movies")
        movies.filter(state="working").update(state="queued")
        while True:
            close_old_connections()
            movie = movies.filter(state="queued").order_by("created").first()
            if not movie:
                time.sleep(3)
                continue
            current = movies.filter(pk=movie.pk)
            if not current.filter(state="queued").update(state="working"):
                continue
            target = folder / (Path(movie.source.name).stem + ".mp4")
            try:
                encode(movie.source.path, target)
                if not current.update(state="ready", edition=str(target.relative_to(settings.MEDIA_ROOT))):
                    target.unlink(missing_ok=True)
            except Exception:
                logging.exception("Ошибка конвертации фильма %s", movie.pk)
                target.unlink(missing_ok=True)
                current.update(state="error")
