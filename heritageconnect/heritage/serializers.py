import re

from django.contrib.gis.geos import MultiPolygon, Point
from rest_framework import serializers
from rest_framework_gis.serializers import GeoFeatureModelSerializer

from .models import (
    ArtisanLocation,
    CulturalRegion,
    HeritageRoute,
    HeritageSite,
    SavedTrail,
)

# Limit workshop coordinates to a box around Ireland.
IRELAND_BOUNDS = {
    "min_lng": -10.8,
    "max_lng": -5.3,
    "min_lat": 51.3,
    "max_lat": 55.5,
}

PHONE_PATTERN = re.compile(r"^[0-9+\-() ]{6,20}$")

def validate_not_blank(value, field_label):
    if not value or not value.strip():
        raise serializers.ValidationError(f"{field_label} cannot be blank.")
    return value.strip()

def validate_geometry_is_valid(geometry):

    # Reject shapes with problems such as crossing polygon edges.
    if geometry is not None and not geometry.valid:
        raise serializers.ValidationError(
            f"Invalid geometry: {geometry.valid_reason}"
        )
    return geometry

# Reject the wrong geometry type before it reaches the database.
def validate_geometry_type(geometry, expected_type):

    if geometry is None:
        raise serializers.ValidationError("A geometry is required.")
    if geometry.geom_type != expected_type:
        raise serializers.ValidationError(
            f"Geometry must be a {expected_type}, not a {geometry.geom_type}."
        )
    if geometry.srid not in (None, 4326):
        geometry.transform(4326)
    return geometry

class CulturalRegionSerializer(GeoFeatureModelSerializer):
    artisan_count = serializers.SerializerMethodField()

    class Meta:
        model = CulturalRegion
        geo_field = "boundary"
        fields = (
            "id",
            "name",
            "region_type",
            "description",
            "artisan_count",
            "created_at",
            "updated_at",
        )

    def get_artisan_count(self, obj) -> int:
        # Use the count from the list query when it is there.
        if hasattr(obj, "num_artisans"):
            return obj.num_artisans
        return obj.artisans.count()

    def validate_name(self, value):
        return validate_not_blank(value, "Region name")

    def validate_boundary(self, value):
        # Regions can be sent as a Polygon or a MultiPolygon.
        if value is None or value.geom_type not in ("Polygon", "MultiPolygon"):
            raise serializers.ValidationError(
                "Boundary must be a Polygon or MultiPolygon."
            )
        if value.srid not in (None, 4326):
            value.transform(4326)
        validate_geometry_is_valid(value)

        # The database column is a MultiPolygon, so wrap a single Polygon.
        if value.geom_type == "Polygon":
            value = MultiPolygon(value, srid=4326)
        return value

# Return workshop data as GeoJSON so Leaflet can draw it.
class ArtisanLocationSerializer(GeoFeatureModelSerializer):
    craft_type_display = serializers.CharField(
        source="get_craft_type_display", read_only=True
    )
    # Method fields (not source="region.name") because a workshop can have
    # no region or no owner. With source=..., an edit (PATCH) of such a
    # workshop crashed with a 500 error (DRF skips the default on PATCH).
    region_name = serializers.SerializerMethodField()
    owner_username = serializers.SerializerMethodField()

    # Heritage places within 500 m, counted by PostGIS (see analytics.py).
    heritage_nearby = serializers.SerializerMethodField()

    class Meta:
        model = ArtisanLocation
        geo_field = "location"
        fields = (
            "id",
            "owner",
            "owner_username",
            "name",
            "artisan_name",
            "craft_type",
            "craft_type_display",
            "description",
            "address",
            "phone",
            "website",
            "opening_hours",
            "region",
            "region_name",
            "heritage_nearby",
            "created_at",
            "updated_at",
        )
        # The user cannot change ownership through the form.
        read_only_fields = ("owner", "created_at", "updated_at")

    # The "-> str | None" type hints tell Swagger what these fields contain.
    def get_region_name(self, obj) -> str | None:
        return obj.region.name if obj.region else None

    def get_owner_username(self, obj) -> str | None:
        return obj.owner.username if obj.owner else None

    def get_heritage_nearby(self, obj) -> int | None:
        # Only lists from the API view have this number (it is an annotation).
        return getattr(obj, "heritage_nearby", None)

    def validate_name(self, value):
        return validate_not_blank(value, "Workshop name")

    def validate_artisan_name(self, value):
        return validate_not_blank(value, "Artisan name")

    def validate_address(self, value):
        return validate_not_blank(value, "Address")

    def validate_phone(self, value):
        value = (value or "").strip()
        if value and not PHONE_PATTERN.match(value):
            raise serializers.ValidationError(
                "Phone may only contain digits, spaces, +, -, ( and )."
            )
        return value

    def validate_location(self, value):
        validate_geometry_type(value, "Point")

        lng, lat = value.x, value.y
        bounds = IRELAND_BOUNDS

        if not (
            bounds["min_lng"] <= lng <= bounds["max_lng"]
            and bounds["min_lat"] <= lat <= bounds["max_lat"]
        ):
            raise serializers.ValidationError(
                "Artisan locations must be in Ireland."
            )
        return value

    def validate(self, attrs):

        region = attrs.get("region", getattr(self.instance, "region", None))
        location = attrs.get(
            "location", getattr(self.instance, "location", None)
        )

        # A chosen region must actually contain the workshop.
        if region and location and not region.boundary.contains(location):
            raise serializers.ValidationError(
                {"region": f"This location is not inside {region.name}."}
            )
        return attrs

