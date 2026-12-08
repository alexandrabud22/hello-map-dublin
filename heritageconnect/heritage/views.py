import json
import logging
import math

from django.contrib.gis.db.models import GeometryField
from django.contrib.gis.db.models.functions import (
    Distance,
    GeomOutputGeoFunc,
    GeometryDistance,
    Transform,
)
from django.contrib.gis.geos import Point
from django.contrib.gis.measure import D
from django.db.models import Count
from django.db.models.functions import Cast

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import viewsets
from rest_framework.settings import api_settings
from rest_framework.throttling import (
    AnonRateThrottle,
    ScopedRateThrottle,
    UserRateThrottle,
)
from rest_framework_gis.filters import InBBoxFilter
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response

from .models import (
    IRISH_TM_SRID,
    ArtisanLocation,
    CulturalRegion,
    HeritageRoute,
    HeritageSite,
    SavedTrail,
)
from .analytics import (
    heritage_sites_near_artisan,
    region_statistics,
    route_metres_inside,
)
from .overpass import ensure_sites_near
from .routing import (
    WALKING_METRES_PER_MINUTE,
    RoutingError,
    walking_route,
    walking_route_via,
)
from .permissions import IsOwnerOrReadOnly, IsStaffOrReadOnly
from .trail_planner import best_order, distance_table
from .serializers import (
    ArtisanLocationSerializer,
    CulturalRegionSerializer,
    HeritageRouteSerializer,
    HeritageSiteSerializer,
    SavedTrailSerializer,
)

logger = logging.getLogger(__name__)

# Django has no built-in ST_Buffer function, so this small class adds it.
# Buffer(geometry, distance) draws an area around a shape, in the shape's units.
# GeomOutputGeoFunc tells Django the result is a geometry, not a number.
class Buffer(GeomOutputGeoFunc):
    function = "ST_Buffer"

# Limit large searches to avoid requesting too much data.
MAX_RADIUS_KM = 50

DEFAULT_BUFFER_M = 200
MAX_BUFFER_M = 2000

# Heritage places search (OpenStreetMap data).
DEFAULT_HERITAGE_RADIUS_M = 500
MIN_HERITAGE_RADIUS_M = 100
MAX_HERITAGE_RADIUS_M = 2000
MAX_HERITAGE_RESULTS = 50

# Walking directions: no walking routes longer than this.
MAX_WALK_KM = 20

# Craft trail: how many makers one walking trail can visit.
MIN_TRAIL_STOPS = 2
MAX_TRAIL_STOPS = 6

# Read a number from the URL and check it is in the allowed range.
def get_float_param(params, name, minimum, maximum):

    raw_value = params.get(name)

    if raw_value in (None, ""):
        raise ValidationError({name: f"'{name}' is required."})

    try:
        value = float(raw_value)
    except (TypeError, ValueError):
        raise ValidationError({name: f"'{name}' must be a valid number."})

    if not minimum <= value <= maximum:
        raise ValidationError(
            {name: f"'{name}' must be between {minimum} and {maximum}."}
        )

    return value

def get_point_from_params(params):

    lat = get_float_param(params, "lat", -90, 90)
    lng = get_float_param(params, "lng", -180, 180)
    # Points use longitude first, then latitude.
    return lat, lng, Point(lng, lat, srid=4326)

def degrees_covering_km(km, latitude):

    # A degree of longitude covers less ground further north.
    km_per_degree = 111.32 * max(math.cos(math.radians(latitude)), 0.01)
    return km / km_per_degree

# Every spatial search returns a GeoJSON FeatureCollection in this shape.
# "query" says what was searched for, so Leaflet can draw any result the same way.
def feature_collection(features, query):
    return {
        "type": "FeatureCollection",
        "query": query,
        "count": len(features),
        "features": features,
    }

LAT_PARAM = OpenApiParameter(
    "lat", OpenApiTypes.FLOAT, OpenApiParameter.QUERY, required=True,
    description="Latitude in WGS84 (-90 to 90), e.g. 53.3498",
)
LNG_PARAM = OpenApiParameter(
    "lng", OpenApiTypes.FLOAT, OpenApiParameter.QUERY, required=True,
    description="Longitude in WGS84 (-180 to 180), e.g. -6.2603",
)
FILTER_PARAMS = [
    OpenApiParameter(
        "search", OpenApiTypes.STR, OpenApiParameter.QUERY,
        description="Optional text filter (name, maker, address, craft)",
    ),
    OpenApiParameter(
        "craft_type", OpenApiTypes.STR, OpenApiParameter.QUERY,
        description="Optional craft filter, e.g. POTTERY or WEAVING",
    ),
    OpenApiParameter(
        "region", OpenApiTypes.INT, OpenApiParameter.QUERY,
        description="Optional cultural region id",
    ),
]

