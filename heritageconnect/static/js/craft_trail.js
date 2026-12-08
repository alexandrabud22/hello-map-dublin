// Craft trail page (/heritage/trail/?stops=3,7,12).
//
// The makers are chosen on the main map with "+ Add to trail". This page
// asks our API for the walking trail (/api/v1/artisans/trail/): Django
// finds the shortest order of the stops (PostGIS distances) and OSRM gives the
// street route. The stops (and an optional start point) are kept in the
// page link, so a refresh or a shared link shows the same trail.

const MIN_STOPS = 2;
const MAX_STOPS = 6;
// Same key as static/js/map/shared.js, so both pages share the chosen makers.
const TRAIL_STORAGE_KEY = "heritage-trail";
// Same terracotta as the rest of the site.
const ROUTE_COLOUR = "#a2512e";

// Same craft colours and pins as the map page (static/js/map/setup.js).
const CRAFT_STYLES = {
    POTTERY: { color: "#a2512e", icon: "🏺" },
    WEAVING: { color: "#6b7f3a", icon: "🧶" },
    WOODCARVING: { color: "#7a5230", icon: "🪵" },
    TEXTILES: { color: "#8c3f6b", icon: "🧵" },
    JEWELLERY: { color: "#b08a1f", icon: "💍" },
    LEATHER: { color: "#5a4a3f", icon: "👞" },
    PAINTING: { color: "#2f6f8f", icon: "🎨" },
    OTHER: { color: "#6b6259", icon: "✦" },
};

// Phone menu button (same as the map page).
const navToggle = document.getElementById("navToggle");
const topbar = document.querySelector(".topbar");
navToggle?.addEventListener("click", () => {
    const isOpen = topbar.classList.toggle("nav-open");
    navToggle.setAttribute("aria-expanded", String(isOpen));
    navToggle.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
});

const summaryBox = document.getElementById("trailSummary");
const stepsList = document.getElementById("trailSteps");
const startText = document.getElementById("trailStartText");
const startHereBtn = document.getElementById("startHereBtn");
const startFirstBtn = document.getElementById("startFirstBtn");
const copyLinkBtn = document.getElementById("copyLinkBtn");

// ---------- Small helpers (same as static/js/map/shared.js) ----------

function escapeHtml(value) {
    if (value === null || value === undefined) {
        return "";
    }
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// 25 -> "25 min", 125 -> "2 h 5 min"
function formatMinutes(minutes) {
    const value = Math.round(Number(minutes));
    if (value < 60) {
        return `${value} min`;
    }
    const rest = value % 60;
    return `${Math.floor(value / 60)} h${rest ? ` ${rest} min` : ""}`;
}

// 450 -> "450 m", 1500 -> "1.5 km"
function formatMetres(metres) {
    const value = Number(metres);
    return value < 1000 ? `${Math.round(value)} m` : `${(value / 1000).toFixed(1)} km`;
}

// localStorage can throw (private mode), so it never stops the page.
function saveStops(ids) {
    try {
        localStorage.setItem(TRAIL_STORAGE_KEY, JSON.stringify(ids));
    } catch (error) {
        // Not important: the stops are still in the link.
    }
}

function savedStops() {
    try {
        const ids = JSON.parse(localStorage.getItem(TRAIL_STORAGE_KEY) || "[]");
        return Array.isArray(ids) ? ids.map(Number).filter(Number.isInteger) : [];
    } catch (error) {
        return [];
    }
}

// ---------- Trail state (read from the link) ----------

const params = new URLSearchParams(window.location.search);

// "3,7,12" -> [3, 7, 12]. Without ?stops= use the makers chosen on the map.
let stopIds = (params.get("stops") || "")
    .split(",")
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);
if (!stopIds.length) {
    stopIds = savedStops();
}
stopIds = [...new Set(stopIds)].slice(0, MAX_STOPS);

// Optional start point: ?start=53.34,-6.26
let startPoint = null;
const startParam = (params.get("start") || "").split(",").map(Number);
if (startParam.length === 2 && startParam.every(Number.isFinite)) {
    startPoint = { lat: startParam[0], lng: startParam[1] };
}

