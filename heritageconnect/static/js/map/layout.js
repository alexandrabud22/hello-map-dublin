// HeritageConnect map page - layout.js
// Page layout: phone menu, map legend, starting the map and the
// "show my location" button.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

const navToggle = document.getElementById("navToggle");
const topbar = document.querySelector(".topbar");

navToggle?.addEventListener("click", () => {
    const isOpen = topbar.classList.toggle("nav-open");

    navToggle.setAttribute("aria-expanded", String(isOpen));
    navToggle.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
});

document.querySelectorAll("#mainNav a").forEach((link) => {
    link.addEventListener("click", () => {
        document.querySelectorAll("#mainNav a")
            .forEach((a) => a.classList.remove("active"));
        link.classList.add("active");

        topbar.classList.remove("nav-open");
        navToggle?.setAttribute("aria-expanded", "false");
    });
});

const mapLegend = document.getElementById("mapLegend");
const legendToggle = document.getElementById("legendToggle");

function setLegendCollapsed(collapsed) {
    mapLegend?.classList.toggle("collapsed", collapsed);
    legendToggle?.setAttribute("aria-expanded", String(!collapsed));
}

legendToggle?.addEventListener("click", () => {
    setLegendCollapsed(!mapLegend.classList.contains("collapsed"));
});

// Start collapsed on every screen, so the panel does not cover the map
// when the page loads. "Map layers" opens it.
setLegendCollapsed(true);

// Load the regions and routes along with the workshop markers.
// Load the three layers at the same time instead of one after another.
// allSettled: if one layer fails, the others are still shown.
async function initialiseMap() {
    await Promise.allSettled([
        loadArtisans(),
        loadRegions(),
        loadRoutes(),
    ]);
}

// "Locate me" button under the zoom buttons (a custom Leaflet control).
let accuracyCircle = null;

const LocateControl = L.Control.extend({
    options: { position: "topleft" },

    onAdd() {
        const button = L.DomUtil.create("button", "locate-btn leaflet-bar");
        button.type = "button";
        button.title = "Show my location";
        button.setAttribute("aria-label", "Show my location");
        // A small drawn icon (SVG) instead of an emoji.
        button.innerHTML =
            '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" ' +
            'stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
            '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>' +
            '<path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';

        // Stop the click from also choosing a point on the map underneath.
        L.DomEvent.disableClickPropagation(button);
        L.DomEvent.on(button, "click", locateUser);

        return button;
    },
});

new LocateControl().addTo(map);

// Use the browser's GPS/location to set the search point.
function locateUser() {
    if (!navigator.geolocation) {
        setStatus("Your browser cannot share its location.");
        return;
    }

    setStatus("Finding your location...");

    navigator.geolocation.getCurrentPosition(
        (position) => {
            const { latitude, longitude, accuracy } = position.coords;

            // Show how accurate the location is as a light circle.
            if (accuracyCircle) {
                map.removeLayer(accuracyCircle);
            }
            accuracyCircle = L.circle([latitude, longitude], {
                radius: accuracy,
                color: "#2f6f8f",
                weight: 1,
                fillOpacity: 0.1,
                interactive: false,
            }).addTo(map);

            selectMapLocation(latitude, longitude);
            map.setView([latitude, longitude], 15);

            setStatus(
                `Location found (about ${Math.round(accuracy)} m). ` +
                "Use Search Nearby or Find Nearest."
            );
        },
        (error) => {
            setStatus(
                error.code === error.PERMISSION_DENIED
                    ? "Location permission was denied."
                    : "Could not find your location."
            );
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
}