# ModelViewSet provides the create, read, update and delete endpoints.
class ArtisanLocationViewSet(viewsets.ModelViewSet):

    queryset = (
        ArtisanLocation.objects
        .select_related("region", "owner")
        # "Heritage score": heritage places within 500 m (see analytics.py).
        .annotate(heritage_nearby=heritage_sites_near_artisan())
        .order_by("name")
    )
    serializer_class = ArtisanLocationSerializer
    permission_classes = [IsAuthenticatedOrReadOnly, IsOwnerOrReadOnly]

    # Only "directions" sets a scope (its own rate limit, see below).
    throttle_scope = None

    search_fields = [
        "name", "artisan_name", "address", "description", "craft_type",
    ]
    filterset_fields = ["craft_type", "region", "owner"]
    ordering_fields = ["name", "created_at", "craft_type"]

    # Take the owner from the login session, not the submitted form.
    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    @extend_schema(
        parameters=[
            LAT_PARAM,
            LNG_PARAM,
            OpenApiParameter(
                "radius_km", OpenApiTypes.FLOAT, OpenApiParameter.QUERY,
                required=True,
                description=f"Search radius in km (0.01 to {MAX_RADIUS_KM})",
            ),
            *FILTER_PARAMS,
        ],
        responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT},
    )
    @action(detail=False, methods=["get"])
    # GET /api/v1/artisans/nearby/?lat=&lng=&radius_km=
    # Use the index to narrow the search, then check the distance in kilometres.
    def nearby(self, request):

        # Bad values raise an error that the exception handler turns into a 400.
        lat, lng, user_point = get_point_from_params(request.query_params)
        radius = get_float_param(
            request.query_params, "radius_km", 0.01, MAX_RADIUS_KM
        )

        artisans = (
            self.filter_queryset(self.get_queryset())
            .filter(
                location__dwithin=(
                    user_point,
                    degrees_covering_km(radius, lat),
                )
            )
            .filter(location__distance_lte=(user_point, D(km=radius)))
            .annotate(distance=Distance("location", user_point))
            .order_by("distance")
        )

        artisans = list(artisans)
        features = self.get_serializer(artisans, many=True).data["features"]

        # Add the distance from the search point to each workshop.
        for feature, artisan in zip(features, artisans):
            feature["properties"]["distance_km"] = round(artisan.distance.km, 3)

        return Response(
            feature_collection(
                features, {"lat": lat, "lng": lng, "radius_km": radius}
            )
        )

    @extend_schema(
        parameters=[LAT_PARAM, LNG_PARAM, *FILTER_PARAMS],
        responses={
            200: OpenApiTypes.OBJECT,
            400: OpenApiTypes.OBJECT,
            404: OpenApiTypes.OBJECT,
        },
    )
    @action(detail=False, methods=["get"])
    # GET /api/v1/artisans/nearest/?lat=&lng=
    # Find nearby candidates with the index, then compare their distances.
    def nearest(self, request):

        lat, lng, user_point = get_point_from_params(request.query_params)

        # Keep the selected craft and text filters in the nearest search.
        filtered = self.filter_queryset(self.get_queryset())
        candidates = (
            filtered
            .order_by(GeometryDistance("location", user_point))[:5]
        )
        artisan = (
            self.get_queryset()
            .filter(id__in=[c.id for c in candidates])
            .annotate(distance=Distance("location", user_point))
            .order_by("distance")
            .first()
        )

        if artisan is None:
            raise NotFound("No artisan locations found.")

        feature = self.get_serializer(artisan).data
        feature["properties"]["distance_km"] = round(artisan.distance.km, 3)

        # Same shape as the other searches, with one feature.
        return Response(feature_collection([feature], {"lat": lat, "lng": lng}))

    @extend_schema(
        parameters=[LAT_PARAM, LNG_PARAM],
        responses={
            200: OpenApiTypes.OBJECT,
            400: OpenApiTypes.OBJECT,
            404: OpenApiTypes.OBJECT,
        },
    )
    # Calls the OSRM routing service, so it has its own rate limit.
    @action(
        detail=True,
        methods=["get"],
        throttle_classes=[AnonRateThrottle, UserRateThrottle, ScopedRateThrottle],
        throttle_scope="routing",
    )
    # GET /api/v1/artisans/{id}/directions/?lat=&lng=
    # Walking route from the user's position (lat/lng) to this workshop.
    def directions(self, request, pk=None):

        lat, lng, start = get_point_from_params(request.query_params)

        # ST_Distance in PostGIS: the straight-line distance in metres.
        artisan = (
            self.get_queryset()
            .annotate(straight=Distance("location", start))
            .get(pk=self.get_object().pk)
        )
        straight_m = artisan.straight.m

        if straight_m > MAX_WALK_KM * 1000:
            raise ValidationError(
                {"lat": f"You are more than {MAX_WALK_KM} km away. Too far to walk!"}
            )

        end_lng, end_lat = artisan.location.x, artisan.location.y

        try:
            route = walking_route(lat, lng, end_lat, end_lng)
            straight_line = False
        except RoutingError as error:
            # OSRM is down: still give a line and an estimate.
            logger.warning("OSRM request failed: %s", error)
            route = {
                "coordinates": [[lng, lat], [end_lng, end_lat]],
                "distance_m": round(straight_m),
                "duration_min": max(1, round(straight_m / WALKING_METRES_PER_MINUTE)),
            }
            straight_line = True

        # A GeoJSON Feature, so Leaflet can draw it with L.geoJSON().
        return Response({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": route["coordinates"]},
            "properties": {
                "artisan_id": artisan.id,
                "artisan_name": artisan.name,
                "distance_m": route["distance_m"],
                "duration_min": route["duration_min"],
                # True when OSRM was not available (line "as the crow flies").
                "straight_line": straight_line,
                "source": "© OpenStreetMap contributors, OSRM (FOSSGIS)",
            },
        })

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "ids", OpenApiTypes.STR, OpenApiParameter.QUERY, required=True,
                description=(
                    f"Artisan ids separated by commas "
                    f"({MIN_TRAIL_STOPS} to {MAX_TRAIL_STOPS}), e.g. 3,7,12"
                ),
            ),
            OpenApiParameter(
                "lat", OpenApiTypes.FLOAT, OpenApiParameter.QUERY,
                description="Optional start latitude (otherwise the trail starts at the first maker)",
            ),
            OpenApiParameter(
                "lng", OpenApiTypes.FLOAT, OpenApiParameter.QUERY,
                description="Optional start longitude",
            ),
        ],
        responses={
            200: OpenApiTypes.OBJECT,
            400: OpenApiTypes.OBJECT,
            404: OpenApiTypes.OBJECT,
        },
    )
    @action(
        detail=False,
        methods=["get"],
        throttle_classes=[AnonRateThrottle, UserRateThrottle, ScopedRateThrottle],
        throttle_scope="routing",
    )
    # GET /api/v1/artisans/trail/?ids=3,7,12&lat=&lng=
    # Craft trail: one walking route that visits several makers.
    # 1. PostGIS measures the distance between every pair of stops
    #    (ST_Distance), and trail_planner.py tries every order of the
    #    makers (at most 720) to find the shortest one (straight lines,
    #    not streets, see trail_planner.py).
    # 2. OSRM draws one walking route through all of them, in that order.
    def trail(self, request):

        # --- Which makers? ---
        raw_ids = request.query_params.get("ids", "")
        try:
            ids = [int(value) for value in raw_ids.split(",") if value.strip()]
        except ValueError:
            raise ValidationError({"ids": "'ids' must be numbers separated by commas."})

        ids = list(dict.fromkeys(ids))  # the same maker only once
        if not MIN_TRAIL_STOPS <= len(ids) <= MAX_TRAIL_STOPS:
            raise ValidationError({
                "ids": f"Choose between {MIN_TRAIL_STOPS} and {MAX_TRAIL_STOPS} makers."
            })

        if ArtisanLocation.objects.filter(id__in=ids).count() != len(ids):
            raise NotFound("One or more of these makers were not found.")

        # --- Where does the trail start? ---
        has_start_point = bool(
            request.query_params.get("lat") or request.query_params.get("lng")
        )
        makers = list(ArtisanLocation.objects.filter(id__in=ids))
        # Keep the order the user picked (used when two orders are equally short).
        makers.sort(key=lambda maker: ids.index(maker.id))

        points = [maker.location for maker in makers]
        if has_start_point:
            lat, lng, start = get_point_from_params(request.query_params)
            points = [start] + points

        # --- Best walking order: PostGIS distances, then try every order ---
        table = distance_table(points, makers)
        order = best_order(table, has_start_point)

        offset = 1 if has_start_point else 0
        stops = [makers[index - offset] for index in order]
        if not has_start_point:
            lat, lng = stops[0].location.y, stops[0].location.x

        # Straight-line length of each leg (used if OSRM is down).
        path = ([0] if has_start_point else []) + order
        straight_legs = [table[a][b] for a, b in zip(path, path[1:])]
        for stop, metres in zip(stops[1:] if not has_start_point else stops,
                                straight_legs):
            if metres > MAX_WALK_KM * 1000:
                raise ValidationError(
                    {"ids": f"{stop.name} is more than {MAX_WALK_KM} km from the last stop."}
                )

        # The points the walk goes through, as (lat, lng).
        points = [(lat, lng)] if has_start_point else []
        points += [(stop.location.y, stop.location.x) for stop in stops]

        # --- One walking route through all the stops ---
        try:
            route = walking_route_via(points)
            straight_line = False
            legs = route["legs"]
        except RoutingError as error:
            # OSRM is down: straight lines between the stops instead.
            logger.warning("OSRM request failed: %s", error)
            legs = [
                {
                    "distance_m": round(metres),
                    "duration_min": max(1, round(metres / WALKING_METRES_PER_MINUTE)),
                }
                for metres in straight_legs
            ]
            route = {
                "coordinates": [[point_lng, point_lat] for point_lat, point_lng in points],
                "distance_m": sum(leg["distance_m"] for leg in legs),
                "duration_min": sum(leg["duration_min"] for leg in legs),
            }
            straight_line = True

        # Without a start point the first stop has no walk before it.
        if len(legs) < len(stops):
            legs = [None] + legs

        stop_list = []
        for number, (stop, leg) in enumerate(zip(stops, legs), start=1):
            stop_list.append({
                "order": number,
                "id": stop.id,
                "name": stop.name,
                "artisan_name": stop.artisan_name,
                "address": stop.address,
                "opening_hours": stop.opening_hours,
                "craft_type": stop.craft_type,
                "craft_type_display": stop.get_craft_type_display(),
                "lat": stop.location.y,
                "lng": stop.location.x,
                "leg_distance_m": leg["distance_m"] if leg else 0,
                "leg_duration_min": leg["duration_min"] if leg else 0,
            })

        return Response({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": route["coordinates"]},
            "properties": {
                "distance_m": route["distance_m"],
                "duration_min": route["duration_min"],
                "straight_line": straight_line,
                "start": {"lat": lat, "lng": lng},
                "stops": stop_list,
                "source": "© OpenStreetMap contributors, OSRM (FOSSGIS)",
            },
        })

