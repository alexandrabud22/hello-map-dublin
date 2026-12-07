# Tests use a separate temporary database, not the saved workshop data.
import json
from unittest import mock

import requests
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.management import call_command
from django.contrib.gis.geos import LineString, MultiPolygon, Point, Polygon
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import (
    ArtisanLocation,
    CulturalRegion,
    HeritageRoute,
    HeritageSite,
    HeritageSiteArea,
    SavedTrail,
)
from .overpass import parse_elements

def square(min_lng, min_lat, max_lng, max_lat):
    return Polygon(
        (
            (min_lng, min_lat), (max_lng, min_lat), (max_lng, max_lat),
            (min_lng, max_lat), (min_lng, min_lat),
        ),
        srid=4326,
    )

def artisan_feature(lng, lat, **properties):

    data = {
        "name": "Test Workshop",
        "artisan_name": "Test Maker",
        "craft_type": "POTTERY",
        "address": "Dublin",
    }
    data.update(properties)
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lng, lat]},
        "properties": data,
    }

# Reuse the same sample users, regions and workshops across the tests.
class HeritageTestData(APITestCase):

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user("owner", password="pass12345!")
        cls.other = User.objects.create_user("other", password="pass12345!")
        cls.staff = User.objects.create_user(
            "staff", password="pass12345!", is_staff=True
        )

        cls.region_a = CulturalRegion.objects.create(
            name="Region A", region_type="Test",
            boundary=MultiPolygon(square(-6.272, 53.343, -6.258, 53.347)),
        )
        cls.region_b = CulturalRegion.objects.create(
            name="Region B", region_type="Test",
            boundary=MultiPolygon(square(-6.290, 53.337, -6.272, 53.343)),
        )

        cls.route = HeritageRoute.objects.create(
            name="Test Route", route_type="WALKING",
            path=LineString((-6.271, 53.3455), (-6.259, 53.3455), srid=4326),
        )

        cls.near = ArtisanLocation.objects.create(
            name="Near", artisan_name="A", craft_type="POTTERY",
            address="x", location=Point(-6.265, 53.3460, srid=4326),
            owner=cls.owner,
        )

        cls.liberties = ArtisanLocation.objects.create(
            name="Liberties", artisan_name="B", craft_type="WEAVING",
            address="x", location=Point(-6.280, 53.3410, srid=4326),
        )

        cls.far = ArtisanLocation.objects.create(
            name="Far", artisan_name="C", craft_type="OTHER",
            address="x", location=Point(-6.066, 53.387, srid=4326),
        )

class ModelTests(HeritageTestData):

    def test_region_is_detected_from_location(self):
        self.assertEqual(self.near.region, self.region_a)
        self.assertEqual(self.liberties.region, self.region_b)
        self.assertIsNone(self.far.region)

    def test_polygon_sent_to_api_is_stored_as_multipolygon(self):
        # Staff can send a simple Polygon; it is saved as a MultiPolygon.
        self.client.force_login(self.staff)
        body = {
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [[
                    [-6.45, 53.40], [-6.44, 53.40], [-6.44, 53.41],
                    [-6.45, 53.41], [-6.45, 53.40],
                ]],
            },
            "properties": {"name": "API Region", "region_type": "Test"},
        }
        response = self.client.post("/api/v1/regions/", body, format="json")
        self.assertEqual(response.status_code, 201, response.data)

        region = CulturalRegion.objects.get(name="API Region")
        self.assertEqual(region.boundary.geom_type, "MultiPolygon")

    def test_multipolygon_region_with_two_parts(self):
        # A region made of two separate squares: a workshop in the second
        # square must still be detected as inside the region.
        region = CulturalRegion.objects.create(
            name="Two Parts", region_type="Test",
            boundary=MultiPolygon(
                square(-6.40, 53.30, -6.39, 53.31),
                square(-6.38, 53.30, -6.37, 53.31),
                srid=4326,
            ),
        )
        artisan = ArtisanLocation.objects.create(
            name="Second Part Studio", artisan_name="Test Maker",
            address="Dublin", location=Point(-6.375, 53.305, srid=4326),
        )
        self.assertEqual(artisan.region, region)

    def test_route_length_is_calculated_in_km(self):

        self.assertIsNotNone(self.route.distance_km)
        self.assertAlmostEqual(float(self.route.distance_km), 0.80, delta=0.05)