// Keeps the link (and the saved list) up to date without reloading.
function updateLink() {
    const query = new URLSearchParams();
    if (stopIds.length) {
        query.set("stops", stopIds.join(","));
    }
    if (startPoint) {
        query.set("start", `${startPoint.lat.toFixed(5)},${startPoint.lng.toFixed(5)}`);
    }
    history.replaceState(null, "", `${window.location.pathname}?${query}`);
    saveStops(stopIds);
}

// ---------- Map ----------

const map = L.map("trailMap", { scrollWheelZoom: false }).setView([53.3498, -6.2603], 13);
map.on("click focus", () => map.scrollWheelZoom.enable());
map.on("mouseout blur", () => map.scrollWheelZoom.disable());

// Same OpenStreetMap street map as the map page.
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' +
        " · Routes: OSRM",
    maxZoom: 19,
    crossOrigin: true,
}).addTo(map);
L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);

const trailLayer = L.layerGroup().addTo(map);
const stopMarkers = {};

// The other makers: the same craft pins and clusters as the map page.
// The trail stops are in trailLayer (never clustered), so they stay visible.
const othersLayer = (
    typeof L.markerClusterGroup === "function"
        ? L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 45,
            spiderfyOnMaxZoom: false,
            zoomToBoundsOnClick: false,
            disableClusteringAtZoom: 16,
        })
        : L.layerGroup()
).addTo(map);

// Clicking a cluster: zoom in, or list the makers if they are on almost
// the same spot (same as static/js/map/shared.js).
othersLayer.on("clusterclick", (event) => {
    const cluster = event.layer;
    const bounds = cluster.getBounds();
    const sizeInMetres = map.distance(bounds.getSouthWest(), bounds.getNorthEast());

    if (sizeInMetres > 60 && map.getZoom() < map.getMaxZoom()) {
        map.fitBounds(bounds, { padding: [60, 60], maxZoom: 17 });
        return;
    }

    const box = document.createElement("div");
    box.className = "cluster-list";
    box.innerHTML = `<h3>${cluster.getChildCount()} artisans here</h3>`;
    for (const marker of cluster.getAllChildMarkers()) {
        const p = marker.feature.properties;
        const style = CRAFT_STYLES[p.craft_type] || CRAFT_STYLES.OTHER;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cluster-list-item";
        button.innerHTML =
            `<span class="cluster-list-icon" style="background: ${style.color}">${style.icon}</span>` +
            `<span><strong>${escapeHtml(p.name)}</strong>` +
            `<small>${escapeHtml(p.craft_type_display)}</small></span>`;
        button.addEventListener("click", () => {
            L.popup()
                .setLatLng(marker.getLatLng())
                .setContent(makerPopup(marker.feature.id, p.name, `${p.craft_type_display} · ${p.address}`))
                .openOn(map);
        });
        box.appendChild(button);
    }
    L.DomEvent.disableClickPropagation(box);
    L.popup().setLatLng(cluster.getLatLng()).setContent(box).openOn(map);
});
let allArtisans = [];

// "Show other makers" switch on the map (top-right).
const OthersControl = L.Control.extend({
    options: { position: "topright" },
    onAdd() {
        const box = L.DomUtil.create("label", "trail-others-control");
        box.innerHTML = `<input type="checkbox" checked> Show other makers`;
        L.DomEvent.disableClickPropagation(box);
        box.querySelector("input").addEventListener("change", (event) => {
            if (event.target.checked) {
                othersLayer.addTo(map);
            } else {
                othersLayer.remove();
            }
        });
        return box;
    },
});
new OthersControl().addTo(map);

// The craft pin from the map page, with the stop number on a small badge.
function stopIcon(stop) {
    const style = CRAFT_STYLES[stop.craft_type] || CRAFT_STYLES.OTHER;
    return L.divIcon({
        className: "craft-marker trail-stop-pin",
        html:
            `<span class="craft-pin" style="--pin-color: ${style.color}">` +
            `<span>${style.icon}</span></span>` +
            `<span class="trail-stop-number">${stop.order}</span>`,
        iconSize: [34, 34],
        iconAnchor: [17, 40],
        popupAnchor: [0, -36],
    });
}

