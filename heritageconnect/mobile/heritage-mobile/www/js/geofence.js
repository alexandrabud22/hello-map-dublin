// Geofence Manager: "Nearby alerts".
// While it is switched on, the phone keeps watching its GPS position
// (watchPosition) and tells the user when they walk close to an artisan's
// workshop, e.g. "You're 120 m from Thomas Street Textiles".
//
// The check runs on the phone against the artisans saved on the phone,
// so it also works with no internet connection (offline).
class GeofenceManager {
    constructor() {
        this.watchId = null;

        // Artisans the user is inside right now, so each one alerts once.
        this.inside = new Set();

        // Set by app.js
        this.getArtisans = () => [];
        this.onEnter = null; // (feature, distanceMetres)
        this.onMove = null;  // (lat, lng, accuracy)
        this.onError = null; // (error)
    }

    isOn() {
        return this.watchId !== null;
    }

    start() {
        if (!navigator.geolocation) {
            throw new Error("Location is not available on this device.");
        }

        this.inside.clear();

        // The phone calls checkPosition every time the position changes.
        this.watchId = navigator.geolocation.watchPosition(
            (position) => this.checkPosition(position),
            (error) => this.onError && this.onError(error),
            {
                enableHighAccuracy: true,
                maximumAge: 10000,
                timeout: 30000,
            }
        );
    }

    stop() {
        if (this.watchId !== null) {
            navigator.geolocation.clearWatch(this.watchId);
        }
        this.watchId = null;
        this.inside.clear();
    }

    checkPosition(position) {
        const { latitude, longitude, accuracy } = position.coords;

        if (this.onMove) {
            this.onMove(latitude, longitude, accuracy);
        }

        const enterMetres = CONFIG.GEOFENCE.ENTER_M;
        const exitMetres = CONFIG.GEOFENCE.EXIT_M;
        let closestNew = null;

        for (const feature of this.getArtisans()) {
            const [lng, lat] = feature.geometry.coordinates;
            const metres = distanceKm(latitude, longitude, lat, lng) * 1000;

            if (metres <= enterMetres && !this.inside.has(feature.id)) {
                // Just walked into this workshop's circle.
                this.inside.add(feature.id);
                if (!closestNew || metres < closestNew.metres) {
                    closestNew = { feature, metres };
                }
            } else if (metres > exitMetres) {
                // Walked away again (a bit further than the enter distance,
                // so GPS jumps at the edge do not alert again and again).
                this.inside.delete(feature.id);
            }
        }

        // Only one alert at a time: the closest new workshop.
        if (closestNew && this.onEnter) {
            this.onEnter(closestNew.feature, closestNew.metres);
        }
    }
}

// "09:30 - 17:00" -> "Open now" / "Closed now" (or "" if the text has
// another format, e.g. "By appointment").
function openNowText(openingHours) {
    const match = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/.exec(openingHours || "");
    if (!match) {
        return "";
    }
    const now = new Date();
    const minutesNow = now.getHours() * 60 + now.getMinutes();
    const opens = Number(match[1]) * 60 + Number(match[2]);
    const closes = Number(match[3]) * 60 + Number(match[4]);

    return minutesNow >= opens && minutesNow < closes
        ? `Open now, until ${match[3]}:${match[4]}`
        : `Closed now, opens ${match[1]}:${match[2]}`;
}

const geofence = new GeofenceManager();