class HeritageRouteSerializer(GeoFeatureModelSerializer):
    route_type_display = serializers.CharField(
        source="get_route_type_display", read_only=True
    )

    class Meta:
        model = HeritageRoute
        geo_field = "path"
        fields = (
            "id",
            "name",
            "route_type",
            "route_type_display",
            "description",
            "distance_km",
            "created_at",
            "updated_at",
        )

    def validate_name(self, value):
        return validate_not_blank(value, "Route name")

    def validate_path(self, value):
        validate_geometry_type(value, "LineString")
        validate_geometry_is_valid(value)
        if value is not None and value.num_points < 2:
            raise serializers.ValidationError(
                "A route needs at least two points."
            )
        return value

# Read-only: these places come from OpenStreetMap, users do not edit them.
class HeritageSiteSerializer(GeoFeatureModelSerializer):
    category_display = serializers.CharField(
        source="get_category_display", read_only=True
    )
    osm_url = serializers.SerializerMethodField()

    class Meta:
        model = HeritageSite
        geo_field = "location"
        fields = (
            "id",
            "name",
            "category",
            "category_display",
            "website",
            "wikipedia",
            "osm_url",
        )
        read_only_fields = fields

    def get_osm_url(self, obj) -> str:
        # Link back to the place on openstreetmap.org (credit to OSM).
        return f"https://www.openstreetmap.org/{obj.osm_type}/{obj.osm_id}"


# A saved craft trail. The client sends the maker ids and, if the trail has
# one, the start point as start_lat / start_lng.
class SavedTrailSerializer(serializers.ModelSerializer):
    artisans = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=ArtisanLocation.objects.all(),
    )
    start_lat = serializers.FloatField(
        required=False, allow_null=True, write_only=True, min_value=-90, max_value=90
    )
    start_lng = serializers.FloatField(
        required=False, allow_null=True, write_only=True, min_value=-180, max_value=180
    )
    # [lat, lng] of the start point, or null.
    start_point = serializers.SerializerMethodField()
    stop_names = serializers.SerializerMethodField()

    class Meta:
        model = SavedTrail
        fields = [
            "id",
            "name",
            "artisans",
            "stop_names",
            "start_lat",
            "start_lng",
            "start_point",
            "created_at",
        ]
        read_only_fields = ["created_at"]

    def get_start_point(self, obj) -> list[float] | None:
        return [obj.start.y, obj.start.x] if obj.start else None

    def get_stop_names(self, obj) -> list[str]:
        return [artisan.name for artisan in obj.artisans.all()]

    def validate_name(self, value):
        return validate_not_blank(value, "Name")

    def validate_artisans(self, value):
        # Same limits as the trail planner (MAX_TRAIL_STOPS in views.py).
        if not 2 <= len(value) <= 6:
            raise serializers.ValidationError("A trail needs between 2 and 6 makers.")
        return value

    def validate(self, data):
        lat = data.pop("start_lat", None)
        lng = data.pop("start_lng", None)
        if (lat is None) != (lng is None):
            raise serializers.ValidationError("Send both start_lat and start_lng, or neither.")
        if lat is not None:
            data["start"] = Point(lng, lat, srid=4326)
        return data