# Check what visitors, owners and staff are allowed to change.
class PermissionTests(HeritageTestData):

    def test_anyone_can_read(self):
        for url in ("/api/v1/artisans/", "/api/v1/regions/",
                    "/api/v1/routes/"):
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_anonymous_cannot_create_artisan(self):
        response = self.client.post(
            "/api/v1/artisans/", artisan_feature(-6.26, 53.345),
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_logged_in_user_creates_artisan_and_becomes_owner(self):
        self.client.force_authenticate(self.other)
        response = self.client.post(
            "/api/v1/artisans/",
            artisan_feature(-6.262, 53.345, owner=self.staff.id),
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        created = ArtisanLocation.objects.get(id=response.data["id"])

        self.assertEqual(created.owner, self.other)
        self.assertEqual(created.region, self.region_a)

    def test_only_owner_can_edit(self):
        url = f"/api/v1/artisans/{self.near.id}/"
        body = {"properties": {"name": "Changed"}}

        self.client.force_authenticate(self.other)
        self.assertEqual(
            self.client.patch(url, body, format="json").status_code, 403
        )

        self.client.force_authenticate(self.owner)
        self.assertEqual(
            self.client.patch(url, body, format="json").status_code, 200
        )

    def test_edit_workshop_with_no_region_or_owner(self):
        # "Far" is outside every region and has no owner. Editing it used
        # to crash with a 500 error.
        self.client.force_authenticate(self.staff)
        response = self.client.patch(
            f"/api/v1/artisans/{self.far.id}/",
            {"properties": {"opening_hours": "10:00 - 16:00"}},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data["properties"]["region_name"])
        self.assertIsNone(response.data["properties"]["owner_username"])

    def test_staff_can_moderate_any_artisan(self):
        self.client.force_authenticate(self.staff)
        response = self.client.delete(f"/api/v1/artisans/{self.near.id}/")
        self.assertEqual(response.status_code, 204)

    def test_only_staff_can_change_regions_and_routes(self):
        url = f"/api/v1/routes/{self.route.id}/"

        self.assertEqual(self.client.delete(url).status_code, 403)

        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.delete(url).status_code, 403)

        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.delete(url).status_code, 204)

