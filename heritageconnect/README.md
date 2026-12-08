# HeritageConnect

I made HeritageConnect for CMPU4058 Advanced Web Mapping. It is a map app for finding
traditional craft makers and heritage trails around Dublin.

I built the first version, the web map, for CA1. For CA2 I kept working on the same
project. I deployed it to Azure, made it work offline, made an
Android app for it and added more location features. This README follows the same order:
Part 1 is what I did for CA1, and Part 2 is where CA2 starts.

- Live website: https://heritageconnect-ab.swedencentral.cloudapp.azure.com/heritage/
- API documentation: https://heritageconnect-ab.swedencentral.cloudapp.azure.com/api/docs/
- Source code: https://github.com/alexandrabud22/hello-map-dublin (in the `heritageconnect` folder)
- Android app: `HeritageConnect-v4-debug.apk`, submitted with this assignment. The source
  is in the `mobile` folder, see [mobile/README.md](mobile/README.md).

<img src="docs/screenshots/A23-main-map.png" alt="HeritageConnect main map" width="800">

---

## Part 1: CA1, the web map

For CA1 I made a web map with Django and PostGIS. Visitors can find craft workshops near
them, explore the cultural areas of Dublin and find makers along a heritage walking route.
Registered users can add their own workshops, and edit or delete them later.

What the CA1 version can do:

- Show workshops, cultural areas and heritage routes on a Leaflet map.
- Search by name, and filter by craft or by cultural area.
- Find workshops within a chosen distance of a point, or the nearest one.
- Find workshops inside a cultural area, or within 200 m or 500 m of a route.
- Log in, register, and add, edit and delete workshops. Only the owner (or staff) can
  change a workshop.
- Work on a phone screen, and be used with the keyboard.

These use the five spatial queries from CA1: radius search, nearest workshop,
containment, intersection and route buffering.

### How to use it

Click a marker or a workshop card to see its details. The search box and the craft and
area filters narrow down the list. For Search Nearby, click a point on the map, choose a
distance and search. Find Nearest uses the same point.

Under Heritage routes, choose Artisans within 200 m to see the makers near a route. The
route popups also have a 500 m option. Reset map clears the search.

To add a workshop, log in and choose Add Artisan. You can type an address or pick the
place on the small map. Your own workshops have Edit and Delete buttons. Staff can also
manage workshops, areas and routes in Django admin.

<img src="docs/screenshots/A21-route-buffer-query.png" alt="Workshops within 200 m of a heritage route" width="800">

<p>
  <img src="docs/screenshots/A24-add-artisan-form.png" alt="Add artisan form" width="480">
  <img src="docs/screenshots/A22-mobile-responsive.png" alt="Map on a phone screen" width="240">
</p>

---

## Part 2: CA2 starts here

For CA2 the brief was to extend a location-based services app and deploy it. I kept
working on my CA1 map, and I wanted it to be something you could actually use while
walking around Dublin: on the website, on a phone, and even with no internet.

This is what I added for CA2:

- The app now runs online on an Azure virtual machine, with HTTPS.
- The website is a Progressive Web App, so it can be installed and opens offline.
- An Android app made with Cordova, which uses the phone's GPS and can alert you when
  you walk near a workshop.
- Heritage nearby: real museums, galleries and monuments from OpenStreetMap.
- Walking directions to a workshop.
- Region insights, with the map shaded by how many makers each area has.
- A craft trail planner, which puts the makers you pick in a good walking order, and
  My trails, where logged-in users can save their trails.
- Sort by, to sort the list of makers, on the website and in the app.

### Online on Azure

In CA1 the app only ran on my own laptop. For CA2 it had to be online, so I deployed it
on an Azure Linux VM with the same Docker setup. Only Nginx can be reached from outside.
Django and the database sit behind it, and the database is on an internal network with
no way out. The site uses a free Let's Encrypt certificate, so everything goes over HTTPS.

<img src="docs/screenshots/A32-azure-live-https.png" alt="Live site on Azure with HTTPS" width="800">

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

