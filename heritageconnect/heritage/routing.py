"""
Walking directions from the user to a workshop, using OSRM.

OSRM is a free routing service for OpenStreetMap. We use the FOSSGIS server
(routing.openstreetmap.de, "foot" profile), the same one used for the stored
heritage routes. The app never calls OSRM itself: it asks our API, which
- keeps each answer in Django's cache for a day (the same trip is not asked
  twice), and
- falls back to a straight line if OSRM is slow or down, so the user still
  gets a distance.
"""
import logging

import requests
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

OSRM_FOOT_URL = getattr(
    settings,
    "OSRM_FOOT_URL",
    "https://routing.openstreetmap.de/routed-foot/route/v1/foot",
)

USER_AGENT = "HeritageConnect student project (TU Dublin CMPU4058)"

# One day: streets do not change often.
CACHE_SECONDS = 60 * 60 * 24

# Average walking speed, used for the straight-line fallback.
WALKING_METRES_PER_MINUTE = 80  # about 4.8 km/h

class RoutingError(Exception):
    """OSRM could not be reached or did not find a route."""

def walking_route(start_lat, start_lng, end_lat, end_lng):
    """Walking route from one point to another (see walking_route_via)."""
    return walking_route_via([(start_lat, start_lng), (end_lat, end_lng)])

def walking_route_via(points):
    """Ask OSRM for one walking route through several points, in order.

    points = [(lat, lng), ...] (at least two).
    Returns {"coordinates": [[lng, lat], ...], "distance_m", "duration_min",
    "legs": [{"distance_m", "duration_min"}, ...]} with one leg between
    each pair of points. Raises RoutingError if there is no answer.
    """
    # Rounded to 4 decimals (about 10 m), so nearby starts share the cache.
    key = "walk:" + ";".join("%.4f,%.4f" % (lat, lng) for lat, lng in points)
    saved = cache.get(key)
    if saved:
        return saved

    # OSRM wants longitude first: lng,lat;lng,lat;...
    path = ";".join("%.5f,%.5f" % (lng, lat) for lat, lng in points)
    try:
        response = requests.get(
            f"{OSRM_FOOT_URL}/{path}",
            params={"overview": "full", "geometries": "geojson"},
            headers={"User-Agent": USER_AGENT},
            timeout=10,
        )
        response.raise_for_status()
        data = response.json()
    except (requests.RequestException, ValueError) as error:
        raise RoutingError(str(error)) from error

    if data.get("code") != "Ok" or not data.get("routes"):
        raise RoutingError(data.get("message", "No route found."))

    best = data["routes"][0]
    route = {
        "coordinates": best["geometry"]["coordinates"],
        "distance_m": round(best["distance"]),
        "duration_min": max(1, round(best["duration"] / 60)),
        "legs": [
            {
                "distance_m": round(leg["distance"]),
                "duration_min": max(1, round(leg["duration"] / 60)),
            }
            for leg in best.get("legs", [])
        ],
    }
    cache.set(key, route, CACHE_SECONDS)
    return route