class ValidationTests(HeritageTestData):

    def assert_bad_request(self, url):
        response = self.client.get(url)
        self.assertEqual(response.status_code, 400, url)
        # Check the error uses the shared error shape.
        self.assertEqual(response.data["error"]["status"], 400)
        self.assertIsNotNone(response.data["error"]["details"])

    def test_radius_query_rejects_bad_parameters(self):
        base = "/api/v1/artisans/nearby/"
        self.assert_bad_request(base)
        self.assert_bad_request(base + "?lat=abc&lng=-6.26&radius_km=1")
        self.assert_bad_request(base + "?lat=999&lng=-6.26&radius_km=1")
        self.assert_bad_request(base + "?lat=53.3&lng=-6.26&radius_km=0")
        self.assert_bad_request(base + "?lat=53.3&lng=-6.26&radius_km=500")

    def test_region_routes_unknown_region_returns_404(self):
        # The region id is part of the URL, so a bad id is a missing page.
        for bad_id in ("abc", "99999"):
            response = self.client.get(f"/api/v1/regions/{bad_id}/routes/")
            self.assertEqual(response.status_code, 404, bad_id)

    def test_buffer_rejects_bad_distance(self):
        url = f"/api/v1/routes/{self.route.id}/artisans-nearby/"
        self.assert_bad_request(url + "?distance_m=5")
        self.assert_bad_request(url + "?distance_m=99999")

    def test_artisan_outside_ireland_is_rejected(self):
        self.client.force_authenticate(self.owner)
        response = self.client.post(
            "/api/v1/artisans/", artisan_feature(2.35, 48.85),
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_artisan_with_bad_phone_or_blank_name_is_rejected(self):
        self.client.force_authenticate(self.owner)
        for bad in ({"phone": "call me"}, {"name": "   "}):
            response = self.client.post(
                "/api/v1/artisans/",
                artisan_feature(-6.262, 53.345, **bad), format="json",
            )
            self.assertEqual(response.status_code, 400, bad)

    def test_artisan_must_be_inside_chosen_region(self):
        self.client.force_authenticate(self.owner)
        response = self.client.post(
            "/api/v1/artisans/",
            artisan_feature(-6.262, 53.345, region=self.region_b.id),
            format="json",
        )
        self.assertEqual(response.status_code, 400)

# Bad input should return an error response rather than crash the API.
class RobustnessTests(HeritageTestData):

    def post_artisan(self, body, **kwargs):
        self.client.force_authenticate(self.owner)
        return self.client.post("/api/v1/artisans/", body, **kwargs)

    def test_wrong_geometry_type_is_rejected(self):
        body = artisan_feature(-6.26, 53.345)
        body["geometry"] = {
            "type": "LineString",
            "coordinates": [[-6.26, 53.345], [-6.25, 53.346]],
        }
        response = self.post_artisan(body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("location", str(response.data))

    def test_missing_geometry_is_rejected(self):
        body = artisan_feature(-6.26, 53.345)
        del body["geometry"]
        self.assertEqual(self.post_artisan(body, format="json").status_code, 400)

    def test_garbage_coordinates_are_rejected(self):
        body = artisan_feature(-6.26, 53.345)
        body["geometry"] = {"type": "Point", "coordinates": ["abc", None]}
        self.assertEqual(self.post_artisan(body, format="json").status_code, 400)

    def test_swapped_lat_lng_is_rejected(self):

        response = self.post_artisan(
            artisan_feature(53.345, -6.26), format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_broken_json_returns_400_not_500(self):
        response = self.post_artisan(
            '{"type": "Feature", "geometry": ',
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_self_intersecting_region_is_rejected(self):
        self.client.force_authenticate(self.staff)
        bow_tie = {
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [[
                    [-6.27, 53.34], [-6.25, 53.36], [-6.25, 53.34],
                    [-6.27, 53.36], [-6.27, 53.34],
                ]],
            },
            "properties": {"name": "Bow tie", "region_type": "Test"},
        }
        response = self.client.post(
            "/api/v1/regions/", bow_tie, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Invalid geometry", str(response.data))

    def test_route_must_be_a_line_with_two_points(self):
        self.client.force_authenticate(self.staff)
        body = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-6.26, 53.345]},
            "properties": {"name": "Not a line", "route_type": "WALKING"},
        }
        response = self.client.post(
            "/api/v1/routes/", body, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_staff_can_create_valid_route_and_length_is_calculated(self):
        self.client.force_authenticate(self.staff)
        body = {
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": [[-6.271, 53.344], [-6.259, 53.344]],
            },
            "properties": {"name": "New route", "route_type": "CRAFT"},
        }
        response = self.client.post(
            "/api/v1/routes/", body, format="json"
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertAlmostEqual(
            float(response.data["properties"]["distance_km"]), 0.80,
            delta=0.05,
        )

    def test_radius_query_with_no_results_returns_empty_list(self):

        response = self.client.get(
            "/api/v1/artisans/nearby/?lat=50&lng=-20&radius_km=5"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 0)

    def test_nearest_with_no_artisans_returns_404(self):
        ArtisanLocation.objects.all().delete()
        response = self.client.get(
            "/api/v1/artisans/nearest/?lat=53.35&lng=-6.26"
        )
        self.assertEqual(response.status_code, 404)

# Check which workshops and routes each spatial search returns.
class SpatialQueryTests(HeritageTestData):

    @staticmethod
    def names(features):
        return [f["properties"]["name"] for f in features]

    def test_1_within_radius(self):
        response = self.client.get(
            "/api/v1/artisans/nearby/"
            "?lat=53.3460&lng=-6.265&radius_km=2"
        )
        self.assertEqual(response.status_code, 200)
        names = self.names(response.data["features"])
        self.assertEqual(names, ["Near", "Liberties"])
        self.assertNotIn("Far", names)

    def test_1b_radius_combined_with_craft_filter(self):
        response = self.client.get(
            "/api/v1/artisans/nearby/"
            "?lat=53.3460&lng=-6.265&radius_km=2&craft_type=WEAVING"
        )
        self.assertEqual(
            self.names(response.data["features"]), ["Liberties"]
        )

    def test_2b_nearest_combined_with_craft_filter(self):
        response = self.client.get(
            "/api/v1/artisans/nearest/"
            "?lat=53.3460&lng=-6.265&craft_type=WEAVING"
        )
        self.assertEqual(
            response.data["features"][0]["properties"]["name"], "Liberties"
        )

    def test_2_nearest(self):
        response = self.client.get(
            "/api/v1/artisans/nearest/?lat=53.387&lng=-6.07"
        )
        self.assertEqual(response.status_code, 200)
        nearest = response.data["features"][0]
        self.assertEqual(nearest["properties"]["name"], "Far")
        self.assertLess(nearest["properties"]["distance_km"], 1)

    def test_3_containment(self):
        response = self.client.get(
            f"/api/v1/regions/{self.region_b.id}/artisans/"
        )
        self.assertEqual(
            self.names(response.data["features"]), ["Liberties"]
        )

    def test_4_intersection(self):
        url = "/api/v1/regions/{}/routes/"
        self.assertEqual(self.client.get(url.format(self.region_a.id))
                         .data["count"], 1)
        self.assertEqual(self.client.get(url.format(self.region_b.id))
                         .data["count"], 0)

    def test_5_buffer_along_route(self):
        url = f"/api/v1/routes/{self.route.id}/artisans-nearby/"

        narrow = self.client.get(url + "?distance_m=200").data
        self.assertEqual(self.names(narrow["features"]), ["Near"])
        self.assertEqual(narrow["query"]["search_area"]["type"], "Polygon")
        self.assertLess(
            narrow["features"][0]["properties"]["distance_to_route_m"], 200,
        )

        wide = self.client.get(url + "?distance_m=1000").data
        self.assertEqual(
            self.names(wide["features"]), ["Near", "Liberties"]
        )

class PageTests(TestCase):

    def test_health_check_reports_ready(self):
        response = self.client.get("/health/ready/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ready"})

    def test_home_redirects_to_map(self):
        response = self.client.get("/")
        self.assertRedirects(response, "/heritage/", fetch_redirect_response=False)

    def test_map_page_loads_leaflet(self):
        response = self.client.get("/heritage/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "leaflet")
        self.assertContains(response, 'id="map"')

    def test_craft_trail_page_loads(self):
        # The stops are read from the link by craft_trail.js.
        response = self.client.get("/heritage/trail/?stops=1,2,3")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'id="trailMap"')
        self.assertContains(response, "/static/js/craft_trail")

    def test_map_page_links_to_craft_trail(self):
        response = self.client.get("/heritage/")
        self.assertContains(response, 'href="/heritage/trail/"')

# Token login used by the mobile (Cordova) app.
class TokenLoginTests(HeritageTestData):

    def login(self, password="pass12345!"):
        return self.client.post(
            "/api/v1/auth/token/",
            {"username": "other", "password": password},
            format="json",
        )

    def test_login_returns_token(self):
        response = self.login()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["username"], "other")
        self.assertTrue(Token.objects.filter(
            user=self.other, key=response.data["token"]).exists())

    def test_wrong_password_returns_error_and_no_token(self):
        response = self.login(password="wrong")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error"]["status"], 400)
        self.assertFalse(Token.objects.filter(user=self.other).exists())

    def test_token_can_add_artisan_and_check_user(self):
        token = self.login().data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")

        me = self.client.get("/api/v1/auth/me/")
        self.assertEqual(me.data["username"], "other")

        response = self.client.post(
            "/api/v1/artisans/", artisan_feature(-6.262, 53.345),
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        created = ArtisanLocation.objects.get(id=response.data["id"])
        self.assertEqual(created.owner, self.other)

    def test_logout_deletes_token(self):
        token = self.login().data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")

        self.assertEqual(self.client.post("/api/v1/auth/logout/").status_code, 204)
        self.assertFalse(Token.objects.filter(key=token).exists())
        # The old token no longer works.
        self.assertEqual(self.client.get("/api/v1/auth/me/").status_code, 401)

    @override_settings(CORS_ALLOWED_ORIGINS=["https://localhost"])
    def test_api_allows_the_mobile_app_origin(self):
        response = self.client.get(
            "/api/v1/artisans/", HTTP_ORIGIN="https://localhost"
        )
        self.assertEqual(
            response["Access-Control-Allow-Origin"], "https://localhost"
        )

# PWA files: the manifest makes the app installable, the service worker
# makes it work offline. Both are served from the site root.
class PwaTests(TestCase):

    def test_manifest_has_name_icons_and_start_url(self):
        response = self.client.get("/manifest.webmanifest")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/manifest+json")

        manifest = json.loads(response.content)
        self.assertEqual(manifest["name"], "HeritageConnect")
        self.assertEqual(manifest["start_url"], "/heritage/")
        self.assertEqual(manifest["display"], "standalone")
        sizes = {icon["sizes"] for icon in manifest["icons"]}
        self.assertIn("192x192", sizes)
        self.assertIn("512x512", sizes)

    def test_service_worker_is_served_as_javascript_from_root(self):
        response = self.client.get("/sw.js")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/javascript")
        self.assertContains(response, "addEventListener(\"fetch\"")
        # The real static file names are written into the file.
        self.assertContains(response, "/static/js/map/setup")
        self.assertContains(response, "/static/js/map/pwa")

    def test_map_page_links_manifest(self):
        response = self.client.get("/heritage/")
        self.assertContains(response, 'rel="manifest"')
        self.assertContains(response, 'id="offlineBanner"')

# Check the page_size option used by the map.
class PaginationTests(HeritageTestData):

    def test_page_size_can_be_raised_but_has_a_maximum(self):
        response = self.client.get("/api/v1/artisans/?page_size=1")
        self.assertEqual(len(response.data["results"]["features"]), 1)
        self.assertIsNotNone(response.data["next"])

        response = self.client.get("/api/v1/artisans/?page_size=100000")
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data["next"])