The website and the app only talk to my own API. Django is the one that calls Overpass
and OSRM, saves their answers, and still answers when those services are down. The
commands I use to deploy are at the end of this README.

### Works offline (PWA)

Phone signal in the city centre is not always good, so I made the website a Progressive
Web App. It can be installed like an app, and it still opens without internet.

The service worker (`templates/pwa/sw.js`) saves the pages, the code and the last data
that was loaded. When there is no connection, it shows the saved copy. Map tiles you
have already looked at are saved too. Logins, admin pages and anything that changes data
are never saved. The manifest (`templates/pwa/manifest.webmanifest`) gives the app its
name, icons and colours.

To test it in Chrome, open DevTools, go to Application to see the manifest and the
service worker, then tick Offline in the Network tab and reload. An Install app button
appears in the header when Chrome allows installing. Service workers only work on HTTPS
or on localhost.

<img src="docs/screenshots/A34-pwa-azure-offline.png" alt="The live site opened offline" width="800">

### Android app and nearby alerts

The Android app is the same map made into an app with Apache Cordova, following Lab 11.
It uses the same API as the website. On the phone, Search Nearby uses the GPS, the last
data is kept so it still works offline, and you log in with a token instead of a cookie.

The part that only the phone can do is nearby alerts. You turn them on with the bell
button on the map. The app then keeps watching the GPS, and when you are within 150 m of
a workshop the phone vibrates and tells you how far away it is and when it is open. It
only alerts you again after you walk 250 m away, so it does not keep buzzing. This is in
`mobile/heritage-mobile/www/js/geofence.js`.

<p>
  <img src="docs/screenshots/A41-app-nearby-alerts.png" alt="Nearby alerts on in the app" width="240">
  <img src="docs/screenshots/A42-app-trail-map.png" alt="Craft trail in the app" width="240">
  <img src="docs/screenshots/A40-app-sort-by.png" alt="Sort by menu in the app" width="240">
</p>

How to build the app and test the alerts on the emulator is in
[mobile/README.md](mobile/README.md).

### Heritage nearby

In CA1 all the data was my own sample data. For CA2 I wanted real heritage places too,
so the Heritage nearby button in a workshop popup shows the museums, galleries,
monuments and historic sites around it, taken from OpenStreetMap.

The app does not search OpenStreetMap every time. The first time someone searches an
area, Django downloads that area once from the Overpass API (`heritage/overpass.py`) and
saves the places in PostGIS. After that, every search runs in my own database with
`ST_DWithin` and `ST_Distance`. If the main Overpass server is busy, two other public
servers are tried, and if all of them are down, the places already saved are still shown.
Dublin is downloaded in advance, so the demo does not depend on Overpass:

```bash
docker compose exec web python manage.py load_heritage_sites --if-empty
```

### Walking directions

Once you find a maker, the next question is how to get there. The Walking directions
button in a popup draws a walking route from the point you picked on the map. The route
comes from the free OSRM walking server (`heritage/routing.py`) and is kept for a day. If
OSRM does not answer, the app shows a straight line with the distance from PostGIS
instead, so you still get an idea of how far it is.

<img src="docs/screenshots/A36-walking-directions-osrm.png" alt="Walking directions to a workshop" width="800">

### Region insights

I also wanted to compare the cultural areas with real numbers. The Insights section (in
the top menu) shows, for each area, its size, how many makers and heritage sites it has,
how much of the heritage routes cross it and its main craft. The map is shaded by how
many makers each area has.

All of this is worked out by PostGIS in `heritage/analytics.py`. `ST_Area` measures the
area, `ST_Within` checks which heritage sites are inside it, and `ST_Intersection` with
`ST_Length` measures how much of each route is inside it. This keeps the spatial work in
the database instead of in Python loops.

<p>
  <img src="docs/screenshots/A37-region-shading-density.png" alt="Map shaded by makers per area" width="480">
  <img src="docs/screenshots/A38-region-insights.png" alt="Region insights" width="300">
</p>

### Craft trail and My trails

This is the part of the project I enjoyed building most. You add 2–6 makers to a trail
with the Add to trail button, then choose Plan my trail. The Craft Trail page then shows
one walking route through all of them, in a good order, not just the order you clicked.