function drawTrail(trail, keepView = false) {
    trailLayer.clearLayers();
    const t = trail.properties;

    // White outline under the line so it is readable on any background.
    L.geoJSON(trail, { style: { color: "#ffffff", weight: 9, opacity: 0.9 } }).addTo(trailLayer);
    const line = L.geoJSON(trail, {
        style: {
            color: ROUTE_COLOUR,
            weight: 5,
            // Dashed when the route service was not available.
            dashArray: t.straight_line ? "6 9" : null,
        },
    }).addTo(trailLayer);

    if (startPoint) {
        L.circleMarker([t.start.lat, t.start.lng], {
            radius: 8,
            color: "#ffffff",
            weight: 3,
            fillColor: "#7d3a1d",
            fillOpacity: 1,
        })
            .bindTooltip("Start")
            .addTo(trailLayer);
    }

    for (const stop of t.stops) {
        stopMarkers[stop.id] = L.marker([stop.lat, stop.lng], {
            icon: stopIcon(stop),
            title: `${stop.order}. ${stop.name}`,
            zIndexOffset: 1000, // always above the other makers' pins
            keyboard: true,
        })
            .bindPopup(() => makerPopup(stop.id, `${stop.order}. ${stop.name}`,
                `${stop.craft_type_display} · ${stop.address}`))
            .addTo(trailLayer);
    }

    // After a change made on the map, only move the map if the new trail
    // does not fit in the current view.
    if (keepView && map.getBounds().contains(line.getBounds())) {
        return;
    }
    // Extra room at the top: the pins stand about 50px above their point.
    map.fitBounds(line.getBounds(), {
        paddingTopLeft: [40, 70],
        paddingBottomRight: [40, 30],
        maxZoom: 17,
    });
}

// ---------- Other makers (add or remove stops on this map) ----------

function artisanById(id) {
    return allArtisans.find((feature) => feature.id === Number(id));
}

// Popup for a maker: "+ Add to trail" or "Remove from trail".
function makerPopup(id, title, details) {
    const inTrail = stopIds.includes(Number(id));
    const full = !inTrail && stopIds.length >= MAX_STOPS;

    const box = document.createElement("div");
    box.className = "trail-maker-popup";
    box.innerHTML =
        `<strong>${escapeHtml(title)}</strong>` +
        `<span>${escapeHtml(details)}</span>` +
        `<button type="button" class="trail-toggle-btn${inTrail ? "" : " in-trail"}"${full ? " disabled" : ""}>` +
        `${inTrail ? "Remove from trail" : full ? `Trail is full (${MAX_STOPS})` : "+ Add to trail"}</button>`;

    box.querySelector("button").addEventListener("click", () => {
        map.closePopup();
        if (inTrail) {
            stopIds = stopIds.filter((stopId) => stopId !== Number(id));
        } else {
            stopIds.push(Number(id));
        }
        loadTrail(true);
    });
    L.DomEvent.disableClickPropagation(box);
    return box;
}

// Craft pin (same as craftIcon() in static/js/map/setup.js).
function craftIcon(craftType) {
    const style = CRAFT_STYLES[craftType] || CRAFT_STYLES.OTHER;
    return L.divIcon({
        className: "craft-marker",
        html:
            `<span class="craft-pin" style="--pin-color: ${style.color}">` +
            `<span>${style.icon}</span></span>`,
        iconSize: [34, 34],
        iconAnchor: [17, 40],
        popupAnchor: [0, -36],
    });
}

// A pin for every maker that is not a stop.
function drawOthers() {
    othersLayer.clearLayers();
    for (const feature of allArtisans) {
        if (stopIds.includes(feature.id)) {
            continue;
        }
        const p = feature.properties;
        const [lng, lat] = feature.geometry.coordinates;
        const marker = L.marker([lat, lng], {
            icon: craftIcon(p.craft_type),
            title: p.name,
        }).bindPopup(() => makerPopup(feature.id, p.name, `${p.craft_type_display} · ${p.address}`));
        marker.feature = feature; // used by the cluster list
        othersLayer.addLayer(marker);
    }
}

