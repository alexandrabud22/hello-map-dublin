# HeritageConnect

My project is a location-based app for finding traditional craft makers and heritage
trails in Dublin, for CMPU4058 Advanced Web Mapping, Assignment 1. Visitors can find
nearby workshops, explore cultural areas and find makers along a walking route.
Registered users can add, edit and delete their own workshops.

## Features

- Interactive map with workshop markers, cultural areas and heritage routes.
- Text search, craft filters, nearby search and nearest workshop search.
- Workshops inside a cultural region or within 200 m / 500 m of a route.
- Login, registration and workshop CRUD, with owner and staff permissions.
- Responsive layout and keyboard support for the Add/Edit window.
- Progressive Web App: installable, and the map opens offline with the last saved data.
- **Heritage nearby:** museums, galleries, monuments and historic sites from OpenStreetMap
  (Overpass API), saved in PostGIS and searched with `ST_DWithin` around any workshop.

![HeritageConnect map](docs/screenshots/A23-main-map.png)

More [screenshots](docs/screenshots/) include the mobile layout and route buffer search.

## Technology and architecture

Django, GeoDjango, Django REST Framework, PostgreSQL/PostGIS, Leaflet, OpenStreetMap,
Bootstrap 5 and JavaScript.

Docker containers run Nginx, Django/Gunicorn and PostGIS (plus optional PgAdmin) on two
networks: `frontend` (Nginx and Django) and `backend` (Django, PostGIS and PgAdmin).
Nginx is the only service the browser talks to; it serves static files and passes other
requests to Django. PostGIS stores the data, and a named volume keeps it between restarts.

![Architecture](docs/architecture-diagram.png)

Workshops are points, cultural regions are polygons and routes are lines. Coordinates
use SRID 4326; route lengths use EPSG:2157 for measurements in metres. The spatial fields
have GiST indexes, with extra geography indexes for route searches.

The five spatial queries are radius search, nearest workshop, containment, intersection
and route buffering. The [database schema](docs/database-schema.md) has the field details
and relationships.

## Local setup

Docker Desktop must be installed and running. Extract the submitted ZIP or clone the
repository, then open a terminal in the `heritageconnect` folder containing `compose.yaml`.
The application uses port 8000 (and 5050 if PgAdmin is started).

### 1. Configure the environment

Create the local configuration file:

```bash
cp .env.example .env
```

In `.env`, replace the placeholder values for `POSTGRES_PASSWORD`,
`PGADMIN_DEFAULT_PASSWORD` and `DJANGO_SECRET_KEY`. Use a long random value for the
secret key. If Python 3 is available, this command generates one:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50))"
```

The other values can remain as supplied for local assessment, including
`DJANGO_DEBUG=False` and `DJANGO_SECURE_COOKIES=False`.

### 2. Start the application

```bash
docker compose up -d --build
docker compose ps
```

The first build may take a few minutes. Wait until `web` and `db` show as healthy.
Database migrations and static file collection run automatically during startup.

### 3. Demonstration data

The sample workshops, four cultural regions, three routes and the demo account are
loaded **automatically** the first time the containers start (only when the database is
empty, so saved data is never replaced). Open [HeritageConnect](http://localhost:8000/).

To reset the sample data by hand:

```bash
docker compose exec web python manage.py load_heritage_data
```

**Demo login:** `demo` / `HeritageDemo2026!`, unless `DEMO_USER_PASSWORD` was changed
in `.env`. This account owns Meath Street Basketry for testing edit and delete.

| Page | Address |
|---|---|
| Application | http://localhost:8000/ |
| API documentation | http://localhost:8000/api/docs/ |
| Django admin | http://localhost:8000/admin/ |
| PgAdmin (optional) | http://localhost:5050/ |
| Health check | http://localhost:8000/health/ready/ |

An administrator account can be created to assess region and route management:

```bash
docker compose exec web python manage.py createsuperuser
```

PgAdmin is optional and only reachable from this computer. Start it with
`docker compose --profile tools up -d`, then sign in with `PGADMIN_DEFAULT_EMAIL` and `PGADMIN_DEFAULT_PASSWORD` from
`.env`. Register a server using host `db`, port `5432`, and the `POSTGRES_DB`,
`POSTGRES_USER` and `POSTGRES_PASSWORD` values from the same file.

### Stopping and restarting

```bash
docker compose down
docker compose up -d
```

The database volume retains the saved data between runs, so the sample data does not
need to be loaded again. Startup errors can be checked with `docker compose logs web`.

## Using the app

Click a marker or workshop card for details. Use the search box and craft or region
filters to narrow the results. For **Search Nearby**, click a point on the map, choose
a radius and search. **Find Nearest** uses the same point.

Choose **Artisans within 200 m** under Heritage routes to see makers near a trail.
Route popups also offer 500 m. **Reset map** clears the search.

Log in and choose **Add Artisan** to add a workshop. Enter an address or select its
location on the small map. Your own entries have Edit and Delete buttons. Staff can
also manage workshops, regions and routes through Django admin.

## API and tests

The [Swagger page](http://localhost:8000/api/docs/) documents the CRUD and spatial endpoints
under `/api/v1/`. The main resources are `artisans/`, `regions/` and `routes/`.
Spatial data is returned as GeoJSON, and lists have 20 records per page. Changes require
login and a CSRF token; workshop edits and deletes are limited to the owner or staff.

The website logs in with a Django session. The mobile app uses **token login** instead
(a phone app cannot easily share the browser's session cookie):

| Endpoint | Purpose |
| --- | --- |
| `POST /api/v1/auth/token/` | Username + password -> `{"token", "username"}` (max 10 tries/minute) |
| `GET /api/v1/auth/me/` | Checks a saved token (`Authorization: Token <key>`) |
| `POST /api/v1/auth/logout/` | Deletes the token so it can no longer be used |

The same owner/staff permissions apply to token requests. CORS is enabled only for
`/api/` URLs and only for the origins in `DJANGO_CORS_ALLOWED_ORIGINS`
(Cordova on Android uses `https://localhost`).

