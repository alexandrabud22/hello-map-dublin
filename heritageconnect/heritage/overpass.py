"""
Heritage places from OpenStreetMap, using the Overpass API.

How it works (like a library that keeps the books it borrows):
1. A search near a point first checks HeritageSiteArea: has this area
   already been downloaded? (PostGIS ST_Contains, using the spatial index.)
2. If not, it asks Overpass once for a 5 km x 5 km box around the point
   and saves every place in the HeritageSite table.
3. The search itself always runs in PostGIS (ST_DWithin / ST_Distance),
   never in Python loops.
If Overpass is slow or down, the places already saved are still used.
"""
import logging
import math
from datetime import timedelta

import requests
from django.conf import settings
from django.contrib.gis.geos import Point, Polygon
from django.db import transaction
from django.utils import timezone

from .models import HeritageSite, HeritageSiteArea

logger = logging.getLogger(__name__)

# The public Overpass servers are often busy (502/504 errors), so if one
# fails the next one is tried. List from the OpenStreetMap wiki
# ("Public Overpass API instances"). The first one can be changed in .env.
OVERPASS_URLS = [
    getattr(settings, "OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

# Overpass asks every app to say who it is.
USER_AGENT = "HeritageConnect student project (TU Dublin CMPU4058)"

# Download a box 2.5 km each side of the point. This is bigger than the
# largest search (2 km), so changing the radius never needs a new download.
FETCH_HALF_SIZE_M = 2500

# Downloaded areas are trusted for 30 days, then refreshed.
AREA_MAX_AGE = timedelta(days=30)

# Only named places. Ordinary churches are left out: a church is only
# included when OpenStreetMap marks it as historic. Small plaques and
# benches are also left out because there are hundreds of them.
OVERPASS_QUERY = """
[out:json][timeout:{timeout}];
(
  nwr["tourism"~"^(museum|gallery)$"]["name"]({bbox});
  nwr["historic"~"^(monument|memorial|castle|fort|tower|city_gate|church|cathedral|abbey|monastery|archaeological_site|ruins|building|manor|heritage)$"]["name"]["memorial"!~"^(plaque|blue_plaque|stolperstein|bench)$"]({bbox});
);
out center tags;
"""

# OpenStreetMap tag value -> our category.
TOURISM_CATEGORIES = {"museum": "MUSEUM", "gallery": "GALLERY"}
HISTORIC_CATEGORIES = {
    "monument": "MONUMENT",
    "memorial": "MEMORIAL",
    "castle": "CASTLE",
    "fort": "CASTLE",
    "tower": "CASTLE",
    "city_gate": "CASTLE",
    "church": "CHURCH",
    "cathedral": "CHURCH",
    "abbey": "CHURCH",
    "monastery": "CHURCH",
    "archaeological_site": "ARCHAEOLOGY",
    "ruins": "RUINS",
    "building": "BUILDING",
    "manor": "BUILDING",
}

class OverpassError(Exception):
    """Overpass could not be reached or sent something we cannot read."""

def metres_to_degrees(metres, latitude):
    # 1 degree of latitude is about 111 km; longitude degrees shrink
    # towards the poles, so they are divided by cos(latitude).
    d_lat = metres / 111320
    d_lng = metres / (111320 * max(math.cos(math.radians(latitude)), 0.01))
    return d_lat, d_lng

def box_around(lat, lng, half_size_m):
    # A square polygon (lat/lng) centred on the point.
    d_lat, d_lng = metres_to_degrees(half_size_m, lat)
    south, north = lat - d_lat, lat + d_lat
    west, east = lng - d_lng, lng + d_lng
    box = Polygon.from_bbox((west, south, east, north))
    box.srid = 4326
    return box

def category_for(tags):
    # A historic building used as a museum counts as a museum.
    if tags.get("tourism") in TOURISM_CATEGORIES:
        return TOURISM_CATEGORIES[tags["tourism"]]
    return HISTORIC_CATEGORIES.get(tags.get("historic"), "OTHER")

def parse_elements(elements):
    """Turn Overpass JSON elements into unsaved HeritageSite objects."""
    sites = []
    for element in elements:
        tags = element.get("tags", {})
        name = tags.get("name", "").strip()

        # Nodes have lat/lon; ways and relations have a "center".
        centre = element if "lat" in element else element.get("center")
        if not name or not centre:
            continue

        sites.append(
            HeritageSite(
                osm_type=element["type"],
                osm_id=element["id"],
                name=name[:200],
                category=category_for(tags),
                location=Point(centre["lon"], centre["lat"], srid=4326),
                website=tags.get("website", "")[:300],
                wikipedia=tags.get("wikipedia", "")[:200],
            )
        )
    return sites

def fetch_area(area, timeout=25):
    """Download heritage places inside a polygon and save them.

    Returns how many places were saved. Raises OverpassError on failure.
    """
    west, south, east, north = area.extent
    query = OVERPASS_QUERY.format(
        timeout=timeout, bbox=f"{south:.5f},{west:.5f},{north:.5f},{east:.5f}"
    )

    elements = None
    errors = []

    # Try each server in turn and stop at the first good answer.
    for url in dict.fromkeys(OVERPASS_URLS):  # (dict.fromkeys removes repeats)
        try:
            response = requests.post(
                url,
                data={"data": query},
                headers={"User-Agent": USER_AGENT},
                timeout=timeout + 5,
            )
            response.raise_for_status()
            data = response.json()

            # A busy server can answer "200 OK" with a cut-off (often empty)
            # result and a "runtime error" remark. That is not a real answer,
            # so try the next server instead of saving an empty area.
            remark = data.get("remark", "")
            if "error" in remark.lower():
                raise ValueError(remark)

            elements = data.get("elements", [])
            break
        except (requests.RequestException, ValueError) as error:
            logger.warning("Overpass server %s failed: %s", url, error)
            errors.append(f"{url}: {error}")

    if elements is None:
        raise OverpassError("; ".join(errors))

    sites = parse_elements(elements)

    # Insert new places and update ones we already have (same OSM id),
    # and remember the area, all in one transaction.
    with transaction.atomic():
        HeritageSite.objects.bulk_create(
            sites,
            update_conflicts=True,
            unique_fields=["osm_type", "osm_id"],
            update_fields=[
                "name", "category", "location", "website", "wikipedia",
                "updated_at",
            ],
        )
        HeritageSiteArea.objects.create(
            area=area, site_count=len(sites), fetched_at=timezone.now()
        )
    return len(sites)

def ensure_sites_near(lat, lng, radius_m):
    """Make sure the places around a point are saved.

    Returns "saved" (already in the database), "downloaded" (just fetched)
    or "unavailable" (Overpass failed, so only saved places are used).
    """
    search_box = box_around(lat, lng, radius_m)

    # ST_Contains: is the whole search box inside an area we already have?
    already_saved = HeritageSiteArea.objects.filter(
        area__contains=search_box,
        fetched_at__gte=timezone.now() - AREA_MAX_AGE,
    ).exists()
    if already_saved:
        return "saved"

    try:
        fetch_area(box_around(lat, lng, FETCH_HALF_SIZE_M))
    except OverpassError as error:
        logger.warning("Overpass request failed: %s", error)
        return "unavailable"
    return "downloaded"