// With fewer than 2 stops there is no route yet: show the chosen maker
// (if any) as stop 1 so the user can see where the trail will begin.
function drawSingleStop() {
    trailLayer.clearLayers();
    const feature = artisanById(stopIds[0]);
    if (!feature) {
        return;
    }
    const p = feature.properties;
    const [lng, lat] = feature.geometry.coordinates;
    stopMarkers[feature.id] = L.marker([lat, lng], {
        icon: stopIcon({ order: 1, craft_type: p.craft_type }),
        title: `1. ${p.name}`,
        zIndexOffset: 1000,
    })
        .bindPopup(() => makerPopup(feature.id, `1. ${p.name}`, `${p.craft_type_display} · ${p.address}`))
        .addTo(trailLayer);
}

async function loadArtisans() {
    try {
        const response = await fetch("/api/v1/artisans/?page_size=500");
        const data = await response.json();
        // Paged answer: the GeoJSON is inside "results" (as in static/js/map/shared.js).
        allArtisans = data.results?.features || data.features || [];
    } catch (error) {
        allArtisans = []; // offline: only the trail itself is shown
    }
    drawOthers();
    if (stopIds.length < MIN_STOPS) {
        drawSingleStop();
        showAllMakers();
    }
}

// No trail yet: zoom to all the makers so the user can pick some.
function showAllMakers() {
    if (!allArtisans.length) {
        return;
    }
    const bounds = L.latLngBounds(allArtisans.map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]]));
    map.fitBounds(bounds, { padding: [30, 30] });
}

// ---------- Steps list and summary ----------

function renderTrail(trail) {
    const t = trail.properties;

    summaryBox.innerHTML =
        `<strong>${formatMetres(t.distance_m)}</strong> · ` +
        `<strong>about ${formatMinutes(t.duration_min)}</strong> walk · ${t.stops.length} makers` +
        (t.straight_line
            ? `<span class="trail-total-note">Route service busy: straight lines shown.</span>`
            : "");

    stepsList.innerHTML = t.stops.map((stop) => `
        <div class="result-item trail-stop-card" data-id="${stop.id}" tabindex="0"
             aria-label="Show stop ${stop.order}, ${escapeHtml(stop.name)}, on the map">
            <div class="result-category">
                Stop ${stop.order} · ${escapeHtml(stop.craft_type_display)}
            </div>
            <h3>${escapeHtml(stop.name)}</h3>
            <p class="artisan-name">${escapeHtml(stop.artisan_name)}</p>
            <p class="result-address">${escapeHtml(stop.address)}</p>
            ${stop.opening_hours ? `<p>Open ${escapeHtml(stop.opening_hours)}</p>` : ""}
            <div class="result-footer">
                <span>${stop.leg_distance_m
                    ? `${formatMetres(stop.leg_distance_m)} · ${formatMinutes(stop.leg_duration_min)} from ${stop.order === 1 ? "the start" : `stop ${stop.order - 1}`}`
                    : "First stop"}</span>
                <button type="button" class="trail-toggle-btn trail-step-remove" data-id="${stop.id}"
                        aria-label="Remove ${escapeHtml(stop.name)} from the trail">Remove</button>
            </div>
        </div>
    `).join("");
}

function showMessage(html) {
    drawSingleStop();
    summaryBox.innerHTML = html;
    stepsList.innerHTML = "";
}

// Counts requests, so an older answer cannot replace a newer one when
// stops are added quickly.
let trailRequest = 0;

// ---------- Load the trail from the API ----------

