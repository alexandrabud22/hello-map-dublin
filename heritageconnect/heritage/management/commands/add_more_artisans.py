from django.contrib.gis.geos import Point
from django.core.management.base import BaseCommand
from django.db import transaction

from heritage.models import ArtisanLocation

from .load_heritage_data import MORE_ARTISANS

# Adds the extra sample makers to a database that already has data
# (e.g. the live Azure server), without deleting or changing anything else.
# Safe to run more than once: a maker that is already there is updated.
# Usage: python manage.py add_more_artisans
class Command(BaseCommand):
    help = "Add the extra sample artisans (safe to run more than once)."

    @transaction.atomic
    def handle(self, *args, **options):
        added = 0

        for (name, artisan, craft, address, lng, lat,
             hours, description) in MORE_ARTISANS:

            # Sample makers have no owner; match them by name.
            _, created = ArtisanLocation.objects.update_or_create(
                name=name,
                owner=None,
                defaults={
                    "artisan_name": artisan,
                    "craft_type": craft,
                    "address": address,
                    "location": Point(lng, lat, srid=4326),
                    "opening_hours": hours,
                    "description": description,
                },
            )
            added += created

        self.stdout.write(self.style.SUCCESS(
            f"{added} new artisans added, "
            f"{len(MORE_ARTISANS) - added} already there (updated). "
            f"Total artisans: {ArtisanLocation.objects.count()}."
        ))