# Check every kind of error comes back in the same shape.
class ErrorFormatTests(HeritageTestData):

    def assert_error_shape(self, response, expected_status):
        self.assertEqual(response.status_code, expected_status)
        self.assertEqual(
            set(response.data["error"]), {"status", "message", "details"}
        )
        self.assertEqual(response.data["error"]["status"], expected_status)

    def test_bad_parameter_returns_400(self):
        response = self.client.get(
            "/api/v1/artisans/nearby/?lat=abc&lng=-6.26&radius_km=1"
        )
        self.assert_error_shape(response, 400)
        self.assertIn("lat", response.data["error"]["details"])

    def test_missing_region_returns_404(self):
        response = self.client.get("/api/v1/regions/999999/")
        self.assert_error_shape(response, 404)

    def test_logged_out_create_returns_403(self):
        self.client.logout()
        response = self.client.post("/api/v1/artisans/", {}, format="json")
        self.assert_error_shape(response, 403)

    def test_unexpected_error_returns_safe_500(self):
        # Pretend the database query crashes and check the real error is hidden.
        with mock.patch(
            "heritage.views.ArtisanLocationViewSet.get_queryset",
            side_effect=RuntimeError("secret internal detail"),
        ), self.assertLogs("heritage.exceptions", level="ERROR"):
            response = self.client.get("/api/v1/artisans/")

        self.assert_error_shape(response, 500)
        self.assertNotIn("secret internal detail", response.content.decode())