To choose the order, I use PostGIS to measure the straight-line distance between each
pair of stops (`ST_Distance`). The planner in `heritage/trail_planner.py` checks every
possible order (up to 720 for six makers), which is quick with this few stops, and keeps
the shortest. OSRM then draws the walking route for that order. Because the order uses
straight-line distances, it is not guaranteed to be the shortest route along the
streets. Choosing the order with street distances would be more accurate, but would need
an extra request to the routing service.

The trail has its own page (`/heritage/trail/?stops=...`), so the link can be copied and
the trail is still there after a refresh. If you are logged in, you can save it under
My trails and open it again later.

<img src="docs/screenshots/A35-craft-trail-best-order.png" alt="Craft trail in the best order" width="800">

<img src="docs/screenshots/A39-my-saved-trails.png" alt="My saved trails" width="500">

### Sort by

Above the list of makers there is now a Sort by menu. It sorts them by name, by distance
from your point, by distance from your last trail stop, by heritage sites nearby or by
craft. I added the "closest to last trail stop" option because on a phone it was hard to
find which maker to add next to a trail. Now the closest one is at the top.

### Things I tidied up from CA1

While doing CA2 I also went back and improved some of the CA1 code:

- All the API addresses now start with `/api/v1/`, so they follow one pattern.
- The sample data loads by itself the first time the containers start.
- I added 14 more fictional makers, so the trails have more choice.
- The map page JavaScript was one very long file. I split it into 13 smaller files, one
  for each topic.
- There are now 82 tests, and the database schema document covers all six tables.

### Limitations

The makers are fictional and the cultural area borders are only approximate. Map tiles,
address lookup and new walking directions need internet. The Overpass and OSRM servers
are free and sometimes busy, which is why I save their answers and added fallbacks. The
dataset is small, so I have not tested how it would work with a lot of data.

---

## How it is built

The app uses Django, GeoDjango, Django REST Framework, PostgreSQL with PostGIS, Leaflet,
OpenStreetMap, Bootstrap 5 and JavaScript.

It runs in Docker containers: Nginx, Django with Gunicorn, and PostGIS (plus PgAdmin,
which is optional). Nginx is the only container the browser talks to. It serves the
static files and passes everything else to Django. The database is kept in a Docker
volume, so the data stays when the containers restart.

<img src="docs/architecture-diagram.png" alt="Architecture diagram" width="700">

Workshops are points, cultural areas are polygons and routes are lines. Coordinates use
SRID 4326, and route lengths use EPSG:2157 so they are measured in metres. The spatial
fields have GiST indexes. All six tables, their indexes and every spatial query are
described in [docs/database-schema.md](docs/database-schema.md).

### Project structure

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

The map page code in `static/js/map/` is loaded in this order: `setup.js`, `shared.js`,
`artisans.js`, `artisan-form.js`, `controls.js`, `routes.js`, `layout.js`,
`heritage-nearby.js`, `directions.js`, `list-link.js`, `trail.js`, `insights.js` and
`pwa.js`, which is last because it starts the app.

---

## Running it locally

Docker Desktop needs to be installed and running. Clone the repository (or extract the
ZIP) and open a terminal in the `heritageconnect` folder, where `compose.yaml` is. The
app uses port 8000, and 5050 if PgAdmin is started.

First create the settings file:

```bash
cp .env.example .env
```

In `.env`, replace the placeholder values for `POSTGRES_PASSWORD`,
`PGADMIN_DEFAULT_PASSWORD` and `DJANGO_SECRET_KEY`. The secret key should be long and
random, and this command makes one:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50))"
```

The other values can stay as they are for marking. Then start the app:

```bash
docker compose up -d --build
docker compose ps
```

The first build can take a few minutes. Wait until `web` and `db` show as healthy. The
database setup and the sample data (26 fictional makers, four cultural areas, three
routes and a demo account) load by themselves the first time, and only when the database
is empty, so saved data is never replaced. Then open http://localhost:8000/.

The demo login is `demo` / `HeritageDemo2026!`, unless `DEMO_USER_PASSWORD` was changed
in `.env`. This account owns Meath Street Basketry, so edit and delete can be tested
with it. That makes 27 makers, the same as the live site.

Other useful pages are the API documentation at http://localhost:8000/api/docs/, Django
admin at http://localhost:8000/admin/ and the health check at
http://localhost:8000/health/ready/.

Useful commands:

```bash
# add the 14 makers from CA2 to an older database (it never deletes anything)
docker compose exec web python manage.py add_more_artisans