### Heritage nearby (OpenStreetMap / Overpass API)

Heritage places come from the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API),
but the app never searches Overpass directly. Django downloads an area once, saves the places
in PostGIS (`HeritageSite`) and remembers the area (`HeritageSiteArea`). Every search then
runs in the database:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/heritage-sites/nearby/?lat=&lng=&radius_m=500` | Places within 100–2000 m, closest first, with `distance_m` |
| `GET /api/v1/heritage-sites/?in_bbox=west,south,east,north` | Saved places inside a box (e.g. the map view) |

1. `ST_Contains` on `HeritageSiteArea`: is this area already saved? If not, one Overpass
   request downloads a 5 km × 5 km box around the point (`heritage/overpass.py`). If the main
   Overpass server is busy, two public mirrors (private.coffee, VK Maps) are tried next.
2. `ST_DWithin` + `ST_Distance` on `HeritageSite.location` (GiST index) find and sort the places.
3. If Overpass is slow or down, the saved places are still returned (`"data": "unavailable"`).

Only named places are kept, and churches only when OpenStreetMap marks them as historic.
Dublin is downloaded in advance (in 9 tiles of about 4 km) so the demo does not depend on Overpass:

```bash
docker compose exec web python manage.py load_heritage_sites --if-empty
```

On the website: the **🏛 Heritage nearby** button in each workshop popup draws the search circle
and the places inside it (*Reset map* clears them). The places are only shown on request, so the
map stays clean. In the mobile app: the details card and **🏛 Heritage sites near me**.

```bash
docker compose exec web python manage.py test heritage -v 2
```

The tests check location searches, permissions, incorrect inputs, invalid geometry and
route lengths using a separate temporary database. Screenshots include
[accessibility results](docs/screenshots/A30-lighthouse-accessibility.png),
[data after restart](docs/screenshots/A28-data-persists-after-restart.png) and
[spatial query plans](docs/screenshots/A29-spatial-index-query-plans.png).

## Progressive Web App (PWA)

HeritageConnect can be installed like an app and still opens without internet.

| File | Purpose |
| --- | --- |
| `templates/pwa/manifest.webmanifest` | App name, icons, colours and start page (makes it installable) |
| `templates/pwa/sw.js` | Service worker: saves files and data for offline use |
| `static/images/icons/` | App icons (192 px, 512 px, maskable, Apple) |

Both PWA files are Django templates served from the site root (`/manifest.webmanifest`,
`/sw.js`). A service worker only controls pages at or below its own URL, so `/sw.js`
covers the whole site. Being a template also lets it list the current fingerprinted
static file names, so a new deployment updates the app automatically.

Caching strategy:

| Request | Strategy |
| --- | --- |
| Pages (`/heritage/`) | Network first, saved copy when offline |
| API data (`/api/v1/`, GET only) | Network first, last loaded data when offline (max 60 items) |
| Fingerprinted static files and CDN libraries | Cache first (these files never change) |
| Map tiles already viewed | Cache first (max 300 tiles) |
| Login, logout, admin, API docs, health check, any POST/PUT/DELETE | Never cached |

To test it in Chrome: DevTools > **Application** > Manifest / Service workers, then tick
**Offline** in the Network tab and reload. An "Install app" button appears in the header
when Chrome allows installing. Service workers only run on HTTPS or `localhost`.

## Limitations and deployment

The sample makers are fictional, cultural boundaries are approximate and routes are
stored rather than calculated live. Map tiles and address lookup need internet access.
The dataset is small, so large-scale performance has not been tested.

## Production deployment

`compose.deploy.yaml` is the server version of the stack (following the Lab 10 deployment
pattern):

- Only Nginx publishes a port. Django and PostGIS have no published ports.
- PostGIS is on an `internal` backend network with no connection to the outside.
- Django runs with `hello_map.deployment_settings` (`DEBUG = False`).
- `/health/ready/` checks the database connection and is used by the Docker health checks.
- Logs are rotated (3 x 10 MB per service) so they cannot fill the disk.
- PgAdmin is not part of the deployment.

Migrations, static files and sample data are a separate **release step**, not something
the web container does on every start. Use the same project name (`-p heritage`) every time:

```bash
docker compose -p heritage -f compose.deploy.yaml build web
docker compose -p heritage -f compose.deploy.yaml up -d db
docker compose -p heritage -f compose.deploy.yaml run --rm web python manage.py migrate
docker compose -p heritage -f compose.deploy.yaml run --rm web python manage.py collectstatic --noinput
docker compose -p heritage -f compose.deploy.yaml run --rm web python manage.py load_heritage_data --if-empty
docker compose -p heritage -f compose.deploy.yaml run --rm web python manage.py create_demo_user
docker compose -p heritage -f compose.deploy.yaml run --rm web python manage.py load_heritage_sites --if-empty
docker compose -p heritage -f compose.deploy.yaml up -d
docker compose -p heritage -f compose.deploy.yaml ps
```

On the server, set `SERVER_NAME`, `NGINX_HTTP_BIND=80` and `NGINX_HTTPS_BIND=443`, and put
the server's domain (plus `127.0.0.1,localhost` for the health checks) in
`DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS` in `.env`. See `.env.example`.

### HTTPS (Let's Encrypt)

Nginx uses `nginx/nginx.deploy.conf.template` on the server: port 80 only answers the
Let's Encrypt check and the health check and redirects everything else to HTTPS (443).
The certificate is kept in the `letsencrypt` Docker volume.

Get the first certificate (Nginx is stopped for a moment so certbot can use port 80):

```bash
docker compose -p heritage -f compose.deploy.yaml stop nginx
docker compose -p heritage -f compose.deploy.yaml run --rm -p 80:80 certbot certonly \
  --standalone -d "$SERVER_NAME" --email you@example.com --agree-tos --no-eff-email
