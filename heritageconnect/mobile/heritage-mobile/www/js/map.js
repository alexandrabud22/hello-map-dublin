// Map Manager (based on Lab 11): everything drawn on the Leaflet map.
class MapManager {
    constructor() {
        this.map = null;
        this.regionsLayer = null;
        this.routesLayer = null;
        this.artisansLayer = null;
        this.searchLayer = null;
        this.markersById = {};
        this.routesById = {};

        // Set by app.js: what to do when the map is tapped / 📍 is pressed.
        this.onMapClick = null;
        this.onLocate = null;
    }

    initialize() {
        // On a phone the map sits inside a scrolling page. If one finger
        // moved the map, scrolling the page would keep grabbing the map.
        // So on touch screens: one finger scrolls the page, two fingers
        // move and zoom the map (like Google Maps on websites).
        const isTouch = "ontouchstart" in window;

        this.map = L.map("map", {
            zoomControl: true,
            dragging: !isTouch,
            touchZoom: true,
        }).setView(CONFIG.MAP.DEFAULT_CENTER, CONFIG.MAP.DEFAULT_ZOOM);

        if (isTouch) {
            this.addTwoFingerHint();
        }

        L.tileLayer(CONFIG.MAP.TILE_URL, {
            attribution: CONFIG.MAP.ATTRIBUTION,
            maxZoom: CONFIG.MAP.MAX_ZOOM,
        }).addTo(this.map);

        L.control.scale({ imperial: false, position: "bottomright" }).addTo(this.map);

        // Group close markers into numbered circles (same as the website).
        this.artisansLayer = L.markerClusterGroup
            ? L.markerClusterGroup({ showCoverageOnHover: false })
            : L.layerGroup();

        this.regionsLayer = L.layerGroup().addTo(this.map);
        this.routesLayer = L.layerGroup().addTo(this.map);
        this.artisansLayer.addTo(this.map);
        this.searchLayer = L.layerGroup().addTo(this.map);

        // 📍 button under the zoom buttons (like the website's locate button).
        const LocateControl = L.Control.extend({
            options: { position: "topleft" },
            onAdd: () => {
                const button = L.DomUtil.create("button", "locate-btn leaflet-bar");
                button.type = "button";
                button.title = "Use my location";
                button.setAttribute("aria-label", "Use my location");
                button.textContent = "📍";
                L.DomEvent.disableClickPropagation(button);
                L.DomEvent.on(button, "click", () => this.onLocate && this.onLocate());
                return button;
            },
        });
        new LocateControl().addTo(this.map);

        // Tapping the map chooses the search point (same as the website).
        this.map.on("click", (event) => {
            if (this.onMapClick) {
                this.onMapClick(event.latlng.lat, event.latlng.lng);
            }
        });

        // "More details" button inside an artisan popup opens the details card.
        // (Inline onclick is blocked by our Content Security Policy, so the
        // click is connected here when the popup opens.)
        this.map.on("popupopen", (event) => {
            const button = event.popup.getElement().querySelector(".popup-more");
            if (button) {
                button.addEventListener("click", () => {
                    app.openDetails(Number(button.dataset.id));
                });
            }
        });

        return this.map;
    }

    // Short message when someone drags the map with one finger.
    addTwoFingerHint() {
        const container = this.map.getContainer();
        const hint = document.getElementById("mapGestureHint");
        let timer = null;

        container.addEventListener("touchmove", (event) => {
            if (event.touches.length === 1) {
                hint.classList.add("visible");
                clearTimeout(timer);
                timer = setTimeout(() => hint.classList.remove("visible"), 1200);
            } else {
                hint.classList.remove("visible");
            }
        }, { passive: true });
    }

    showRegions(features) {
        this.regionsLayer.clearLayers();
        L.geoJSON(features, {
            style: { color: "#70866c", weight: 2, fillOpacity: 0.08 },
            onEachFeature: (feature, layer) => {
                layer.bindPopup(
                    `<strong>${escapeHtml(feature.properties.name)}</strong><br>` +
                    `${escapeHtml(feature.properties.artisan_count ?? 0)} artisans`
                );
            },
        }).addTo(this.regionsLayer);
    }