async function loadTrail(keepView = false) {
    updateLink();
    drawOthers();
    const thisRequest = ++trailRequest;

    if (stopIds.length < MIN_STOPS) {
        showMessage(
            `<strong>${stopIds.length ? "Add one more maker." : `Pick ${MIN_STOPS}–${MAX_STOPS} makers.`}</strong>` +
            `<span>Click a maker on the map and press <em>+ Add to trail</em>.</span>`
        );
        return;
    }

    summaryBox.textContent = "Planning your trail…";

    const query = new URLSearchParams({ ids: stopIds.join(",") });
    if (startPoint) {
        query.set("lat", startPoint.lat);
        query.set("lng", startPoint.lng);
    }

    try {
        const response = await fetch(`/api/v1/artisans/trail/?${query}`);
        const data = await response.json();
        if (thisRequest !== trailRequest) {
            return; // the stops changed while waiting
        }
        if (!response.ok) {
            // 400/404 from the API: e.g. a maker was deleted or is too far.
            // DRF sends {"detail": "..."} or {"ids": "..."}: show the first message.
            const message = data.detail || Object.values(data).flat()[0] || "Please change the makers.";
            showMessage(`<strong>Could not plan this trail.</strong><span>${escapeHtml(message)}</span>`);
            return;
        }
        drawTrail(data, keepView);
        renderTrail(data);
    } catch (error) {
        showMessage(
            "<strong>No connection.</strong>" +
            "<span>Planning a trail needs the internet. A trail you opened before still works offline.</span>"
        );
    }
}

// ---------- Buttons ----------

function showStopOnMap(id) {
    const marker = stopMarkers[id];
    if (!marker) {
        return;
    }
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 16));
    marker.openPopup();
    document.getElementById("trailMap").scrollIntoView({ behavior: "smooth", block: "center" });
}

stepsList.addEventListener("click", (event) => {
    const remove = event.target.closest(".trail-step-remove");
    if (remove) {
        stopIds = stopIds.filter((id) => id !== Number(remove.dataset.id));
        loadTrail();
        return;
    }
    const card = event.target.closest(".trail-stop-card");
    if (card) {
        showStopOnMap(card.dataset.id);
    }
});

// Enter on a focused card does the same as a click.
stepsList.addEventListener("keydown", (event) => {
    const card = event.target.closest(".trail-stop-card");
    if (event.key === "Enter" && card && event.target === card) {
        showStopOnMap(card.dataset.id);
    }
});

function showStartButtons() {
    startHereBtn.hidden = Boolean(startPoint);
    startFirstBtn.hidden = !startPoint;
    startText.textContent = startPoint
        ? "Starts from your location, then the stops closest together."
        : "Ordered so the stops are closest together.";
}

startHereBtn.addEventListener("click", () => {
    if (!navigator.geolocation) {
        startText.textContent = "Location is not available in this browser.";
        return;
    }
    startText.textContent = "Finding your location…";
    navigator.geolocation.getCurrentPosition(
        (position) => {
            startPoint = { lat: position.coords.latitude, lng: position.coords.longitude };
            showStartButtons();
            loadTrail();
        },
        () => {
            startText.textContent = "Location permission was denied. Ordered so the stops are closest together.";
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
});

startFirstBtn.addEventListener("click", () => {
    startPoint = null;
    showStartButtons();
    loadTrail();
});

copyLinkBtn.addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(window.location.href);
        copyLinkBtn.textContent = "Link copied";
    } catch (error) {
        copyLinkBtn.textContent = "Copy the address bar link";
    }
    setTimeout(() => {
        copyLinkBtn.textContent = "Copy trail link";
    }, 2500);
});

// ---------- My trails (saved trails, only when logged in) ----------

const loggedIn = document.body.dataset.loggedIn === "true";
const savedTrailsBox = document.getElementById("savedTrails");
const saveForm = document.getElementById("saveTrailForm");
const saveMessage = document.getElementById("saveTrailMessage");