# load the sample data again
docker compose exec web python manage.py load_heritage_data

# create an admin account
docker compose exec web python manage.py createsuperuser

# start PgAdmin (host db, port 5432, details from .env)
docker compose --profile tools up -d

# stop and start again (the data is kept)
docker compose down
docker compose up -d
```

If something does not start, `docker compose logs web` shows the error.

---

## API and tests

All the API addresses start with `/api/v1/` and are documented on the Swagger page. The
main ones are `artisans/`, `regions/` and `routes/`. Spatial data comes back as GeoJSON,
and lists have 20 records per page. Changing data needs a login, and only the owner or
staff can edit or delete a workshop.

The website logs in with a normal Django session. The phone app logs in with a token
instead, because an app cannot easily share the browser's cookie. CORS is only turned on
for the `/api/` addresses and only for the app's address.

The API addresses I added for CA2:

| Address | What it does |
| --- | --- |
| `GET /api/v1/heritage-sites/nearby/?lat=&lng=&radius_m=500` | Heritage places near a point, closest first |
| `GET /api/v1/artisans/{id}/directions/?lat=&lng=` | Walking route to a workshop, with distance and time |
| `GET /api/v1/regions/stats/` | Numbers for each cultural area |
| `GET /api/v1/artisans/trail/?ids=3,7,12&lat=&lng=` | Craft trail through 2–6 makers, in the best order |
| `GET/POST /api/v1/trails/` and `DELETE /api/v1/trails/{id}/` | My trails (login needed, you only see your own) |
| `POST /api/v1/auth/token/`, `GET /api/v1/auth/me/`, `POST /api/v1/auth/logout/` | Token login for the phone app |

To run the tests:

```bash
docker compose exec web python manage.py test heritage -v 2
```

The 82 tests check the location searches, permissions, wrong inputs, invalid shapes,
route lengths, token login, the PWA files, Heritage nearby, walking directions, the craft
trail and the region numbers. They use a separate test database, and Overpass and OSRM
are replaced by fake answers, so the tests never need the internet.

---

## Marking scheme: where to find it

| Criterion | Where to find it |
| --- | --- |
| Functionality | Live site with HTTPS and the APK; adding, editing and deleting with permissions; the 5 spatial searches; Heritage nearby; walking directions ([A36](docs/screenshots/A36-walking-directions-osrm.png)); region insights ([A38](docs/screenshots/A38-region-insights.png)); craft trail ([A35](docs/screenshots/A35-craft-trail-best-order.png)) and saved trails ([A39](docs/screenshots/A39-my-saved-trails.png)); offline PWA ([A33](docs/screenshots/A33-pwa-offline.png), [A34](docs/screenshots/A34-pwa-azure-offline.png)); the Android app ([A40](docs/screenshots/A40-app-sort-by.png), [A42](docs/screenshots/A42-app-trail-map.png)) |
| Elegance | REST API with DRF viewsets (`heritage/views.py`); outside services behind my own API (`overpass.py`, `routing.py`); Docker with health checks, an internal network and HTTPS ([A31](docs/screenshots/A31-https-hsts-redirect.png), [A32](docs/screenshots/A32-azure-live-https.png)); GiST indexes ([A29](docs/screenshots/A29-spatial-index-query-plans.png)) |
| Innovation | Craft trail planner with PostGIS distances, the best straight-line order and an OSRM route ([A35](docs/screenshots/A35-craft-trail-best-order.png)) and My trails; OpenStreetMap heritage places saved in PostGIS; nearby alerts in the app ([A41](docs/screenshots/A41-app-nearby-alerts.png)); sorting by the last trail stop ([A40](docs/screenshots/A40-app-sort-by.png)); region insights with a shaded map ([A37](docs/screenshots/A37-region-shading-density.png)); offline search on the phone |
| Readability | Commented code; the [project structure](#project-structure) with the map code split by topic; this README, the [mobile README](mobile/README.md) and the [database schema](docs/database-schema.md); Swagger docs ([A25](docs/screenshots/A25-swagger-api-docs.png)) |
| Language features | `ST_DWithin`, `ST_Distance`, `ST_Buffer`, `ST_Contains`, `ST_Within`, `ST_Intersection`, `ST_Area` and `ST_Transform` through GeoDjango; subqueries instead of loops (`analytics.py`); `async`/`await` and `fetch` in the JavaScript; tests with mocks (`heritage/tests.py`) |

Other screenshots worth looking at: [accessibility results](docs/screenshots/A30-lighthouse-accessibility.png),
[data kept after a restart](docs/screenshots/A28-data-persists-after-restart.png) and
[spatial query plans](docs/screenshots/A29-spatial-index-query-plans.png). All of them
are in [docs/screenshots](docs/screenshots/).

---

## Deploying to Azure

`compose.deploy.yaml` is the server version of the stack, following the Lab 10
deployment. Only Nginx has a public port, the database is on an internal network,
Django runs with `DEBUG = False`, the Docker health checks use `/health/ready/`, and the
logs are rotated so they cannot fill the disk. PgAdmin is not part of it.

Migrations, static files and the sample data are run as a separate release step, not
every time the web container starts. The same project name (`-p heritage`) has to be
used every time:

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

On the server, `.env` also needs `SERVER_NAME`, `NGINX_HTTP_BIND=80` and
`NGINX_HTTPS_BIND=443`, and the domain (plus `127.0.0.1,localhost` for the health
checks) in `DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS`. See `.env.example`.

### HTTPS

On the server Nginx uses `nginx/nginx.deploy.conf.template`. Port 80 only answers the
Let's Encrypt check and the health check, and sends everything else to HTTPS. The
certificate is kept in the `letsencrypt` Docker volume. To get the first certificate,
Nginx is stopped for a moment so certbot can use port 80:

```bash
docker compose -p heritage -f compose.deploy.yaml stop nginx
docker compose -p heritage -f compose.deploy.yaml run --rm -p 80:80 certbot certonly \
  --standalone -d "$SERVER_NAME" --email you@example.com --agree-tos --no-eff-email