docker compose -p heritage -f compose.deploy.yaml up -d
```

Then set `DJANGO_SECURE_COOKIES=True` in `.env` and run `up -d web` again. Certificates
last 90 days; renew them (for example weekly with cron) with:

```bash
docker compose -p heritage -f compose.deploy.yaml run --rm certbot renew \
  --webroot -w /var/www/certbot --quiet
docker compose -p heritage -f compose.deploy.yaml exec nginx nginx -s reload
```

Because the deployment stack now expects a certificate, use the normal stack
(`compose.yaml`, http://localhost:8000/) for local work.

To release a code change: run `build web`, the `migrate` and `collectstatic` steps again,
then `up -d web` and `restart nginx`.

## Credits

Project setup is based on the CMPU4058 lab exercises (Weeks 1–4).
Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
with address lookup from Nominatim and heritage places from the
[Overpass API](https://overpass-api.de/). Stored route geometry uses [OSRM](https://project-osrm.org/)
walking routes from the FOSSGIS server (`routing.openstreetmap.de`).

Libraries: [Django](https://www.djangoproject.com/),
[Django REST Framework](https://www.django-rest-framework.org/),
[PostGIS](https://postgis.net/), [Leaflet](https://leafletjs.com/),
[Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster),
[Bootstrap](https://getbootstrap.com/),
[djangorestframework-gis](https://github.com/openwisp/django-rest-framework-gis) and
[drf-spectacular](https://drf-spectacular.readthedocs.io/).
Docker images: Python, PostGIS, PgAdmin and Nginx.
