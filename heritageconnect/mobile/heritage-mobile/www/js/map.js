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

        // Set by app.js: what to do when the map is tapped / the location button is pressed.
        this.onMapClick = null;
        this.onLocate = null;
        this.onAlerts = null;
        // Set by app.js: a workshop was chosen on the map (popup opened).
        this.onSelectArtisan = null;
        this.activeId = null;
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
        // No "spider" lines when a cluster is tapped (see onClusterClick).
        this.artisansLayer = L.markerClusterGroup
            ? L.markerClusterGroup({
                showCoverageOnHover: false,
                spiderfyOnMaxZoom: false,
                zoomToBoundsOnClick: false,
                disableClusteringAtZoom: 16,
            })
            : L.layerGroup();
        this.artisansLayer.on("clusterclick", (event) => this.onClusterClick(event.layer));

        this.regionsLayer = L.layerGroup().addTo(this.map);
        this.routesLayer = L.layerGroup().addTo(this.map);
        this.artisansLayer.addTo(this.map);
        this.searchLayer = L.layerGroup().addTo(this.map);
        // Heritage places: a quiet layer of small ink dots (like the website).
        this.heritageLayer = L.layerGroup().addTo(this.map);

        // Walking directions to a workshop.
        this.directionsLayer = L.layerGroup().addTo(this.map);

        // Blue "you are here" dot used by the Nearby alerts.
        this.userLayer = L.layerGroup().addTo(this.map);

        // "✕ Hide heritage sites" button, only shown while places are shown.
        const HideControl = L.Control.extend({
            options: { position: "bottomleft" },
            onAdd: () => {
                const button = L.DomUtil.create("button", "heritage-hide-btn");
                button.type = "button";
                button.hidden = true;
                L.DomEvent.disableClickPropagation(button);
                L.DomEvent.on(button, "click", () => this.clearHeritage());
                return button;
            },
        });
        this.heritageHideButton = new HideControl().addTo(this.map).getContainer();

        // Location button under the zoom buttons (like the website's).
        const LocateControl = L.Control.extend({
            options: { position: "topleft" },
            onAdd: () => {
                const button = L.DomUtil.create("button", "locate-btn leaflet-bar");
                button.type = "button";
                button.title = "Use my location";
                button.setAttribute("aria-label", "Use my location");
                button.innerHTML = LOCATE_ICON;
                L.DomEvent.disableClickPropagation(button);
                L.DomEvent.on(button, "click", () => this.onLocate && this.onLocate());
                return button;
            },
        });
        new LocateControl().addTo(this.map);

        // Small bell under it: turns the nearby alerts (geofencing) on/off.
        const AlertsControl = L.Control.extend({
            options: { position: "topleft" },
            onAdd: () => {
                const button = L.DomUtil.create("button", "locate-btn alerts-btn leaflet-bar");
                button.type = "button";
                button.title = "Nearby alerts: off";
                button.setAttribute("aria-label", "Nearby alerts");
                button.setAttribute("aria-pressed", "false");
                button.innerHTML = BELL_ICON;
                L.DomEvent.disableClickPropagation(button);
                L.DomEvent.on(button, "click", () => this.onAlerts && this.onAlerts());
                return button;
            },
        });
        this.alertsButton = new AlertsControl().addTo(this.map).getContainer();

        // Tapping the map chooses the search point (same as the website).
        this.map.on("click", (event) => {
            if (this.onMapClick) {
                this.onMapClick(event.latlng.lat, event.latlng.lng);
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
            });
            // A function, so the popup (and its buttons) is built each
            // time it opens and the "+ Trail" text is always up to date.
            marker.bindPopup(() => artisanPopupElement(feature), this.popupOptions());

            // Opening the popup highlights the marker and its card.
            marker.on("popupopen", () => this.selectArtisan(feature.id));
            // Clusters remove and re-add markers when zooming, so put the
            // highlight back when the marker appears again.
            marker.on("add", () => this.highlightMarker(marker, feature.id === this.activeId));

            this.artisansLayer.addLayer(marker);
            this.markersById[feature.id] = marker;
            marker.feature = feature; // used by the cluster list
        }
    }

    // Shows whether the nearby alerts are on (filled bell, accent colour).
    setAlertsOn(on) {
        this.alertsButton.classList.toggle("on", on);
        this.alertsButton.setAttribute("aria-pressed", String(on));
        this.alertsButton.title = `Nearby alerts: ${on ? "on" : "off"}`;
    }

    // Popup size that fits a phone: never wider than the map minus a
    // margin, and kept clear of the zoom buttons when it pans.
    popupOptions() {
        const mapWidth = this.map.getSize().x;
        return {
            maxWidth: Math.min(260, mapWidth - 70),
            minWidth: Math.min(180, mapWidth - 90),
            // Top: keep clear of the "Tap the map…" hint. Bottom: the status.
            autoPanPaddingTopLeft: [50, 70],
            autoPanPaddingBottomRight: [20, 70],
        };
    }

    selectArtisan(id) {
        this.setActiveMarker(id);
        if (this.onSelectArtisan) {
            this.onSelectArtisan(id);
        }
    }

    // Only one highlighted marker at a time.
    setActiveMarker(id) {
        const old = this.markersById[this.activeId];
        if (old) {
            this.highlightMarker(old, false);
        }
        this.activeId = id;
        const marker = this.markersById[id];
        if (marker) {
            this.highlightMarker(marker, true);
        }
    }

    highlightMarker(marker, on) {
        const element = marker.getElement();
        if (element) {
            element.classList.toggle("is-active", on);
        }
        marker.setZIndexOffset(on ? 1000 : 0);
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
        this.clearHeritage();
    }

    // Moving "you are here" dot (Nearby alerts / geofencing).
    showUserPosition(lat, lng, accuracy) {
        this.userLayer.clearLayers();
        L.circle([lat, lng], {
            radius: accuracy || 0,
            color: "#2f6f8f",
            weight: 1,
            fillOpacity: 0.1,
            interactive: false,
        }).addTo(this.userLayer);
        L.circleMarker([lat, lng], {
            radius: 7,
            color: "#fff",
            weight: 3,
            fillColor: "#2f6f8f",
            fillOpacity: 1,
        }).addTo(this.userLayer);
    }

    clearUserPosition() {
        this.userLayer.clearLayers();
    }

    // Remove the heritage circle and dots, and hide the button again.
    clearHeritage() {
        this.heritageLayer.clearLayers();
        this.directionsLayer.clearLayers();
        this.heritageHideButton.hidden = true;
    }

    // Walking route (GeoJSON line) from the start point to a workshop.
    // A dashed line means "straight line" (no route service).
    showDirections(route, startLat, startLng) {
        this.heritageLayer.clearLayers();
        this.directionsLayer.clearLayers();

        L.geoJSON(route, { style: { color: "#fff", weight: 8, opacity: 0.9 } })
            .addTo(this.directionsLayer);
        const line = L.geoJSON(route, {
            style: {
                color: "#2f6f8f",
                weight: 5,
                dashArray: route.properties.straight_line ? "6 8" : null,
            },
        }).addTo(this.directionsLayer);

        L.circleMarker([startLat, startLng], {
            radius: 7,
            color: "#fff",
            weight: 3,
            fillColor: "#2f6f8f",
            fillOpacity: 1,
        }).addTo(this.directionsLayer);

        this.map.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 17 });

        this.heritageHideButton.textContent = "✕ Clear directions";
        this.heritageHideButton.hidden = false;
    }

    // Craft trail: blue walking line (dashed if straight lines) and a
    // numbered badge next to every workshop, like the website.
    showTrail(trail, hasStart) {
        this.map.closePopup();
        this.heritageLayer.clearLayers();
        this.directionsLayer.clearLayers();

        L.geoJSON(trail, { style: { color: "#fff", weight: 8, opacity: 0.9 } })
            .addTo(this.directionsLayer);
        const line = L.geoJSON(trail, {
            style: {
                color: "#2f6f8f",
                weight: 5,
                dashArray: trail.properties.straight_line ? "6 8" : null,
            },
        }).addTo(this.directionsLayer);

        for (const stop of trail.properties.stops) {
            L.marker([stop.lat, stop.lng], {
                icon: trailStopIcon(stop.order),
                zIndexOffset: 2000,
                interactive: false,
            }).addTo(this.directionsLayer);
        }

        if (hasStart) {
            const start = trail.properties.start;
            L.circleMarker([start.lat, start.lng], {
                radius: 7,
                color: "#fff",
                weight: 3,
                fillColor: "#2f6f8f",
                fillOpacity: 1,
            }).addTo(this.directionsLayer);
        }

        // Extra room at the top for the hint and the numbered badges.
        this.map.fitBounds(line.getBounds(), {
            paddingTopLeft: [60, 90],
            paddingBottomRight: [40, 70],
            maxZoom: 17,
        });

        this.heritageHideButton.textContent = "✕ Clear trail";
        this.heritageHideButton.hidden = false;
    }

    // Small ink dots for the OpenStreetMap heritage places (like the
    // website). Museums, castles and churches get a slightly bigger dot.
    showHeritage(features, lat, lng, radius) {
        this.heritageLayer.clearLayers();

        // Soft dashed circle showing the search radius (like the website).
        L.circle([lat, lng], {
            radius: Number(radius),
            color: CONFIG.HERITAGE_COLOR,
            weight: 1,
            dashArray: "4 6",
            fillOpacity: 0.03,
            interactive: false,
        }).addTo(this.heritageLayer);

        for (const feature of features) {
            const [lng, lat] = feature.geometry.coordinates;
            const p = feature.properties;
            const isLandmark = CONFIG.HERITAGE_LANDMARKS.includes(p.category);

            L.circleMarker([lat, lng], {
                radius: isLandmark ? 7 : 5,
                color: "#fff",
                weight: 2,
                fillColor: CONFIG.HERITAGE_COLOR,
                fillOpacity: 0.85,
            })
                .bindPopup(
                    `<strong>${escapeHtml(p.name)}</strong><br>` +
                    `${escapeHtml(p.category_display)} · ${formatMetres(p.distance_m)}`
                )
                .addTo(this.heritageLayer);
        }

        this.heritageHideButton.textContent =
            `✕ Hide ${features.length} heritage site${features.length === 1 ? "" : "s"}`;
        this.heritageHideButton.hidden = false;
    }

    // Zoom to a workshop and open its popup. At zoom 17 there are no
    // clusters, so the popup is opened at the workshop's position.
    // Opens the marker's own popup (not a copy), so the pin stays
    // visible under it and gets highlighted.
    focusArtisan(id) {
        const marker = this.markersById[id];
        if (!marker) {
            return;
        }
        this.map.setView(marker.getLatLng(), 17, { animate: false });
        // If the marker is still inside a cluster, wait until it is shown.
        if (this.artisansLayer.zoomToShowLayer) {
            this.artisansLayer.zoomToShowLayer(marker, () => marker.openPopup());
        } else {
            marker.openPopup();
        }
    }

    // Used by the cluster list (workshops on almost the same spot).
    openArtisanPopup(marker) {
        L.popup(this.popupOptions())
            .setLatLng(marker.getLatLng())
            .setContent(artisanPopupElement(marker.feature))
            .openOn(this.map);
        this.selectArtisan(marker.feature.id);
    }

    // Tapping a cluster: zoom in until the pins separate. If the workshops
    // are almost on the same spot, show a short list of them instead.
    onClusterClick(cluster) {
        const bounds = cluster.getBounds();
        const sizeInMetres = this.map.distance(bounds.getSouthWest(), bounds.getNorthEast());

        if (sizeInMetres > 60 && this.map.getZoom() < this.map.getMaxZoom()) {
            this.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
            return;
        }

        const box = document.createElement("div");
        box.className = "cluster-list";
        box.innerHTML = `<strong>${cluster.getChildCount()} artisans here</strong>`;

        for (const marker of cluster.getAllChildMarkers()) {
            const p = marker.feature.properties;
            const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "cluster-list-item";
            button.innerHTML =
                `<span class="cluster-list-icon" style="background:${craft.color}">${craft.icon}</span>` +
                `<span><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(craft.label)}</small></span>`;
            button.addEventListener("click", () => this.openArtisanPopup(marker));
            box.appendChild(button);
        }

        L.popup().setLatLng(cluster.getLatLng()).setContent(box).openOn(this.map);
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

// Artisan popup built as an element (not an HTML string), so the
// buttons can get click listeners. Inline onclick is blocked by our
// Content Security Policy.
function artisanPopupElement(feature) {
    const p = feature.properties;
    const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;
    const inTrail = app.trailIds.includes(feature.id);

    const box = document.createElement("div");
    box.className = "popup";
    box.innerHTML =
        `<div class="popup-craft">${escapeHtml(craft.label)}</div>` +
        `<strong>${escapeHtml(p.name)}</strong>` +
        `<div class="popup-line">${escapeHtml(p.artisan_name)}</div>` +
        `<div class="popup-line popup-address">${escapeHtml(p.address)}</div>` +
        `<div class="popup-buttons">` +
        `<button class="popup-more" type="button">Details</button>` +
        `<button class="popup-trail${inTrail ? " in-trail" : ""}" type="button">` +
        `${inTrail ? "✓ In trail" : "+ Trail"}</button>` +
        `<button class="popup-list" type="button">List ↓</button>` +
        `</div>`;

    box.querySelector(".popup-more").addEventListener("click", () => app.openDetails(feature.id));
    box.querySelector(".popup-list").addEventListener("click", () => app.showCardInList(feature.id));
    box.querySelector(".popup-trail").addEventListener("click", (event) => {
        app.toggleTrailStop(feature.id);
        const added = app.trailIds.includes(feature.id);
        event.target.classList.toggle("in-trail", added);
        event.target.textContent = added ? "✓ In trail" : "+ Trail";
    });

    // Taps inside the popup must not reach the map (that would move
    // the search point).
    L.DomEvent.disableClickPropagation(box);
    return box;
}

// Small drawn icons (SVG, not emoji) for the map buttons. currentColor
// makes them follow the button's text colour.
const LOCATE_ICON =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
    '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>' +
    '<path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';

const BELL_ICON =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';

// Blue numbered badge next to a trail stop (offset so the craft pin
// underneath can still be seen).
function trailStopIcon(number) {
    return L.divIcon({
        className: "trail-stop-marker",
        html: `<span>${number}</span>`,
        iconSize: [24, 24],
        iconAnchor: [-6, 44],
    });
}

// 450 -> "450 m", 1500 -> "1.5 km"
function formatMetres(metres) {
    const value = Number(metres);
    return value < 1000 ? `${Math.round(value)} m` : `${(value / 1000).toFixed(1)} km`;
}

// 45 -> "45 min", 125 -> "2 h 5 min"
function formatMinutes(minutes) {
    const value = Math.round(Number(minutes));
    if (value < 60) {
        return `${value} min`;
    }
    const rest = value % 60;
    return `${Math.floor(value / 60)} h${rest ? ` ${rest} min` : ""}`;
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