docker compose -p heritage -f compose.deploy.yaml up -d
```

After that, set `DJANGO_SECURE_COOKIES=True` in `.env` and run `up -d web` again.
Certificates last 90 days, so they need renewing, for example once a week:

```bash
docker compose -p heritage -f compose.deploy.yaml run --rm certbot renew \
  --webroot -w /var/www/certbot --quiet
docker compose -p heritage -f compose.deploy.yaml exec nginx nginx -s reload
```

Because the server stack expects a certificate, I use the normal stack (`compose.yaml`,
http://localhost:8000/) for working locally. To release a code change, I run `build web`,
then `migrate` and `collectstatic`, then `up -d`.

---

## Credits

The project setup is based on the CMPU4058 lab exercises (Weeks 1–11), and the mobile
app follows the Lab 11 Cordova structure. Map data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
with address lookup from Nominatim, heritage places from the
[Overpass API](https://overpass-api.de/) and walking routes from
[OSRM](https://project-osrm.org/) (the FOSSGIS server, `routing.openstreetmap.de`).

Libraries: [Django](https://www.djangoproject.com/),
[Django REST Framework](https://www.django-rest-framework.org/),
[PostGIS](https://postgis.net/), [Leaflet](https://leafletjs.com/),
[Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster),
[Bootstrap](https://getbootstrap.com/),
[djangorestframework-gis](https://github.com/openwisp/django-rest-framework-gis) and
[drf-spectacular](https://drf-spectacular.readthedocs.io/).
Docker images: Python, PostGIS, PgAdmin and Nginx.