# A fake Overpass answer, so the tests never need the internet.
FAKE_OVERPASS = {
    "elements": [
        {"type": "node", "id": 1, "lat": 53.3450, "lon": -6.2650,
         "tags": {"name": "Test Museum", "tourism": "museum"}},
        # Ways (buildings) come with a "center" instead of lat/lon.
        {"type": "way", "id": 2, "center": {"lat": 53.3460, "lon": -6.2650},
         "tags": {"name": "Test Castle", "historic": "castle"}},
        # About 1.7 km north: outside 500 m, inside 2 km.
        {"type": "node", "id": 3, "lat": 53.3600, "lon": -6.2650,
         "tags": {"name": "Far Monument", "historic": "monument"}},
        # No name: skipped.
        {"type": "node", "id": 4, "lat": 53.3451, "lon": -6.2651,
         "tags": {"historic": "memorial"}},
    ]
}

def fake_overpass_response():
    response = mock.Mock()
    response.json.return_value = FAKE_OVERPASS
    response.raise_for_status.return_value = None
    return response

NEARBY_URL = "/api/v1/heritage-sites/nearby/?lat=53.3450&lng=-6.2650"

# "Heritage nearby": OpenStreetMap places saved in PostGIS (Overpass mocked).
@mock.patch("heritage.overpass.requests.post")
class HeritageSiteTests(APITestCase):

    def setUp(self):
        # Start every test with an empty rate-limit counter.
        cache.clear()

    def test_nearby_downloads_saves_and_sorts_by_distance(self, post):
        post.return_value = fake_overpass_response()

        response = self.client.get(NEARBY_URL + "&radius_m=500")

        self.assertEqual(response.status_code, 200)
        names = [f["properties"]["name"] for f in response.data["features"]]
        self.assertEqual(names, ["Test Museum", "Test Castle"])
        self.assertEqual(response.data["features"][0]["properties"]["distance_m"], 0)
        self.assertEqual(response.data["query"]["data"], "downloaded")

        # 3 named places saved, plus the area that was downloaded.
        self.assertEqual(HeritageSite.objects.count(), 3)
        self.assertEqual(HeritageSiteArea.objects.count(), 1)
        self.assertEqual(post.call_count, 1)

    def test_second_search_uses_the_saved_area(self, post):
        post.return_value = fake_overpass_response()

        self.client.get(NEARBY_URL + "&radius_m=500")
        response = self.client.get(NEARBY_URL + "&radius_m=2000")

        # Overpass was only asked once; the bigger search finds all three.
        self.assertEqual(post.call_count, 1)
        self.assertEqual(response.data["query"]["data"], "saved")
        self.assertEqual(response.data["count"], 3)

    def test_overpass_down_still_returns_saved_places(self, post):
        post.side_effect = requests.ConnectionError("Overpass is down")
        HeritageSite.objects.create(
            osm_type="node", osm_id=99, name="Saved Gallery",
            category="GALLERY", location=Point(-6.2650, 53.3452, srid=4326),
        )

        response = self.client.get(NEARBY_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["query"]["data"], "unavailable")
        self.assertEqual(response.data["features"][0]["properties"]["name"], "Saved Gallery")
        # The failed area is not remembered, so it is tried again next time.
        self.assertEqual(HeritageSiteArea.objects.count(), 0)

    def test_radius_too_big_returns_400(self, post):
        response = self.client.get(NEARBY_URL + "&radius_m=5000")

        self.assertEqual(response.status_code, 400)
        self.assertIn("radius_m", response.data["error"]["details"])
        post.assert_not_called()

    def test_list_can_be_limited_to_the_map_view(self, post):
        HeritageSite.objects.create(
            osm_type="node", osm_id=1, name="Inside", category="MUSEUM",
            location=Point(-6.2650, 53.3450, srid=4326),
        )
        HeritageSite.objects.create(
            osm_type="node", osm_id=2, name="Outside", category="MUSEUM",
            location=Point(-6.2000, 53.3000, srid=4326),
        )

        response = self.client.get(
            "/api/v1/heritage-sites/?in_bbox=-6.27,53.34,-6.26,53.35"
        )

        names = [f["properties"]["name"] for f in response.data["results"]["features"]]
        self.assertEqual(names, ["Inside"])
        post.assert_not_called()

    def test_heritage_sites_are_read_only(self, post):
        response = self.client.post("/api/v1/heritage-sites/", {}, format="json")
        self.assertEqual(response.status_code, 405)

    def test_load_command_saves_dublin_places(self, post):
        post.return_value = fake_overpass_response()

        with mock.patch("heritage.management.commands.load_heritage_sites.time.sleep"):
            call_command("load_heritage_sites", stdout=mock.Mock())
            tiles = post.call_count
            call_command("load_heritage_sites", "--if-empty", stdout=mock.Mock())

        # Dublin is split into tiles, each one remembered as an area.
        self.assertGreater(tiles, 1)
        self.assertEqual(HeritageSiteArea.objects.count(), tiles)
        # The same places in several tiles are saved only once.
        self.assertEqual(HeritageSite.objects.count(), 3)
        # --if-empty skipped the second download.
        self.assertEqual(post.call_count, tiles)

    def test_second_run_only_downloads_missing_tiles(self, post):
        post.return_value = fake_overpass_response()

        with mock.patch("heritage.management.commands.load_heritage_sites.time.sleep"):
            call_command("load_heritage_sites", stdout=mock.Mock())
            tiles = post.call_count
            # Forget one tile, as if it had failed the first time.
            HeritageSiteArea.objects.order_by("id").first().delete()
            call_command("load_heritage_sites", stdout=mock.Mock())

        self.assertEqual(post.call_count, tiles + 1)

    def test_runtime_error_remark_counts_as_a_failure(self, post):
        # "200 OK" but cut off by the server: try the next server.
        cut_off = mock.Mock()
        cut_off.raise_for_status.return_value = None
        cut_off.json.return_value = {
            "elements": [], "remark": "runtime error: Query timed out",
        }
        post.side_effect = [cut_off, fake_overpass_response()]

        response = self.client.get(NEARBY_URL)

        self.assertEqual(post.call_count, 2)
        self.assertEqual(response.data["count"], 2)

    def test_busy_server_falls_back_to_the_next_one(self, post):
        busy = mock.Mock()
        busy.raise_for_status.side_effect = requests.HTTPError("502 Bad Gateway")
        post.side_effect = [busy, fake_overpass_response()]

        response = self.client.get(NEARBY_URL)

        self.assertEqual(response.data["query"]["data"], "downloaded")
        self.assertEqual(post.call_count, 2)
        self.assertEqual(response.data["count"], 2)

    def test_categories_from_openstreetmap_tags(self, post):
        sites = parse_elements([
            {"type": "way", "id": 5, "center": {"lat": 53.3, "lon": -6.2},
             "tags": {"name": "Old House Museum", "historic": "building",
                      "tourism": "museum"}},
            {"type": "node", "id": 6, "lat": 53.3, "lon": -6.2,
             "tags": {"name": "Old Abbey", "historic": "abbey"}},
        ])
        # A historic building used as a museum counts as a museum.
        self.assertEqual([s.category for s in sites], ["MUSEUM", "CHURCH"])
        post.assert_not_called()

