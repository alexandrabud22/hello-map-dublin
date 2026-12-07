// HeritageConnect map page - heritage-nearby.js
// Heritage nearby: OpenStreetMap heritage places (Overpass API,
// saved in PostGIS) around a workshop.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// ---------- Heritage nearby (OpenStreetMap places, Overpass API) ----------
// Django downloads the places from Overpass once and saves them in PostGIS
// (see heritage/overpass.py). The map only asks our own API.
// The places are only shown when the user asks (button in an artisan
// popup), so the map stays clean and the artisans stay the main thing.

const HERITAGE_COLOR = "#3d3631";

// Museums, galleries, castles, churches and archaeology get a bigger dot.
const HERITAGE_LANDMARKS = ["MUSEUM", "GALLERY", "CASTLE", "CHURCH", "ARCHAEOLOGY"];

// The search circle and the places found.
const heritageLayer = L.layerGroup().addTo(map);

// "✕ Hide heritage sites" button under the map buttons (top-left).
// It only appears while heritage places are shown. Not bottom-left:
// on phones the status message sits there.
const HeritageHideControl = L.Control.extend({
    options: { position: "topleft" },

    onAdd: function () {
        const button = L.DomUtil.create("button", "heritage-hide-btn");
        button.type = "button";
        button.hidden = true;

        // Clicking the button must not also click the map underneath.
        L.DomEvent.disableClickPropagation(button);
        L.DomEvent.on(button, "click", clearHeritageSites);
        return button;
    },
});

const heritageHideButton =
    new HeritageHideControl().addTo(map).getContainer();

// On phones the button goes into the bar under the map (next to "Reset
// map"), so it never covers a popup on the small map. On wider screens it
// stays on the map, under the location button.
const phoneLayout = window.matchMedia("(max-width: 820px)");

function placeHideButton() {
    if (phoneLayout.matches) {
        document.getElementById("explore").appendChild(heritageHideButton);
    } else {
        map._controlCorners.topleft.appendChild(heritageHideButton);
    }
}

placeHideButton();
phoneLayout.addEventListener("change", placeHideButton);

// Walking directions drawn on the map (see showDirections).
const directionsLayer = L.layerGroup().addTo(map);

// Remove the heritage places and the directions, and hide the button.
function clearHeritageSites() {
    heritageLayer.clearLayers();
    directionsLayer.clearLayers();
    heritageHideButton.hidden = true;

    // Also close the "2.3 km · 31 min" summary and put the normal status
    // back, so nothing still talks about the route or places just cleared.
    document.querySelector(".directions-popup") && map.closePopup();
    if (/^Walking route|heritage sites? within/.test(mapStatus.textContent)) {
        setStatus(`${artisanData.length} artisans loaded`);
    }
}

// Show the bottom-left button with a label, e.g. "✕ Clear directions".
function showClearButton(label) {
    heritageHideButton.textContent = label;
    heritageHideButton.hidden = false;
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
    return value < 1000
        ? `${Math.round(value)} m`
        : `${(value / 1000).toFixed(1)} km`;
}

// Extra part of the artisan popup: button + radius + empty list.
// The workshop's position is kept in data- attributes for the search.
function heritagePopupSection(feature) {
    const coordinates = feature.geometry?.coordinates;

    if (!coordinates) {
        return "";
    }

    return `
        <div class="popup-heritage"
             data-lat="${coordinates[1]}"
             data-lng="${coordinates[0]}">
            <div class="popup-heritage-controls">
                <button type="button" class="popup-heritage-btn">
                    🏛 Heritage nearby
                </button>
                <select class="popup-heritage-radius" aria-label="Heritage search radius">
                    <option value="500">500 m</option>
                    <option value="1000">1 km</option>
                    <option value="2000">2 km</option>
                </select>
            </div>
            <ul class="popup-heritage-list"></ul>

            <button type="button" class="popup-directions-btn"
                    data-artisan-id="${escapeHtml(feature.id)}">
                Walking directions
            </button>
            <p class="popup-directions-result"></p>
        </div>
    `;
}

