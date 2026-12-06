import math
import time

from django.contrib.gis.geos import Polygon
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from heritage.models import HeritageSite, HeritageSiteArea
from heritage.overpass import AREA_MAX_AGE, OverpassError, fetch_area

# Dublin city and the inner suburbs: south, west, north, east.
DUBLIN_BBOX = "53.30,-6.34,53.40,-6.18"

# The area is downloaded in tiles of about 4 km x 4 km. Small requests are
# less likely to be refused by a busy Overpass server, and one failed tile
# does not stop the others (it is downloaded later, when someone searches there).
TILE_LAT = 0.04
TILE_LNG = 0.06

# Downloads the OpenStreetMap heritage places for a whole area once, so the
# demo works even if the Overpass API is slow on the day.
# Usage: python manage.py load_heritage_sites [--bbox s,w,n,e] [--if-empty]
class Command(BaseCommand):
    help = "Download heritage places from the OpenStreetMap Overpass API."

    def add_arguments(self, parser):
        parser.add_argument(
            "--bbox",
            default=DUBLIN_BBOX,
            help="Area as south,west,north,east (default: Dublin).",
        )
        parser.add_argument(
            "--refresh",
            action="store_true",
            help="Download every tile again, even tiles that are already saved.",
        )
        parser.add_argument(
            "--if-empty",
            action="store_true",
            help="Do nothing if heritage places are already saved.",
        )

    def handle(self, *args, **options):

        if options["if_empty"] and HeritageSite.objects.exists():
            self.stdout.write("Heritage places already loaded, skipping.")
            return

        try:
            south, west, north, east = (
                float(value) for value in options["bbox"].split(",")
            )
        except ValueError:
            raise CommandError("--bbox must be four numbers: south,west,north,east")

        if not (south < north and west < east):
            raise CommandError("--bbox must be south,west,north,east (south < north, west < east)")

        rows = math.ceil(round((north - south) / TILE_LAT, 6))
        cols = math.ceil(round((east - west) / TILE_LNG, 6))
        self.stdout.write(
            f"Asking the Overpass API for {rows * cols} tiles (about 4 km each)..."
        )

        saved = 0
        failed = 0
        skipped = 0
        recent = timezone.now() - AREA_MAX_AGE
        for row in range(rows):
            for col in range(cols):
                tile_south = south + row * TILE_LAT
                tile_west = west + col * TILE_LNG
                tile = Polygon.from_bbox((
                    tile_west,
                    tile_south,
                    min(tile_west + TILE_LNG, east),
                    min(tile_south + TILE_LAT, north),
                ))
                tile.srid = 4326

                # ST_Contains: skip tiles already inside a saved area, so a
                # second run only downloads the tiles that failed.
                already_saved = HeritageSiteArea.objects.filter(
                    area__contains=tile, fetched_at__gte=recent
                ).exists()
                if already_saved and not options["refresh"]:
                    skipped += 1
                    self.stdout.write(f"  tile {row + 1},{col + 1}: already saved")
                    continue

                try:
                    count = fetch_area(tile, timeout=60)
                    saved += count
                    self.stdout.write(f"  tile {row + 1},{col + 1}: {count} places")
                except OverpassError as error:
                    failed += 1
                    self.stdout.write(self.style.WARNING(
                        f"  tile {row + 1},{col + 1}: failed ({error})"
                    ))

                # Be polite to the free Overpass servers.
                time.sleep(1)

        if failed and failed == rows * cols - skipped:
            raise CommandError("Every Overpass request failed. Try again later.")

        self.stdout.write(self.style.SUCCESS(
            f"Saved {saved} heritage places "
            f"({skipped} tiles already saved, {failed} tiles failed)."
        ))
