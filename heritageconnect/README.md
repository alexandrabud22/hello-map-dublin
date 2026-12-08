# HeritageConnect

My project is a location-based app for finding traditional craft makers and heritage
trails in Dublin, for CMPU4058 Advanced Web Mapping. I built the web map for
Assignment 1 (CA1), and for Assignment 2 (CA2) I kept working on the same project:
I put it online on Azure, made it work offline, made an Android app for it and added
new location features. This README is split the same way: **Part 1** is what I did
for CA1 and **Part 2** is where CA2 starts.

| Submission | Link |
| --- | --- |
| Live website (Azure, HTTPS) | https://heritageconnect-ab.swedencentral.cloudapp.azure.com/heritage/ |
| Source code | https://github.com/alexandrabud22/hello-map-dublin (folder `heritageconnect/`) |
| Android app (Cordova) | `HeritageConnect-v4-debug.apk`, submitted with this assignment; source in [`mobile/`](mobile/README.md) |
| API documentation | https://heritageconnect-ab.swedencentral.cloudapp.azure.com/api/docs/ |

![HeritageConnect map](docs/screenshots/A23-main-map.png)

More [screenshots](docs/screenshots/) include the mobile layout, the route buffer search
and every CA2 feature (A31-A42).

## Part 1: CA1, the web map

For CA1 I made a Django/PostGIS web map. Visitors can find nearby workshops, explore
cultural areas and find makers along a walking route. Registered users can add, edit
and delete their own workshops.

- Interactive map with workshop markers, cultural areas and heritage routes.
- Text search, craft filters, nearby search and nearest workshop search.
- Workshops inside a cultural region or within 200 m / 500 m of a route.
- Login, registration and workshop CRUD, with owner and staff permissions.
- Responsive layout and keyboard support for the Add/Edit window.

The five spatial queries from CA1 are radius search, nearest workshop, containment,
intersection and route buffering.

### Using the app

Click a marker or workshop card for details. Use the search box and craft or region
filters to narrow the results. For **Search Nearby**, click a point on the map, choose
a radius and search. **Find Nearest** uses the same point.

Choose **Artisans within 200 m** under Heritage routes to see makers near a trail.
Route popups also offer 500 m. **Reset map** clears the search.

Log in and choose **Add Artisan** to add a workshop. Enter an address or select its
location on the small map. Your own entries have Edit and Delete buttons. Staff can
also manage workshops, regions and routes through Django admin.

---

## Part 2: CA2 starts here

The CA2 brief was to design, develop, extend and deploy a location-based services app.
So instead of starting again, I took my CA1 map further. I wanted it to be something
you could actually use while walking around Dublin: on the live web, on your phone,
and even without internet. This is what I added:

| What I added in CA2 | Where to look |
| --- | --- |
| Deployed on an Azure VM with Docker, HTTPS and health checks | [Production deployment](#production-deployment), A31, A32 |
| Progressive Web App: can be installed and opens offline | [PWA](#progressive-web-app-pwa), A33, A34 |
| Android app made with Cordova (GPS, offline data, token login) | [mobile/README.md](mobile/README.md), A40-A42 |
| Nearby alerts on the phone (geofencing) | [Android app](#android-app-cordova), A41 |
| Heritage nearby: real heritage places from OpenStreetMap, saved in PostGIS | [Heritage nearby](#heritage-nearby-openstreetmap--overpass-api) |
| Walking directions to a workshop (OSRM) | [Walking directions](#walking-directions-and-region-insights), A36 |
| Region insights and a shaded map | [Region insights](#walking-directions-and-region-insights), A37, A38 |
| Craft trail planner that puts the stops in the best order | [Craft trail](#craft-trail-planner-and-my-trails), A35 |
| "My trails": saved trails for logged-in users | [Craft trail](#craft-trail-planner-and-my-trails), A39 |
| "Sort by" for the makers, on the website and in the app | [Using the CA2 features](#using-the-ca2-features), A40 |

I also tidied up some CA1 parts while doing this:

- The API moved from `/api/heritage/` to `/api/v1/`, so all the URLs follow one pattern.
- The sample data now loads by itself the first time the containers start.
- I added 14 more fictional makers (`add_more_artisans`) so the trails have more choice.
- The map page JavaScript was one very long file. I split it into 13 small files, one per
  topic (see [Project structure](#project-structure)).
- The tests went up to 82, and the database schema now covers all six tables.

### Using the CA2 features

- **🏛 Heritage nearby** in a workshop popup shows the museums, galleries and monuments
  around it.
- **Walking directions** in a popup draws a walking route from the point you picked on the map.
- **+ Add to trail** on 2-6 makers, then **Plan my trail**, opens the **Craft Trail** page with
  the stops in the best order. Logged-in users can save it under **My trails**.
- **Sort by** above the cards sorts the makers by name, by distance from your point,
  by distance from your last trail stop, by heritage sites nearby or by craft. I added the
  "Closest to last trail stop" option because on a phone it was hard to find which maker
  to add next. Now the closest one is at the top.
- **Insights** shows the numbers for each cultural region and shades the map.
- In the app, the **bell button** on the map turns Nearby alerts on and off.

### Craft trail planner and My trails

This is the feature I am most happy with. You pick 2-6 makers and the app works out the
best order to walk between them, not just the order you clicked them in.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/artisans/trail/?ids=3,7,12&lat=&lng=` | Craft trail: one walking route through 2–6 makers, in the shortest straight-line order, with each leg's distance and time |
| `GET/POST /api/v1/trails/`, `DELETE /api/v1/trails/{id}/` | "My trails": the logged-in user's saved trails (login needed; users only see their own) |

How it works: PostGIS measures the distance between every pair of stops (`ST_Distance`),
then `heritage/trail_planner.py` tries every order of the makers (at most 6! = 720) and
keeps the shortest one, from the chosen start point or from whichever maker gives the
shortest trail. This is a very small travelling-salesman problem, so trying every order
is fast. OSRM then draws one walking route through all the stops in that order. If OSRM
is down, it falls back to straight lines measured by PostGIS.

One thing to be honest about: the order is chosen with straight-line distances
from PostGIS, not with distances along the streets. So it is the order with the stops
closest together, and OSRM then draws the real walking route for it. In the city centre
this is nearly always the same as the shortest street route, but near the river (where
you have to walk to a bridge) it might not be. Using OSRM's distances to choose the order
would fix this, but it would mean many more requests to a free public server, so I kept
PostGIS for the order.

The trail is shown on its own page (`/heritage/trail/?stops=…`), so the link can be copied
and the trail is still there after a refresh. Saved trails use the `SavedTrail` model
(owner, name, makers and an optional start point).

### Walking directions and region insights

Once you find a maker, the next question is how to get there, so I added walking
directions. I also wanted to compare the cultural areas with real numbers, so I added
region insights, which shade the map by how many makers each area has.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/artisans/{id}/directions/?lat=&lng=` | Walking route (GeoJSON LineString) with `distance_m` and `duration_min` |
| `GET /api/v1/regions/stats/` | Area (km²), artisans, artisans per km², heritage sites, route km and main craft per region |

Directions come from the OSRM "foot" server (`heritage/routing.py`). Each answer is kept in
Django's cache for a day. If OSRM does not answer, the API returns a straight line with the
distance from PostGIS (`ST_Distance`) and `"straight_line": true`, so the user still gets an
estimate. Trips over 20 km are refused (too far to walk).

The region numbers are calculated by PostGIS in `heritage/analytics.py`: `ST_Area` on
geography (square metres) and `ST_Within` for the heritage sites inside each region (one
query with subqueries), and `ST_Intersection` + `ST_Length` for the metres of heritage
route inside each region (one small query per region). The heritage
score on each workshop is a subquery with `ST_DWithin` (500 m), so there are no Python loops.

### Heritage nearby (OpenStreetMap / Overpass API)

In CA1 all the data was my own sample data. For CA2 I wanted real heritage places too,
so the app now shows the museums, galleries, monuments and historic sites around a
workshop, taken from OpenStreetMap.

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

### Android app (Cordova)

The app is the same front-end packed with Apache Cordova (following Lab 11), and it uses
the same API as the website. On the phone it uses the GPS for **Search Nearby**, keeps the
last data so it still works offline, and logs in with a token instead of a session cookie
(see [API and tests](#api-and-tests)).

**Nearby alerts** are the phone-only part. When they are on (the bell button on the map),
the app keeps watching the GPS, and within 150 m of a workshop the phone vibrates and
says how far away it is and when it is open. It only alerts again after you walk 250 m
away, so it does not keep buzzing. This is in `mobile/heritage-mobile/www/js/geofence.js`.

All the details and the build steps are in [mobile/README.md](mobile/README.md).

### Progressive Web App (PWA)

Phone signal in the city centre is not always good, so I made the website a PWA.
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

---

## Reference (both parts)

The sections below are about the whole project: how it is built, how to run it and how
it is deployed.

## Technology and architecture

Django, GeoDjango, Django REST Framework, PostgreSQL/PostGIS, Leaflet, OpenStreetMap,
Bootstrap 5 and JavaScript.

Docker containers run Nginx, Django/Gunicorn and PostGIS (plus optional PgAdmin) on two
networks: `frontend` (Nginx and Django) and `backend` (Django, PostGIS and PgAdmin).
Nginx is the only service the browser talks to; it serves static files and passes other
requests to Django. PostGIS stores the data, and a named volume keeps it between restarts.

![Architecture](docs/architecture-diagram.png)

The CA2 deployment on Azure (GitHub renders this diagram):

```mermaid
flowchart LR
    subgraph clients["Clients"]
        W["Website / PWA<br>Leaflet + service worker"]
        A["Android app<br>Cordova + Leaflet"]
    end
    subgraph azure["Azure VM (Docker Compose)"]
        N["Nginx<br>HTTPS, static files"]
        D["Django + DRF<br>Gunicorn"]
        P[("PostgreSQL + PostGIS")]
        C["certbot<br>Let's Encrypt"]
    end
    subgraph osm["OpenStreetMap services"]
        O["Overpass API<br>heritage places"]
        R["OSRM<br>walking routes"]
        T["Map tiles"]
    end
    W -- "HTTPS, session login" --> N
    A -- "HTTPS, token login, CORS" --> N
    N --> D
    D --> P
    D -- "download once, save in PostGIS" --> O
    D -- "cached 1 day" --> R
    C -. "certificate" .-> N
    W --> T
    A --> T
```

The browser and the app only talk to our own API. Django calls Overpass and OSRM,
keeps the answers (PostGIS tables / cache) and still answers when they are down.

Workshops are points, cultural regions are polygons and routes are lines. Coordinates
use SRID 4326; route lengths use EPSG:2157 for measurements in metres. The spatial fields
have GiST indexes, with extra geography indexes for route searches.

The five core spatial queries are radius search, nearest workshop, containment,
intersection and route buffering. Heritage nearby, region statistics, the heritage score
and the craft trail order add more PostGIS work on top (the full list is in section 5 of
the [database schema](docs/database-schema.md), with the field details, indexes and
relationships of all six tables).

## Project structure

```text
heritageconnect/
├── compose.yaml, compose.dev.yaml   # local stack (PostGIS, Django, Nginx, pgAdmin)
├── compose.deploy.yaml              # server stack on Azure (HTTPS, internal network)
├── Dockerfile, docker/entrypoint.sh # Django image and start-up script
├── nginx/                           # Nginx config (local and server)
├── hello_map/                       # Django project: settings, URLs, health check
├── heritage/                        # Django app
│   ├── models.py                    # 6 tables (regions, artisans, routes, heritage sites, …)
│   ├── serializers.py               # GeoJSON serializers and API validation
│   ├── views.py                     # DRF viewsets and the spatial API actions
│   ├── analytics.py                 # region statistics (PostGIS subqueries)
│   ├── trail_planner.py             # best order of the craft trail stops
│   ├── routing.py                   # walking routes from OSRM (cached, with fallback)
│   ├── overpass.py                  # OpenStreetMap heritage places (Overpass API)
│   ├── permissions.py, auth_views.py, web_views.py
│   ├── management/commands/         # sample data, heritage download, query plans
│   ├── migrations/                  # 0001-0006
│   └── tests.py                     # 82 tests
├── templates/                       # map page, craft trail page, login, PWA files
├── static/
│   ├── css/heritage_styles.css
│   └── js/
│       ├── map/                     # map page code, one file per topic (see below)
│       └── craft_trail.js           # craft trail page
├── mobile/                          # Cordova app (Android), see mobile/README.md
└── docs/                            # database schema, diagrams, screenshots
```

The map page code in `static/js/map/` is split by topic and loaded in this order by
`templates/heritage_map.html`: `setup.js` (map, layers, craft pins) → `shared.js`
(state and helpers) → `artisans.js` (cards, data, searches) → `artisan-form.js`
(add/edit/delete) → `controls.js` → `routes.js` → `layout.js` → `heritage-nearby.js`
→ `directions.js` → `list-link.js` → `trail.js` → `insights.js` → `pwa.js` (loaded
last; it starts the app).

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

The sample data has 26 fictional makers, plus Meath Street Basketry, which belongs to the
demo account (27 in total, the same as the live site). To add the 14 makers that came with CA2
to a database that already has data (it never deletes anything, and can be run twice):

```bash
docker compose exec web python manage.py add_more_artisans
```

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

```bash
docker compose exec web python manage.py test heritage -v 2
```

The 82 tests check location searches, permissions, incorrect inputs, invalid geometry,
route lengths, token login, the PWA files, Heritage nearby, walking directions, the craft trail (shortest order, saved trails) and
region statistics, using a separate temporary database. Overpass and OSRM are replaced by fake
answers in the tests, so they never need the internet. Screenshots include
[accessibility results](docs/screenshots/A30-lighthouse-accessibility.png),
[data after restart](docs/screenshots/A28-data-persists-after-restart.png) and
[spatial query plans](docs/screenshots/A29-spatial-index-query-plans.png).

## Marking scheme: where to find it

| Criterion | Evidence |
| --- | --- |
| **Functionality** | Live site (HTTPS) and APK; CRUD with permissions; 5 spatial searches; Heritage nearby, walking directions ([A36](docs/screenshots/A36-walking-directions-osrm.png)), region insights ([A38](docs/screenshots/A38-region-insights.png)); craft trail page ([A35](docs/screenshots/A35-craft-trail-best-order.png)) and saved trails ([A39](docs/screenshots/A39-my-saved-trails.png)); PWA offline ([A33](docs/screenshots/A33-pwa-offline.png), [A34](docs/screenshots/A34-pwa-azure-offline.png)); Cordova app with "Sort by" ([A40](docs/screenshots/A40-app-sort-by.png)) and the craft trail on the phone ([A42](docs/screenshots/A42-app-trail-map.png)), see [mobile/README.md](mobile/README.md) |
| **Elegance** | RESTful DRF viewsets and actions (`heritage/views.py`); external services behind our own API (`overpass.py`, `routing.py`); Docker stack with health checks, internal network and HTTPS ([A31](docs/screenshots/A31-https-hsts-redirect.png), [A32](docs/screenshots/A32-azure-live-https.png)); GiST indexes ([A29](docs/screenshots/A29-spatial-index-query-plans.png)) |
| **Innovation** | Craft trail planner: PostGIS distances + best (straight-line) order + OSRM multi-stop route ([A35](docs/screenshots/A35-craft-trail-best-order.png): picked Temple Bar → Francis St → Thomas St → Coombe, walked as Temple Bar → Francis St → Coombe → Thomas St) with saved "My trails"; OpenStreetMap heritage data stored in PostGIS; geofencing alerts in the app behind the bell button (`mobile/.../js/geofence.js`, [A41](docs/screenshots/A41-app-nearby-alerts.png)); "Closest to last trail stop" sorting that suggests the next stop ([A40](docs/screenshots/A40-app-sort-by.png)); walking directions with fallback; region analytics with a shaded map ([A37](docs/screenshots/A37-region-shading-density.png)); offline search on the phone |
| **Readability** | Commented code; [project structure](#project-structure) with the map code split by topic (`static/js/map/`); this README, [mobile README](mobile/README.md), [database schema](docs/database-schema.md) (all six tables, indexes, migrations), Swagger docs ([A25](docs/screenshots/A25-swagger-api-docs.png)) |
| **Language features** | `ST_DWithin`, `ST_Distance`, `ST_Buffer`, `ST_Contains`, `ST_Within`, `ST_Intersection`, `ST_Area`, `ST_Transform` through GeoDjango; subqueries instead of loops (`analytics.py`); `async`/`await` + `fetch` in all the JavaScript; tests with mocks (`heritage/tests.py`) |

## Limitations

The sample makers are fictional and the cultural boundaries are approximate. Heritage
routes are stored, while walking directions are calculated live by OSRM. Map tiles,
address lookup and new directions need internet access. The public Overpass and OSRM
servers are free and sometimes busy, which is why I save their answers and added
fallbacks. The dataset is small, so I have not tested large-scale performance.

## Production deployment

In CA1 the app only ran on my own laptop. For CA2 it had to be online, so I deployed it
on an Azure Linux VM with the same Docker setup, plus HTTPS.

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
docker compose -p heritage -f compose.deploy.yaml run --rm web python manage.py add_more_artisans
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

Project setup is based on the CMPU4058 lab exercises (Weeks 1–11).
Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
with address lookup from Nominatim and heritage places from the
[Overpass API](https://overpass-api.de/). Stored route geometry and live walking directions
use [OSRM](https://project-osrm.org/) walking routes from the FOSSGIS server
(`routing.openstreetmap.de`). The mobile app follows the Lab 11 Cordova structure.

Libraries: [Django](https://www.djangoproject.com/),
[Django REST Framework](https://www.django-rest-framework.org/),
[PostGIS](https://postgis.net/), [Leaflet](https://leafletjs.com/),
[Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster),
[Bootstrap](https://getbootstrap.com/),
[djangorestframework-gis](https://github.com/openwisp/django-rest-framework-gis) and
[drf-spectacular](https://drf-spectacular.readthedocs.io/).
Docker images: Python, PostGIS, PgAdmin and Nginx.
