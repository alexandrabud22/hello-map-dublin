# Database Schema – HeritageConnect

HeritageConnect stores its data in **PostgreSQL 16 with the PostGIS 3.4 extension**.
The schema is defined by Django models in [`heritage/models.py`](../heritage/models.py)
and created by the migrations in [`heritage/migrations/`](../heritage/migrations/).

![Entity relationship diagram](database-schema.png)

*Diagram source: [`diagrams/database-schema.mmd`](diagrams/database-schema.mmd)*

---

## 1. Spatial design at a glance

| Table | Geometry column | PostGIS type | SRID | What it represents |
|---|---|---|---|---|
| `heritage_culturalregion` | `boundary` | `MultiPolygon` | 4326 | A cultural area, e.g. *The Liberties* (can have several parts) |
| `heritage_artisanlocation` | `location` | `Point` | 4326 | One maker / workshop |
| `heritage_heritageroute` | `path` | `LineString` | 4326 | A walking or craft route |
| `heritage_heritagesite` | `location` | `Point` | 4326 | A heritage place from OpenStreetMap (museum, monument, castle…) |
| `heritage_heritagesitearea` | `area` | `Polygon` | 4326 | An area already downloaded from the Overpass API (our cache) |
| `heritage_savedtrail` | `start` | `Point` (optional) | 4326 | A craft trail saved by a user ("My trails") |

**Why SRID 4326 (WGS84 longitude/latitude)?** It is the coordinate system used by GPS,
GeoJSON and Leaflet, so data can go from the database to the map without conversion.

**Why EPSG:2157 (Irish Transverse Mercator) as well?** Degrees are not a distance. When the
app needs an accurate length in metres (route length), the geometry is projected to
EPSG:2157, which is the official metric projection for Ireland. Distances and areas that
cover any part of the map are measured on the **geography** type instead (metres on the
real shape of the Earth), for example `ST_DWithin(location::geography, …)`.

---

## 2. Tables

### `heritage_culturalregion` – multipolygons

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | bigint | no | Primary key |
| `name` | varchar(150) | no | Must not be blank (API validation) |
| `region_type` | varchar(100) | no | e.g. "Historic Quarter" |
| `description` | text | yes (blank) | |
| `boundary` | geometry(MultiPolygon, 4326) | no | **GiST spatial index**; must be a valid shape (API validation). A single polygon sent to the API is stored as a MultiPolygon with one part |
| `created_at` / `updated_at` | timestamptz | no | Set automatically |

### `heritage_artisanlocation` – points

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | bigint | no | Primary key |
| `owner_id` | integer → `auth_user.id` | yes | User who created it. `on_delete=SET_NULL` (kept if the user is deleted). B-tree index |
| `region_id` | bigint → `heritage_culturalregion.id` | yes | `on_delete=SET_NULL`. B-tree index. **Filled automatically** with the region that contains the point |
| `name` | varchar(150) | no | Workshop name |
| `artisan_name` | varchar(150) | no | Maker's name |
| `craft_type` | varchar(50) | no | One of: POTTERY, WEAVING, WOODCARVING, TEXTILES, JEWELLERY, LEATHER, PAINTING, OTHER. B-tree index (`artisan_craft_type_idx`) |
| `description` | text | blank | |
| `address` | varchar(255) | no | |
| `location` | geometry(Point, 4326) | no | **GiST spatial index**; must be inside Ireland (API validation) |
| `phone` | varchar(50) | blank | Digits, spaces, `+ - ( )` only (API validation) |
| `website` | varchar(200) | blank | Must be a valid URL |
| `opening_hours` | varchar(255) | blank | |
| `created_at` / `updated_at` | timestamptz | no | Set automatically |

### `heritage_heritageroute` – lines

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | bigint | no | Primary key |
| `name` | varchar(150) | no | |
| `route_type` | varchar(50) | no | One of: WALKING, CRAFT, CULTURAL, CYCLING, OTHER. B-tree index (`route_type_idx`) |
| `description` | text | blank | |
| `path` | geometry(LineString, 4326) | no | **GiST spatial index**; at least 2 points |
| `distance_km` | numeric(8,2) | yes | **Calculated automatically** from `path` (projected to EPSG:2157) |
| `created_at` / `updated_at` | timestamptz | no | Set automatically |