class CulturalRegionViewSet(viewsets.ModelViewSet):

    # Count the artisans in the same query instead of one query per region.
    queryset = (
        CulturalRegion.objects
        .annotate(num_artisans=Count("artisans"))
        .order_by("name")
    )
    serializer_class = CulturalRegionSerializer
    permission_classes = [IsStaffOrReadOnly]
    search_fields = ["name", "region_type", "description"]
    ordering_fields = ["name"]

    @extend_schema(
        parameters=[],
        responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT},
    )
    @action(detail=True, methods=["get"])
    # GET /api/v1/regions/{id}/artisans/
    # Return workshop points inside this region polygon.
    def artisans(self, request, pk=None):

        region = self.get_object()

        artisans = (
            ArtisanLocation.objects
            .select_related("region", "owner")
            .filter(location__within=region.boundary)
            .order_by("name")
        )

        serializer = ArtisanLocationSerializer(
            artisans, many=True, context={"request": request}
        )

        return Response(
            feature_collection(
                serializer.data["features"],
                {"region_id": region.id, "region_name": region.name},
            )
        )

    @extend_schema(
        parameters=[],
        responses={200: OpenApiTypes.OBJECT, 404: OpenApiTypes.OBJECT},
    )
    @action(detail=True, methods=["get"])
    # GET /api/v1/regions/{id}/routes/
    # Find heritage routes that cross or touch this region.
    def routes(self, request, pk=None):

        region = self.get_object()

        routes = (
            HeritageRoute.objects
            .filter(path__intersects=region.boundary)
            .order_by("name")
        )

        serializer = HeritageRouteSerializer(
            routes, many=True, context={"request": request}
        )

        return Response(
            feature_collection(
                serializer.data["features"],
                {"region_id": region.id, "region_name": region.name},
            )
        )

    @extend_schema(parameters=[], responses={200: OpenApiTypes.OBJECT})
    @action(detail=False, methods=["get"])
    # GET /api/v1/regions/stats/
    # Spatial analytics for every region, calculated by PostGIS
    # (see analytics.py): area, artisans, density, heritage, routes.
    def stats(self, request):

        results = []
        for region in region_statistics():
            area_km2 = region.area.sq_km
            results.append({
                "id": region.id,
                "name": region.name,
                "region_type": region.region_type,
                "area_km2": round(area_km2, 2),
                "artisans": region.num_artisans,
                "artisans_per_km2": (
                    round(region.num_artisans / area_km2, 1) if area_km2 else 0
                ),
                "heritage_sites": region.heritage_count,
                "route_km": round(route_metres_inside(region) / 1000, 2),
                "top_craft": region.top_craft,
                "top_craft_display": dict(ArtisanLocation.CRAFT_TYPES).get(
                    region.top_craft
                ),
            })

        return Response({"count": len(results), "results": results})

