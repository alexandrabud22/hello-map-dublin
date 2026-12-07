"""
Spatial analytics, worked out by PostGIS in one query each.

- heritage_sites_near_artisan(): "heritage score" of a workshop = how many
  heritage places are within 500 m (ST_DWithin on geography, in metres).
- region_statistics(): for every cultural region its area (ST_Area), number
  of artisans, artisans per km² and heritage places inside it (ST_Within).
- route_metres_inside(region): how much heritage route runs through a region
  (ST_Intersection + ST_Length).

The counts use subqueries, so the database does the work, not Python loops.
"""
from django.contrib.gis.db.models import GeometryField
from django.contrib.gis.db.models.functions import Area, Intersection, Length
from django.contrib.gis.measure import D
from django.db.models import (
    CharField,
    Count,
    IntegerField,
    OuterRef,
    Subquery,
    Sum,
    Value,
)
from django.db.models.functions import Cast, Coalesce

from .models import ArtisanLocation, CulturalRegion, HeritageRoute, HeritageSite

# Casting to "geography" makes PostGIS measure in metres on the Earth's
# surface instead of in degrees.
GEOGRAPHY = GeometryField(srid=4326, geography=True)

HERITAGE_SCORE_METRES = 500

def count_of(queryset):
    """Turn a queryset into a subquery that returns its number of rows."""
    return Subquery(
        queryset.order_by()
        .values(one=Value(1))
        .annotate(total=Count("*"))
        .values("total"),
        output_field=IntegerField(),
    )

def heritage_sites_near_artisan(metres=HERITAGE_SCORE_METRES):
    """Annotation: heritage places within `metres` of each workshop."""
    sites = (
        HeritageSite.objects
        .annotate(geog=Cast("location", GEOGRAPHY))
        .filter(geog__dwithin=(OuterRef("location"), D(m=metres)))
    )
    # No heritage place nearby gives NULL, so turn it into 0.
    return Coalesce(count_of(sites), 0)

def region_statistics():
    """Cultural regions with their area, artisans and heritage numbers."""

    # ST_Within: heritage places inside the region polygon.
    sites_inside = HeritageSite.objects.filter(location__within=OuterRef("boundary"))

    # The craft with the most workshops in the region.
    top_craft = Subquery(
        ArtisanLocation.objects
        .filter(region=OuterRef("pk"))
        .order_by()
        .values("craft_type")
        .annotate(n=Count("id"))
        .order_by("-n", "craft_type")
        .values("craft_type")[:1],
        output_field=CharField(),
    )

    return (
        CulturalRegion.objects
        .annotate(
            area=Area(Cast("boundary", GEOGRAPHY)),
            num_artisans=Count("artisans", distinct=True),
            heritage_count=Coalesce(count_of(sites_inside), 0),
            top_craft=top_craft,
        )
        .order_by("name")
    )

def route_metres_inside(region):
    """Metres of heritage route inside one region.

    ST_Intersection cuts each route to the part inside the region, and
    ST_Length (on geography) measures that part in metres. One small query
    per region: there are only a few regions, and passing the region's own
    shape works the same on every PostGIS/Django version (a subquery with
    OuterRef inside ST_Intersection did not).
    """
    total = (
        HeritageRoute.objects
        .filter(path__intersects=region.boundary)
        .annotate(part=Length(Cast(Intersection("path", region.boundary), GEOGRAPHY)))
        .aggregate(total=Sum("part"))["total"]
    )
    # Length returns a Distance object (or None when nothing crosses).
    if total is None:
        return 0.0
    return total.m if hasattr(total, "m") else float(total)