# A fake OSRM answer: a short walking route with 3 points.
FAKE_OSRM = {
    "code": "Ok",
    "routes": [{
        "geometry": {
            "type": "LineString",
            "coordinates": [[-6.2660, 53.3455], [-6.2655, 53.3458], [-6.2650, 53.3460]],
        },
        "distance": 150.4,
        "duration": 125.0,
    }],
}

# Walking directions to a workshop (OSRM mocked, never the real internet).
@mock.patch("heritage.routing.requests.get")
class DirectionsTests(HeritageTestData):

    def setUp(self):
        # Empty cache and rate-limit counters for every test.
        cache.clear()

    def url(self, artisan, lat=53.3455, lng=-6.2660):
        return f"/api/v1/artisans/{artisan.id}/directions/?lat={lat}&lng={lng}"

    def test_returns_walking_route_as_geojson(self, get):
        get.return_value = mock.Mock(json=mock.Mock(return_value=FAKE_OSRM))

        response = self.client.get(self.url(self.near))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["geometry"]["type"], "LineString")
        self.assertEqual(len(response.data["geometry"]["coordinates"]), 3)
        self.assertEqual(response.data["properties"]["distance_m"], 150)
        self.assertEqual(response.data["properties"]["duration_min"], 2)
        self.assertFalse(response.data["properties"]["straight_line"])

    def test_same_trip_is_cached(self, get):
        get.return_value = mock.Mock(json=mock.Mock(return_value=FAKE_OSRM))

        self.client.get(self.url(self.near))
        self.client.get(self.url(self.near))

        self.assertEqual(get.call_count, 1)

    def test_osrm_down_gives_straight_line_from_postgis(self, get):
        get.side_effect = requests.ConnectionError("OSRM is down")

        response = self.client.get(self.url(self.near))

        self.assertEqual(response.status_code, 200)
        properties = response.data["properties"]
        self.assertTrue(properties["straight_line"])
        self.assertEqual(len(response.data["geometry"]["coordinates"]), 2)
        # About 100 m between the two points.
        self.assertTrue(80 < properties["distance_m"] < 130, properties)

    def test_too_far_to_walk_returns_400(self, get):
        # From Cork to Dublin.
        response = self.client.get(self.url(self.near, lat=51.8985, lng=-8.4756))

        self.assertEqual(response.status_code, 400)
        get.assert_not_called()

    def test_missing_artisan_returns_404(self, get):
        response = self.client.get("/api/v1/artisans/999999/directions/?lat=53.3&lng=-6.2")
        self.assertEqual(response.status_code, 404)