class HeritageRouteViewSet(viewsets.ModelViewSet):

    queryset = HeritageRoute.objects.all().order_by("name")
    serializer_class = HeritageRouteSerializer
    permission_classes = [IsStaffOrReadOnly]
    search_fields = ["name", "description"]
    filterset_fields = ["route_type"]
    ordering_fields = ["name", "distance_km"]

    @extend_schema(
        parameters=[
            OpenApiParameter(
                "distance_m", OpenApiTypes.FLOAT, OpenApiParameter.QUERY,
                description=(
                    f"Buffer distance in metres (10 to {MAX_BUFFER_M}, "
                    f"default {DEFAULT_BUFFER_M})"
                ),
            ),
        ],
        responses={
            200: OpenApiTypes.OBJECT,
            400: OpenApiTypes.OBJECT,
            404: OpenApiTypes.OBJECT,
        },
    )
    @action(detail=True, methods=["get"], url_path="artisans-nearby")
    # GET /api/v1/routes/{id}/artisans-nearby/?distance_m=
    # Use metres to find workshops near a route and draw its buffer.
    def artisans_nearby(self, request, pk=None):

        route = self.get_object()

        # Use the default buffer when no distance is given.
        if request.query_params.get("distance_m") in (None, ""):
            distance_m = DEFAULT_BUFFER_M
        else:
            distance_m = get_float_param(
                request.query_params, "distance_m", 10, MAX_BUFFER_M
            )

        # ST_Transform + ST_Buffer: make the corridor in metres using the
        # Irish grid (SRID 2157), then turn it back into lat/lng for Leaflet.
        search_area = (
            HeritageRoute.objects
            .filter(pk=route.pk)
            .annotate(
                area=Transform(
                    Buffer(Transform("path", IRISH_TM_SRID), distance_m),
                    4326,
                )
            )
            .values_list("area", flat=True)
            .get()
        )

        # ST_DWithin + ST_Distance on geography: measure in real metres on
        # the Earth's surface and sort the workshops closest first.
        artisans = list(
            ArtisanLocation.objects
            .select_related("region", "owner")
            .annotate(
                geog=Cast("location", GeometryField(srid=4326, geography=True))
            )
            .filter(geog__dwithin=(route.path, D(m=distance_m)))
            .annotate(distance_to_route=Distance("geog", route.path))
            .order_by("distance_to_route")
        )

        features = ArtisanLocationSerializer(
            artisans, many=True, context={"request": request}
        ).data["features"]

        # Add how far each workshop is from the route.
        for feature, artisan in zip(features, artisans):
            feature["properties"]["distance_to_route_m"] = round(
                artisan.distance_to_route.m
            )

        # "search_area" is the buffer polygon, so the map can draw it.
        return Response(
            feature_collection(
                features,
                {
                    "route_id": route.id,
                    "route_name": route.name,
                    "distance_m": distance_m,
                    "search_area": json.loads(search_area.geojson),
                },
            )
        )