### `heritage_heritagesite` – OpenStreetMap heritage places (points)

Downloaded from the Overpass API by [`heritage/overpass.py`](../heritage/overpass.py) and
saved here, so every "Heritage nearby" search is a PostGIS query instead of a request to
Overpass.

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | bigint | no | Primary key |
| `osm_type` | varchar(10) | no | `node`, `way` or `relation` |
| `osm_id` | bigint | no | OpenStreetMap id. **Unique together with `osm_type`** (`unique_osm_element`), so a place downloaded twice is updated, not duplicated |
| `name` | varchar(200) | no | |
| `category` | varchar(20) | no | MUSEUM, GALLERY, MONUMENT, MEMORIAL, CASTLE, CHURCH, ARCHAEOLOGY, RUINS, BUILDING or OTHER. B-tree index (`heritage_site_category_idx`) |
| `location` | geometry(Point, 4326) | no | **GiST spatial index**. Buildings (ways/relations) are saved as their centre point |
| `website` | varchar(300) | blank | From OpenStreetMap |
| `wikipedia` | varchar(200) | blank | From OpenStreetMap |
| `updated_at` | timestamptz | no | Set automatically |

### `heritage_heritagesitearea` – downloaded areas (polygons)

Remembers which boxes of the map were already downloaded from Overpass. Before
downloading, the app checks with `ST_Contains` whether a saved area already covers the
search; areas older than 30 days are downloaded again.

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | bigint | no | Primary key |
| `area` | geometry(Polygon, 4326) | no | **GiST spatial index**. The box that was downloaded (around a search, or a 0.04° × 0.06° tile from `load_heritage_sites`) |
| `site_count` | integer | no | How many places were found in it |
| `fetched_at` | timestamptz | no | When it was downloaded |

### `heritage_savedtrail` – saved craft trails ("My trails")

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | bigint | no | Primary key |
| `owner_id` | integer → `auth_user.id` | no | `on_delete=CASCADE`: a user's trails are deleted with the account. Users can only see their own trails (API) |
| `name` | varchar(100) | no | Must not be blank (API validation) |
| `start` | geometry(Point, 4326) | yes | Optional start point ("Start from my location") |
| `created_at` | timestamptz | no | Set automatically. Newest first |

Only the makers and the start point are saved. The walking order and the route are
worked out again when the trail is opened, so they always use the current positions of
the workshops.

### `heritage_savedtrail_artisans` – link table (many-to-many)

Created by Django for `SavedTrail.artisans`. One row per maker in a trail (2 to 6 per
trail, checked by the API).

| Column | Type | Notes |
|---|---|---|
| `id` | bigint | Primary key |
| `savedtrail_id` | bigint → `heritage_savedtrail.id` | Deleted with the trail |
| `artisanlocation_id` | bigint → `heritage_artisanlocation.id` | If a workshop is deleted, it simply leaves the trail |

`auth_user` is Django's built-in user table (username, hashed password, `is_staff`, …).
`authtoken_token` (Django REST Framework) holds the login tokens used by the mobile app.

---

## 3. Relationships

| Relationship | Type | Rule |
|---|---|---|
| User → Artisans | one-to-many | A user can own many artisans. Only the owner (or staff) may edit/delete. |
| Region → Artisans | one-to-many | Stored as a foreign key **and** checked spatially: if a region is chosen, the point must lie inside its boundary. |
| User → Saved trails | one-to-many | Each trail belongs to one user; other users get "not found". |
| Saved trail ↔ Artisans | many-to-many | Through `heritage_savedtrail_artisans`. |
| Region ↔ Route | spatial only | No foreign key – the link is calculated with `ST_Intersects` when needed. |
| Artisan ↔ Heritage sites | spatial only | No foreign key – "heritage nearby" and the heritage score use `ST_DWithin` (500 m). |
| Heritage site ↔ Downloaded area | spatial only | No foreign key – `ST_Contains` checks whether an area was already downloaded. |

---

## 4. Indexes

