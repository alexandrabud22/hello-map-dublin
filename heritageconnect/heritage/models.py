from django.contrib.auth.models import User
from django.contrib.gis.db import models

# Use metres when calculating route lengths.
IRISH_TM_SRID = 2157

class CulturalRegion(models.Model):
    name = models.CharField(max_length=150)
    region_type = models.CharField(max_length=100)
    description = models.TextField(blank=True)

    # A region can have several separate parts, so it is a MultiPolygon.
    # spatial_index=True creates a GiST index for fast "inside/intersects" searches.
    boundary = models.MultiPolygonField(srid=4326, spatial_index=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

class ArtisanLocation(models.Model):
    CRAFT_TYPES = [
        ("POTTERY", "Pottery"),
        ("WEAVING", "Weaving"),
        ("WOODCARVING", "Woodcarving"),
        ("TEXTILES", "Traditional Textiles"),
        ("JEWELLERY", "Jewellery"),
        ("LEATHER", "Leatherwork"),
        ("PAINTING", "Traditional Painting"),
        ("OTHER", "Other"),
    ]

    # Keep the workshop if its user account is deleted.
    owner = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="artisan_locations",
    )

    name = models.CharField(max_length=150)
    artisan_name = models.CharField(max_length=150)

    craft_type = models.CharField(
        max_length=50,
        choices=CRAFT_TYPES,
        default="OTHER",
    )

    description = models.TextField(blank=True)
    address = models.CharField(max_length=255)

    location = models.PointField(srid=4326, spatial_index=True)

    phone = models.CharField(max_length=50, blank=True)
    website = models.URLField(blank=True)
    opening_hours = models.CharField(max_length=255, blank=True)

    region = models.ForeignKey(
        CulturalRegion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="artisans",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        # Speeds up the craft filter on the map.
        indexes = [
            models.Index(fields=["craft_type"], name="artisan_craft_type_idx"),
        ]

    def __str__(self):
        return f"{self.name} - {self.get_craft_type_display()}"

    def save(self, *args, **kwargs):

        # Find the region containing this workshop when none was chosen.
        if self.region_id is None and self.location is not None:
            self.region = (
                CulturalRegion.objects
                .filter(boundary__contains=self.location)
                .first()
            )
        super().save(*args, **kwargs)

class HeritageRoute(models.Model):
    ROUTE_TYPES = [
        ("WALKING", "Walking Route"),
        ("CRAFT", "Craft Trail"),
        ("CULTURAL", "Cultural Route"),
        ("CYCLING", "Cycling Route"),
        ("OTHER", "Other"),
    ]

    name = models.CharField(max_length=150)

    route_type = models.CharField(
        max_length=50,
        choices=ROUTE_TYPES,
        default="CULTURAL",
    )

    description = models.TextField(blank=True)

    path = models.LineStringField(srid=4326, spatial_index=True)

    # This is calculated from the route when it is saved.
    distance_km = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        null=True,
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        # Speeds up filtering routes by type.
        indexes = [
            models.Index(fields=["route_type"], name="route_type_idx"),
        ]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):

        if self.path is not None:
            # Convert degrees to metres, then save the length in kilometres.
            metric_path = self.path.transform(IRISH_TM_SRID, clone=True)
            self.distance_km = round(metric_path.length / 1000, 2)
        super().save(*args, **kwargs)

# Heritage places from OpenStreetMap (Overpass API), saved in PostGIS so we
# can search them with spatial queries instead of asking Overpass every time.
class HeritageSite(models.Model):
    CATEGORIES = [
        ("MUSEUM", "Museum"),
        ("GALLERY", "Gallery"),
        ("MONUMENT", "Monument"),
        ("MEMORIAL", "Memorial"),
        ("CASTLE", "Castle"),
        ("CHURCH", "Historic church"),
        ("ARCHAEOLOGY", "Archaeological site"),
        ("RUINS", "Ruins"),
        ("BUILDING", "Historic building"),
        ("OTHER", "Historic place"),
    ]

    # OpenStreetMap ids are only unique together with the type
    # (node, way or relation), so both are stored.
    osm_type = models.CharField(max_length=10)
    osm_id = models.BigIntegerField()

    name = models.CharField(max_length=200)
    category = models.CharField(max_length=20, choices=CATEGORIES, default="OTHER")

    # Ways and relations (buildings) are saved as their centre point.
    location = models.PointField(srid=4326, spatial_index=True)

    website = models.CharField(max_length=300, blank=True)
    wikipedia = models.CharField(max_length=200, blank=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["osm_type", "osm_id"], name="unique_osm_element"
            ),
        ]
        indexes = [
            models.Index(fields=["category"], name="heritage_site_category_idx"),
        ]

    def __str__(self):
        return f"{self.name} ({self.get_category_display()})"

# Remembers which areas were already downloaded from Overpass, so the same
# area is not requested again (our cache, checked with ST_Contains).
class HeritageSiteArea(models.Model):
    area = models.PolygonField(srid=4326, spatial_index=True)
    site_count = models.IntegerField(default=0)
    fetched_at = models.DateTimeField()

    def __str__(self):
        return f"{self.site_count} sites, fetched {self.fetched_at:%Y-%m-%d %H:%M}"


# A craft trail saved by a logged-in user ("My trails" on the trail page).
# Only the makers and the optional start point are saved: the walking order
# and the route are worked out again when the trail is opened, so they use
# the current positions of the workshops.
class SavedTrail(models.Model):
    owner = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="saved_trails",
    )
    name = models.CharField(max_length=100)
    # If a workshop is deleted it simply leaves the trail.
    artisans = models.ManyToManyField(ArtisanLocation, related_name="saved_trails")
    start = models.PointField(srid=4326, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} ({self.owner.username})"