# Heritage places from OpenStreetMap (Overpass API), saved in PostGIS.
# Read-only: the data comes from OSM, so nobody edits it through the API.
class HeritageSiteViewSet(viewsets.ReadOnlyModelViewSet):

    queryset = HeritageSite.objects.order_by("name")
    serializer_class = HeritageSiteSerializer

    # Only the nearby search sets a scope (see below); the plain list uses
    # the normal limits. DRF needs the attribute to exist on the class.
    throttle_scope = None

    # The normal filters plus ?in_bbox=west,south,east,north, so the map
    # only asks for the places inside the part of the map on screen.
    filter_backends = [*api_settings.DEFAULT_FILTER_BACKENDS, InBBoxFilter]
    bbox_filter_field = "location"
    filterset_fields = ["category"]
    search_fields = ["name"]
    ordering_fields = ["name", "category"]

    @extend_schema(
        parameters=[
            LAT_PARAM,
            LNG_PARAM,
            OpenApiParameter(
                "radius_m", OpenApiTypes.FLOAT, OpenApiParameter.QUERY,
                description=(
                    f"Search radius in metres ({MIN_HERITAGE_RADIUS_M} to "
                    f"{MAX_HERITAGE_RADIUS_M}, default {DEFAULT_HERITAGE_RADIUS_M})"
                ),
            ),
            OpenApiParameter(
                "category", OpenApiTypes.STR, OpenApiParameter.QUERY,
                description="Optional category, e.g. MUSEUM or CASTLE",
            ),
        ],
        responses={200: OpenApiTypes.OBJECT, 400: OpenApiTypes.OBJECT},
    )
    # This search may call Overpass, so it has its own, lower rate limit.
    @action(
        detail=False,
        methods=["get"],
        throttle_classes=[AnonRateThrottle, UserRateThrottle, ScopedRateThrottle],
        throttle_scope="overpass",
    )
    # GET /api/v1/heritage-sites/nearby/?lat=&lng=&radius_m=
    def nearby(self, request):

        lat, lng, point = get_point_from_params(request.query_params)

        if request.query_params.get("radius_m") in (None, ""):
            radius_m = DEFAULT_HERITAGE_RADIUS_M
        else:
            radius_m = get_float_param(
                request.query_params, "radius_m",
                MIN_HERITAGE_RADIUS_M, MAX_HERITAGE_RADIUS_M,
            )

        # Download the area from Overpass only if it is not saved yet.
        data_status = ensure_sites_near(lat, lng, radius_m)

        # Same spatial search as the artisans: ST_DWithin uses the GiST
        # index to narrow it down, then ST_Distance checks real metres
        # and sorts the places closest first.
        sites = list(
            self.filter_queryset(self.get_queryset())
            .filter(
                location__dwithin=(
                    point, degrees_covering_km(radius_m / 1000, lat)
                )
            )
            .filter(location__distance_lte=(point, D(m=radius_m)))
            .annotate(distance=Distance("location", point))
            .order_by("distance")[:MAX_HERITAGE_RESULTS]
        )

        features = self.get_serializer(sites, many=True).data["features"]
        for feature, site in zip(features, sites):
            feature["properties"]["distance_m"] = round(site.distance.m)

        return Response(
            feature_collection(
                features,
                {
                    "lat": lat,
                    "lng": lng,
                    "radius_m": radius_m,
                    # "saved", "downloaded" or "unavailable" (see overpass.py)
                    "data": data_status,
                    "source": "© OpenStreetMap contributors (Overpass API)",
                },
            )
        )


# /api/v1/trails/ - the logged-in user's saved craft trails ("My trails").
# Only logged-in users can use it, and each user only sees and changes
# their own trails (other people's trails give 404, as if they did not exist).
class SavedTrailViewSet(viewsets.ModelViewSet):
    serializer_class = SavedTrailSerializer
    permission_classes = [IsAuthenticated]
    # No search or ordering options needed here.
    filter_backends = []

    def get_queryset(self):
        return (
            SavedTrail.objects
            .filter(owner=self.request.user)
            .prefetch_related("artisans")
        )

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)