// Django needs the CSRF token for POST and DELETE with a session login.
function getCookie(name) {
    const match = document.cookie
        .split(";")
        .map((cookie) => cookie.trim())
        .find((cookie) => cookie.startsWith(`${name}=`));
    return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

function apiHeaders() {
    return {
        "Content-Type": "application/json",
        "X-CSRFToken": getCookie("csrftoken") || "",
    };
}

// The "Log in" link brings the user back to this same trail.
const loginLink = document.getElementById("loginToSave");
if (loginLink) {
    loginLink.href += `?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
}

let savedTrails = [];

async function loadSavedTrails() {
    if (!loggedIn) {
        return;
    }
    try {
        const response = await fetch("/api/v1/trails/?page_size=50");
        if (!response.ok) {
            throw new Error();
        }
        const data = await response.json();
        savedTrails = data.results || data;
        renderSavedTrails();
    } catch (error) {
        savedTrailsBox.innerHTML = `<p class="save-trail-message">Could not load your trails.</p>`;
    }
}

function renderSavedTrails() {
    if (!savedTrails.length) {
        savedTrailsBox.innerHTML = `<p class="save-trail-message">No saved trails yet.</p>`;
        return;
    }
    savedTrailsBox.innerHTML = savedTrails.map((trail) => `
        <div class="result-item saved-trail-card">
            <div class="result-category">
                ${trail.stop_names.length} makers${trail.start_point ? " · own start point" : ""}
            </div>
            <h3>${escapeHtml(trail.name)}</h3>
            <p>${trail.stop_names.map(escapeHtml).join(", ")}</p>
            <p class="result-address">Saved ${new Date(trail.created_at).toLocaleDateString()}</p>
            <div class="result-footer">
                <button type="button" class="trail-toggle-btn in-trail saved-trail-open" data-id="${trail.id}">
                    Open
                </button>
                <button type="button" class="trail-toggle-btn saved-trail-delete" data-id="${trail.id}"
                        aria-label="Delete the trail ${escapeHtml(trail.name)}">Delete</button>
            </div>
        </div>
    `).join("");
}

// Save the trail that is on the map now.
saveForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (stopIds.length < MIN_STOPS) {
        saveMessage.textContent = `Add at least ${MIN_STOPS} makers before saving.`;
        return;
    }
    const body = {
        name: document.getElementById("trailName").value,
        artisans: stopIds,
    };
    if (startPoint) {
        body.start_lat = Number(startPoint.lat.toFixed(6));
        body.start_lng = Number(startPoint.lng.toFixed(6));
    }

    try {
        const response = await fetch("/api/v1/trails/", {
            method: "POST",
            headers: apiHeaders(),
            body: JSON.stringify(body),
        });
        const data = await response.json();
        if (!response.ok) {
            const message = data.detail || Object.values(data).flat()[0];
            saveMessage.textContent = message || "Could not save the trail.";
            return;
        }
        saveMessage.textContent = `Saved "${data.name}".`;
        saveForm.reset();
        savedTrails.unshift(data);
        renderSavedTrails();
    } catch (error) {
        saveMessage.textContent = "Saving needs an internet connection.";
    }
});

savedTrailsBox?.addEventListener("click", async (event) => {
    const open = event.target.closest(".saved-trail-open");
    const remove = event.target.closest(".saved-trail-delete");
    const trail = savedTrails.find((t) => t.id === Number((open || remove)?.dataset.id));
    if (!trail) {
        return;
    }

    if (open) {
        // Show the saved trail: same makers and start point as when saved.
        stopIds = trail.artisans.slice(0, MAX_STOPS);
        startPoint = trail.start_point
            ? { lat: trail.start_point[0], lng: trail.start_point[1] }
            : null;
        showStartButtons();
        await loadTrail();
        saveMessage.textContent = `Showing "${trail.name}".`;
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
    }

    if (!window.confirm(`Delete the trail "${trail.name}"? This cannot be undone.`)) {
        return;
    }
    try {
        const response = await fetch(`/api/v1/trails/${trail.id}/`, {
            method: "DELETE",
            headers: apiHeaders(),
        });
        if (!response.ok) {
            throw new Error();
        }
        savedTrails = savedTrails.filter((t) => t.id !== trail.id);
        renderSavedTrails();
        saveMessage.textContent = `Deleted "${trail.name}".`;
    } catch (error) {
        saveMessage.textContent = "Could not delete the trail.";
    }
});

showStartButtons();
loadTrail();
loadArtisans();
loadSavedTrails();