# Spatial analytics: region statistics and the heritage score.
class AnalyticsTests(HeritageTestData):

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        # One place next to "Near" (in Region A) and one far away.
        HeritageSite.objects.create(
            osm_type="node", osm_id=1, name="Close Museum", category="MUSEUM",
            location=Point(-6.2652, 53.3461, srid=4326),
        )
        HeritageSite.objects.create(
            osm_type="node", osm_id=2, name="Far Castle", category="CASTLE",
            location=Point(-6.10, 53.40, srid=4326),
        )
        # A diagonal route fully inside Region B (about 1.03 km long).
        # Diagonal on purpose: the GEOS 3.9 library in the postgis:16-3.4
        # Docker image returns an empty ST_Intersection for a perfectly
        # horizontal test line inside a rectangle (real routes are fine).
        HeritageRoute.objects.create(
            name="Diagonal Route", route_type="WALKING",
            path=LineString((-6.288, 53.338), (-6.274, 53.342), srid=4326),
        )

    def test_artisans_have_heritage_score(self):
        response = self.client.get("/api/v1/artisans/?page_size=100")
        scores = {
            f["properties"]["name"]: f["properties"]["heritage_nearby"]
            for f in response.data["results"]["features"]
        }
        self.assertEqual(scores["Near"], 1)
        self.assertEqual(scores["Far"], 0)

    def test_region_stats_from_postgis(self):
        response = self.client.get("/api/v1/regions/stats/")

        self.assertEqual(response.status_code, 200)
        stats = {r["name"]: r for r in response.data["results"]}
        region_a = stats["Region A"]

        # Region A is about 0.93 km wide and 0.44 km high.
        self.assertTrue(0.3 < region_a["area_km2"] < 0.5, region_a)
        self.assertEqual(region_a["artisans"], 1)
        self.assertEqual(region_a["heritage_sites"], 1)
        self.assertEqual(region_a["top_craft"], "POTTERY")
        region_b = stats["Region B"]
        self.assertEqual(region_b["heritage_sites"], 0)
        # ST_Intersection + ST_Length: the diagonal route is about 1.03 km.
        self.assertTrue(1.0 < region_b["route_km"] < 1.1, region_b)

# The extra sample makers can be added to a database that already has data.
class AddMoreArtisansTests(HeritageTestData):

    def test_adds_once_and_keeps_existing_data(self):
        before = ArtisanLocation.objects.count()

        call_command("add_more_artisans", stdout=mock.Mock())
        after_first = ArtisanLocation.objects.count()
        call_command("add_more_artisans", stdout=mock.Mock())

        # 14 new makers the first time, none the second time.
        self.assertEqual(after_first, before + 14)
        self.assertEqual(ArtisanLocation.objects.count(), after_first)
        # The existing test workshops are still there.
        self.assertTrue(ArtisanLocation.objects.filter(name="Near").exists())
        # New makers in Ireland, with no owner.
        howth = ArtisanLocation.objects.get(name="Howth Harbour Pottery")
        self.assertIsNone(howth.owner)
        self.assertAlmostEqual(howth.location.y, 53.3887, places=3)

# A fake OSRM answer for a trail: one leg per stop.
def fake_trail_response(legs):
    response = mock.Mock()
    response.raise_for_status.return_value = None
    response.json.return_value = {
        "code": "Ok",
        "routes": [{
            "geometry": {"type": "LineString", "coordinates": [[-6.26, 53.34], [-6.27, 53.35]]},
            "distance": sum(legs),
            "duration": sum(legs) / 1.3,
            "legs": [{"distance": d, "duration": d / 1.3} for d in legs],
        }],
    }
    return response