// One heritage place: a small ink dot, name on hover, details on click.
function heritageMarker(feature) {
    const coordinates = feature.geometry.coordinates;
    const properties = feature.properties;
    const isLandmark = HERITAGE_LANDMARKS.includes(properties.category);

    return L.circleMarker(
        [coordinates[1], coordinates[0]],
        {
            radius: isLandmark ? 7 : 5,
            color: "#ffffff",
            weight: 2,
            fillColor: HERITAGE_COLOR,
            fillOpacity: 0.9,
        }
    ).bindTooltip(escapeHtml(properties.name), {
        direction: "top",
        offset: [0, -6],
        className: "heritage-tooltip",
    }).bindPopup(`
        <h3>${escapeHtml(properties.name)}</h3>
        <p>${escapeHtml(properties.category_display)} · ${formatMetres(properties.distance_m)}</p>
        <p>
            <a href="${escapeHtml(properties.osm_url)}" target="_blank" rel="noopener">
                View on OpenStreetMap
            </a>
        </p>
    `);
}

// Draw the search circle around the workshop and the places inside it.
function drawHeritageSites(lat, lng, radius, features) {
    heritageLayer.clearLayers();

    L.circle([lat, lng], {
        radius: Number(radius),
        color: HERITAGE_COLOR,
        weight: 1,
        dashArray: "4 6",
        fillOpacity: 0.03,
        interactive: false,
    }).addTo(heritageLayer);

    features.forEach((feature) => {
        heritageMarker(feature).addTo(heritageLayer);
    });

    // Show the hide button with the number of places.
    showClearButton(
        `✕ Hide ${features.length} heritage site${features.length === 1 ? "" : "s"}`
    );
}

// Popup button: find heritage places around this workshop.
async function showHeritageNearby(box, popup) {
    const list = box.querySelector(".popup-heritage-list");
    const radius = box.querySelector(".popup-heritage-radius").value;
    const lat = Number(box.dataset.lat);
    const lng = Number(box.dataset.lng);

    list.innerHTML = "<li>Searching OpenStreetMap…</li>";
    popup.update();

    try {
        const response = await fetch(
            `/api/v1/heritage-sites/nearby/?lat=${lat}&lng=${lng}&radius_m=${radius}`
        );
        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error?.message || "Unable to load heritage sites."
            );
        }

        const features = data.features || [];
        drawHeritageSites(lat, lng, radius, features);

        if (features.length === 0) {
            list.innerHTML =
                `<li>No heritage sites within ${formatMetres(radius)}.</li>`;
        } else {
            // The 5 closest in the popup; all of them are on the map.
            list.innerHTML = features
                .slice(0, 5)
                .map((feature) => `
                    <li>
                        ${escapeHtml(feature.properties.name)}
                        <span>
                            ${escapeHtml(feature.properties.category_display)}
                            · ${formatMetres(feature.properties.distance_m)}
                        </span>
                    </li>
                `)
                .join("");

            if (features.length > 5) {
                list.insertAdjacentHTML(
                    "beforeend",
                    `<li class="popup-heritage-note">+ ${features.length - 5} more on the map</li>`
                );
            }
        }

        // Overpass was down: say the list may not be complete.
        if (data.query?.data === "unavailable") {
            list.insertAdjacentHTML(
                "beforeend",
                `<li class="popup-heritage-note">OpenStreetMap is busy, showing saved places only.</li>`
            );
        }

        setStatus(
            `${features.length} heritage sites within ${formatMetres(radius)} of this workshop (© OpenStreetMap contributors).`
        );
    } catch (error) {
        list.innerHTML = `<li>${escapeHtml(error.message)}</li>`;
    }

    // The popup got taller, so Leaflet has to re-position it.
    popup.update();
}

// Connect the popup button each time an artisan popup opens.
map.on("popupopen", (event) => {
    const box =
        event.popup.getElement()?.querySelector(".popup-heritage");

    // The same popup element is reused each time it opens, so connect
    // its buttons only once.
    if (!box || box.dataset.connected) {
        return;
    }
    box.dataset.connected = "true";

    box.querySelector(".popup-heritage-btn").addEventListener(
        "click",
        () => showHeritageNearby(box, event.popup)
    );

    box.querySelector(".popup-directions-btn").addEventListener(
        "click",
        () => showDirections(box, event.popup)
    );
});
