# HeritageConnect mobile app (Apache Cordova)

A hybrid Android app made from the HeritageConnect front-end with Apache Cordova,
following the Lab 11 structure. It uses the same Django/PostGIS API as the website.

The screen follows the website's layout on one scrolling page: intro, filters, map,
artisan cards and heritage route cards, in the same colours and fonts.

| Feature | How |
| --- | --- |
| Map of artisans, cultural regions and heritage routes | Leaflet (bundled in `www/lib/`, works offline), craft pins and brown clusters like the website |
| Search, craft and region filters | Filter the map markers and the artisan cards together |
| Search Nearby / Find Nearest | From a tapped map point or the phone's GPS (`cordova-plugin-geolocation`); online uses the PostGIS `nearby` / `nearest` API, offline the distance is calculated on the phone |
| Artisan details | Description, region, opening hours, tap-to-call phone, website, "Show on map" |
| Heritage routes | Route cards; tapping one zooms the map to the route |
| Heritage nearby | OpenStreetMap museums, monuments and historic sites around a workshop or the phone's GPS (`/api/v1/heritage-sites/nearby/`), 500 m / 1 km / 2 km, small dots and a search circle on the map; the last answer is saved for offline use |
| Walking directions | "Directions" in the details card: OSRM walking route from the tapped point or GPS (`/api/v1/artisans/{id}/directions/`); offline, a straight line and a time estimate worked out on the phone |
| Nearby alerts (geofencing) | The bell button on the map (under the location button) turns them on and off. The app keeps watching the GPS (`watchPosition`). Within 150 m of a workshop the phone vibrates and shows "You're 120 m from …" with its opening hours; it alerts again only after you walk 250 m away. Works offline (checks the artisans saved on the phone) |
| Craft trail | "+ Add to trail" on 2-6 makers, then "Plan walking trail": one OSRM walking route through them in the shortest order (`/api/v1/artisans/trail/`), with the distance and time |
| Sort by | Sorts the cards by name, distance from your point, distance from your last trail stop, heritage sites nearby or craft; the choice is remembered |
| Heritage score | Artisan cards show how many heritage sites are within 500 m (counted by PostGIS) |
| Online / offline | `cordova-plugin-network-information`; offline banner and last downloaded data from `localStorage` (`storage.js`) |
| Login and + Add | Token login (`/api/v1/auth/token/`); logged-in users add a workshop at the tapped point or their GPS position |

Code layout: `www/js/config.js` (settings), `storage.js` (saved data), `network.js`
(online status and API requests), `auth.js` (token login), `map.js` (Leaflet),
`geofence.js` (Nearby alerts), `app.js` (start-up and buttons).

To test the Nearby alerts on the emulator: switch them on, then in the emulator's
**Extended controls (⋯) > Location** set a point next to a workshop (for example
53.3433, -6.2830, about 100 m from Thomas Street Textiles) and press **Set location**.

## Browser preview (in Docker, Lab 11 path)

Start the main HeritageConnect stack first (`docker compose up -d` in the project folder),
then from this `mobile/` folder:

```bash
docker compose build
docker compose run --rm cordova cordova platform add browser
docker compose run --rm cordova cordova plugin add cordova-plugin-geolocation
docker compose run --rm cordova cordova plugin add cordova-plugin-network-information
docker compose run --rm cordova cordova plugin add cordova-plugin-device
docker compose run --rm cordova cordova build browser
docker compose run --rm --service-ports preview
```

Open http://localhost:8002. The preview forwards `/api/` to the local app on port 8000.

## Android APK (on the host, needs Android Studio's SDK)

```bash
cd heritage-mobile
cordova platform add android
cordova requirements android
cordova build android
cordova emulate android
```

The debug APK is written to
`heritage-mobile/platforms/android/app/build/outputs/apk/debug/app-debug.apk`.
The Android app calls the live API at
`https://heritageconnect-ab.swedencentral.cloudapp.azure.com` (allowed by CORS for the
origin `https://localhost`).