# Craft trail: several makers in one walking route (OSRM mocked).
@mock.patch("heritage.routing.requests.get")
class CraftTrailTests(HeritageTestData):

    def setUp(self):
        cache.clear()
        # Three makers in a line going east from the start point.
        self.start = (53.3450, -6.2700)
        self.a = ArtisanLocation.objects.create(
            name="Stop A", artisan_name="A", craft_type="POTTERY", address="x",
            location=Point(-6.2680, 53.3450, srid=4326))
        self.b = ArtisanLocation.objects.create(
            name="Stop B", artisan_name="B", craft_type="WEAVING", address="x",
            location=Point(-6.2620, 53.3450, srid=4326))
        self.c = ArtisanLocation.objects.create(
            name="Stop C", artisan_name="C", craft_type="LEATHER", address="x",
            location=Point(-6.2560, 53.3450, srid=4326))

    def url(self, ids, start=True):
        url = "/api/v1/artisans/trail/?ids=" + ",".join(str(i) for i in ids)
        if start:
            url += f"&lat={self.start[0]}&lng={self.start[1]}"
        return url

    def test_orders_stops_nearest_first(self, get):
        get.return_value = fake_trail_response([130, 400, 400])

        # Chosen in a mixed-up order: C, A, B.
        response = self.client.get(self.url([self.c.id, self.a.id, self.b.id]))

        self.assertEqual(response.status_code, 200)
        stops = response.data["properties"]["stops"]
        self.assertEqual([s["name"] for s in stops], ["Stop A", "Stop B", "Stop C"])
        self.assertEqual([s["order"] for s in stops], [1, 2, 3])
        # The trail page shows the maker and address on each stop card.
        self.assertEqual(stops[0]["artisan_name"], "A")
        self.assertEqual(stops[0]["address"], "x")
        self.assertEqual(response.data["properties"]["distance_m"], 930)
        self.assertFalse(response.data["properties"]["straight_line"])
        # OSRM gets the start point and then the stops in that order.
        url = get.call_args[0][0]
        self.assertIn("-6.27000,53.34500;-6.26800,53.34500;-6.26200,53.34500;-6.25600,53.34500", url)

    def test_without_start_point_picks_shortest_order(self, get):
        get.return_value = fake_trail_response([400, 400])

        # Picked B first. The old rule (start at the first maker picked,
        # then nearest next) walked B -> A -> C = 1200 m. The best order
        # keeps B in the middle: A -> B -> C = 800 m.
        response = self.client.get(self.url([self.b.id, self.a.id, self.c.id], start=False))

        stops = response.data["properties"]["stops"]
        self.assertEqual([s["name"] for s in stops], ["Stop A", "Stop B", "Stop C"])

    def test_without_start_point_starts_at_an_end_of_the_line(self, get):
        get.return_value = fake_trail_response([400, 400])

        response = self.client.get(self.url([self.c.id, self.a.id, self.b.id], start=False))

        stops = response.data["properties"]["stops"]
        self.assertEqual([s["name"] for s in stops], ["Stop C", "Stop B", "Stop A"])
        self.assertEqual(stops[0]["leg_distance_m"], 0)

    def test_osrm_down_uses_straight_lines_from_postgis(self, get):
        get.side_effect = requests.ConnectionError("OSRM is down")

        response = self.client.get(self.url([self.a.id, self.b.id]))

        properties = response.data["properties"]
        self.assertTrue(properties["straight_line"])
        # Start -> A is about 130 m, A -> B about 400 m.
        self.assertTrue(480 < properties["distance_m"] < 580, properties)
        self.assertEqual(len(response.data["geometry"]["coordinates"]), 3)

    def test_needs_between_two_and_six_makers(self, get):
        self.assertEqual(self.client.get(self.url([self.a.id])).status_code, 400)
        many = [self.a.id, self.b.id, self.c.id, self.near.id, self.liberties.id, self.far.id, 999]
        self.assertEqual(self.client.get(self.url(many)).status_code, 400)
        self.assertEqual(self.client.get("/api/v1/artisans/trail/?ids=a,b").status_code, 400)
        get.assert_not_called()

    def test_unknown_maker_returns_404(self, get):
        self.assertEqual(self.client.get(self.url([self.a.id, 999999])).status_code, 404)



# "My trails": saved craft trails for logged-in users.
class SavedTrailTests(HeritageTestData):

    def new_trail(self, **extra):
        data = {"name": "Saturday walk", "artisans": [self.near.id, self.liberties.id]}
        data.update(extra)
        return self.client.post("/api/v1/trails/", data, format="json")

    def test_must_be_logged_in(self):
        self.assertIn(self.client.get("/api/v1/trails/").status_code, (401, 403))
        self.assertIn(self.new_trail().status_code, (401, 403))

    def test_save_and_list_own_trail(self):
        self.client.force_authenticate(self.owner)

        response = self.new_trail(start_lat=53.3438, start_lng=-6.2675)

        self.assertEqual(response.status_code, 201, response.data)
        trail = SavedTrail.objects.get()
        self.assertEqual(trail.owner, self.owner)
        self.assertAlmostEqual(trail.start.y, 53.3438)

        listed = self.client.get("/api/v1/trails/").data["results"]
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["start_point"], [53.3438, -6.2675])
        self.assertEqual(len(listed[0]["stop_names"]), 2)

    def test_users_only_see_their_own_trails(self):
        self.client.force_authenticate(self.owner)
        trail_id = self.new_trail().data["id"]

        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get("/api/v1/trails/").data["count"], 0)
        self.assertEqual(self.client.delete(f"/api/v1/trails/{trail_id}/").status_code, 404)
        self.assertTrue(SavedTrail.objects.filter(id=trail_id).exists())

    def test_owner_can_delete(self):
        self.client.force_authenticate(self.owner)
        trail_id = self.new_trail().data["id"]

        self.assertEqual(self.client.delete(f"/api/v1/trails/{trail_id}/").status_code, 204)
        self.assertFalse(SavedTrail.objects.exists())

    def test_needs_two_to_six_makers_and_a_name(self):
        self.client.force_authenticate(self.owner)

        self.assertEqual(self.new_trail(artisans=[self.near.id]).status_code, 400)
        self.assertEqual(self.new_trail(name="   ").status_code, 400)
        self.assertEqual(self.new_trail(start_lat=53.34).status_code, 400)