| Index | Type | Why |
|---|---|---|
| `boundary`, `location` (artisans and heritage sites), `path`, `area` | **GiST** (created by GeoDjango, `spatial_index=True`) | Speeds up spatial filters such as `ST_Within`, `ST_Intersects`, `ST_Contains` and bounding-box checks |
| `(location::geography)`, `(path::geography)` | **GiST expression indexes** (migration `0003`) | Lets the metre-based queries `ST_DWithin(…::geography, …)` use an index |
| `craft_type`, `route_type`, `category` | B-tree (migrations `0004`, `0005`) | Fast filters by craft, route type and heritage category |
| `(osm_type, osm_id)` | Unique B-tree (`unique_osm_element`) | No duplicate OpenStreetMap places; used for "insert or update" when downloading |
| `owner_id`, `region_id`, `savedtrail_id`, `artisanlocation_id` | B-tree (created for every foreign key) | Fast joins and "artisans in region X" lookups |
| `id` | B-tree (primary key) | |

You can list the indexes and see the query plans:

```bash
docker compose exec web python manage.py explain_spatial_queries
```

Or list the indexes directly:

```bash
docker compose exec db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE tablename LIKE 'heritage_%' ORDER BY tablename;"
```

---

## 5. Spatial queries using this schema

| # | Feature | PostGIS functions | Endpoint |
|---|---|---|---|
| 1 | Proximity – artisans within *r* km | `ST_DWithin` (GiST pre-filter) + `ST_DistanceSphere` | `GET /api/v1/artisans/nearby/?lat=&lng=&radius_km=` |
| 2 | Nearest artisan | KNN `<->` (GiST-ordered) + `ST_DistanceSphere` | `GET /api/v1/artisans/nearest/?lat=&lng=` |
| 3 | Containment – artisans in a region | `ST_Within` | `GET /api/v1/regions/{id}/artisans/` |
| 4 | Intersection – routes crossing a region | `ST_Intersects` | `GET /api/v1/regions/{id}/routes/` |
| 5 | Buffer – artisans within *d* m of a route | `ST_Buffer`, `ST_DWithin`, `ST_Distance` (geography) | `GET /api/v1/routes/{id}/artisans-nearby/?distance_m=` |
| 6 | Heritage places near a point | `ST_DWithin` + `ST_Distance` (geography); `ST_Contains` on the download cache | `GET /api/v1/heritage-sites/nearby/?lat=&lng=&radius_m=` |
| 7 | Region statistics | `ST_Area` (geography), `ST_Within` (subquery), `ST_Intersection` + `ST_Length` | `GET /api/v1/regions/stats/` |
| 8 | Heritage score of each workshop | `ST_DWithin` 500 m (subquery, no Python loop) | in every artisan answer (`heritage_nearby`) |
| 9 | Craft trail in the shortest straight-line order | `ST_Distance` between every pair of stops, then every order is tried (`heritage/trail_planner.py`) | `GET /api/v1/artisans/trail/?ids=&lat=&lng=` |
| 10 | Walking directions (fallback) | `ST_Distance` when the OSRM route service is down | `GET /api/v1/artisans/{id}/directions/?lat=&lng=` |
| – | Automatic region for a new artisan | `ST_Contains` | on save |

---

## 6. Migrations and sample data

```bash
# create / update tables (also runs automatically when the local web container starts;
# on the server it is a separate release step, see the README)
docker compose exec web python manage.py migrate

# load 4 regions, 3 routes and 12 fictional sample artisans
docker compose exec web python manage.py load_heritage_data

# add the 14 extra fictional makers around Dublin (safe to run twice)
docker compose exec web python manage.py add_more_artisans

# download the OpenStreetMap heritage places for the Dublin area (Overpass API)
docker compose exec web python manage.py load_heritage_sites --if-empty
```

| Migration | What it does |
|---|---|
| `0001_initial.py` | Creates the three main spatial tables (regions, artisans, routes) |
| `0002_artisanlocation_owner.py` | Adds `owner_id` so artisans belong to users |
| `0003_geography_spatial_indexes.py` | Adds GiST indexes on the geography casts used by the metre-based queries |
| `0004_region_multipolygon_and_indexes.py` | Changes region boundaries from Polygon to MultiPolygon (existing data converted with `ST_Multi`) and adds the `craft_type` and `route_type` indexes |
| `0005_heritagesite_heritagesitearea.py` | Creates the OpenStreetMap heritage places and the download cache |
| `0006_savedtrail.py` | Creates the saved trails ("My trails") and their link table |

Data is stored in the Docker volume `postgis_data`, so it survives container restarts
(`docker compose down` / `up`). Only `docker compose down -v` deletes it.