    showRoutes(features) {
        this.routesLayer.clearLayers();
        this.routesById = {};
        L.geoJSON(features, {
            style: { color: "#a2512e", weight: 4, dashArray: "8 6" },
            onEachFeature: (feature, layer) => {
                layer.bindPopup(`<strong>${escapeHtml(feature.properties.name)}</strong>`);
                this.routesById[feature.id] = layer;
            },
        }).addTo(this.routesLayer);
    }

    showArtisans(features) {
        this.artisansLayer.clearLayers();
        this.markersById = {};

        for (const feature of features) {
            const [lng, lat] = feature.geometry.coordinates;
            const marker = L.marker([lat, lng], {
                icon: craftIcon(feature.properties.craft_type),
                title: feature.properties.name,
            }).bindPopup(artisanPopup(feature));

            this.artisansLayer.addLayer(marker);
            this.markersById[feature.id] = marker;
        }
    }

    // Marker for the chosen search point (map tap or GPS).
    showSearchPoint(lat, lng, accuracy) {
        this.searchLayer.clearLayers();

        if (accuracy) {
            L.circle([lat, lng], {
                radius: accuracy,
                color: "#2f6f8f",
                weight: 1,
                fillOpacity: 0.12,
                interactive: false,
            }).addTo(this.searchLayer);
        }

        L.circleMarker([lat, lng], {
            radius: 8,
            color: "#fff",
            weight: 3,
            fillColor: "#2f6f8f",
            fillOpacity: 1,
        }).addTo(this.searchLayer);
    }

    // Circle showing the search radius, zoomed to fit.
    showRadius(lat, lng, radiusKm) {
        const circle = L.circle([lat, lng], {
            radius: radiusKm * 1000,
            color: "#a2512e",
            weight: 1,
            fillOpacity: 0.05,
            interactive: false,
        }).addTo(this.searchLayer);

        this.map.fitBounds(circle.getBounds(), { padding: [10, 10] });
    }

    clearSearch() {
        this.searchLayer.clearLayers();
    }

    // Open a marker's popup (zooms into its cluster first).
    focusArtisan(id) {
        const marker = this.markersById[id];
        if (!marker) {
            return;
        }
        if (this.artisansLayer.zoomToShowLayer) {
            this.artisansLayer.zoomToShowLayer(marker, () => marker.openPopup());
        } else {
            this.map.setView(marker.getLatLng(), 17);
            marker.openPopup();
        }
    }

    focusRoute(id) {
        const layer = this.routesById[id];
        if (layer) {
            this.map.fitBounds(layer.getBounds(), { padding: [20, 20] });
            layer.openPopup();
        }
    }

    center() {
        const c = this.map.getCenter();
        return { lat: c.lat, lng: c.lng };
    }
}

// Coloured pin for each craft (like the website's craft pins).
function craftIcon(craftType) {
    const style = CONFIG.CRAFTS[craftType] || CONFIG.CRAFTS.OTHER;
    return L.divIcon({
        className: "craft-marker",
        html:
            `<span class="craft-pin" style="--pin-color: ${style.color}">` +
            `<span>${style.icon}</span></span>`,
        iconSize: [34, 42],
        iconAnchor: [17, 40],
        popupAnchor: [0, -36],
    });
}

function artisanPopup(feature) {
    const p = feature.properties;
    const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;
    return (
        `<div class="popup">` +
        `<div class="popup-craft">${escapeHtml(craft.label)}</div>` +
        `<strong>${escapeHtml(p.name)}</strong><br>` +
        `${escapeHtml(p.artisan_name)}<br>` +
        `<small>${escapeHtml(p.address)}</small>` +
        `<br><button class="popup-more" type="button" data-id="${escapeHtml(feature.id)}">` +
        `More details</button>` +
        `</div>`
    );
}

// Treat names from the API as text, never as HTML.
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

const mapManager = new MapManager();
