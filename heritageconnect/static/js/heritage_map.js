const map = L.map("map", {
    scrollWheelZoom: false
}).setView([53.3498, -6.2603], 13);

map.on("click focus", () => map.scrollWheelZoom.enable());
map.on("mouseout blur", () => map.scrollWheelZoom.disable());

// Keep the OpenStreetMap credit visible on the map.
const OSM_TILE_URL =
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

const OSM_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// Base maps the user can switch between with the layers button.
// crossOrigin: true lets the service worker save viewed tiles for offline use.
const baseMaps = {
    Street: L.tileLayer(OSM_TILE_URL, {
        attribution: OSM_ATTRIBUTION,
        maxZoom: 19,
        crossOrigin: true,
    }),
    // Esri Light Gray: a calm background that does not need an API key.
    // Tiles exist up to zoom 16; Leaflet enlarges them for closer zooms.
    Light: L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        {
            attribution: "Tiles &copy; Esri",
            maxNativeZoom: 16,
            maxZoom: 19,
            crossOrigin: true,
        }
    ),
    Satellite: L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
            attribution: "Tiles &copy; Esri",
            maxZoom: 19,
            crossOrigin: true,
        }
    ),
    Terrain: L.tileLayer(
        "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
        {
            attribution:
                OSM_ATTRIBUTION +
                ', &copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
            maxZoom: 17,
            crossOrigin: true,
        }
    ),
};

baseMaps.Street.addTo(map);
L.control.layers(baseMaps, null, { position: "topleft" }).addTo(map);

// Metric scale bar in the bottom-left corner.
L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);

// One colour and icon per craft, used for the markers and the map key.
const CRAFT_STYLES = {
    POTTERY: { label: "Pottery", color: "#a2512e", icon: "🏺" },
    WEAVING: { label: "Weaving", color: "#6b7f3a", icon: "🧶" },
    WOODCARVING: { label: "Woodcarving", color: "#7a5230", icon: "🪵" },
    TEXTILES: { label: "Textiles", color: "#8c3f6b", icon: "🧵" },
    JEWELLERY: { label: "Jewellery", color: "#b08a1f", icon: "💍" },
    LEATHER: { label: "Leatherwork", color: "#5a4a3f", icon: "👞" },
    PAINTING: { label: "Painting", color: "#2f6f8f", icon: "🎨" },
    OTHER: { label: "Other", color: "#6b6259", icon: "✦" },
};

// Build a coloured pin for a craft instead of the default blue marker.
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

// Fill the colour key inside the "Map layers" box.
const craftKey = document.getElementById("craftKey");

if (craftKey) {
    craftKey.innerHTML = Object.values(CRAFT_STYLES)
        .map(
            (style) =>
                `<span class="craft-key-item">` +
                `<span class="craft-key-dot" style="background: ${style.color}"></span>` +
                `${style.label}</span>`
        )
        .join("");
}

// Region outline styles: normal and when the mouse is over it.
const REGION_STYLE = {
    color: "#70866c",
    weight: 2,
    opacity: 0.8,
    fillColor: "#a8b7a3",
    fillOpacity: 0.16,
};

const REGION_HOVER_STYLE = {
    color: "#3f4a3d",
    weight: 4,
    opacity: 1,
    fillOpacity: 0.3,
};

const heritageUserData =
    document.getElementById(
        "heritageUserData"
    );

const currentUser = {
    isAuthenticated:
        heritageUserData?.dataset.authenticated ===
        "true",

    username:
        heritageUserData?.dataset.username || ""
};

// Group nearby markers so they do not cover each other.
const artisanLayer = (
    typeof L.markerClusterGroup === "function"
        ? L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 45,

            // No "spider" lines: clicks on a cluster are handled below.
            spiderfyOnMaxZoom: false,
            zoomToBoundsOnClick: false,

            disableClusteringAtZoom: 16,
        })
        : L.layerGroup()
).addTo(map);

// Clicking a cluster: zoom in until the pins separate. If the workshops are
// almost on the same spot (zooming would not separate them), show a small
// list of them instead.
artisanLayer.on("clusterclick", (event) => {
    const cluster = event.layer;
    const bounds = cluster.getBounds();
    const sizeInMetres =
        map.distance(bounds.getSouthWest(), bounds.getNorthEast());

    if (sizeInMetres > 60 && map.getZoom() < map.getMaxZoom()) {
        map.fitBounds(bounds, { padding: [60, 60], maxZoom: 17 });
        return;
    }

    L.popup()
        .setLatLng(cluster.getLatLng())
        .setContent(clusterList(cluster.getAllChildMarkers()))
        .openOn(map);
});

// The list shown for workshops on the same spot. Built as real elements
// (not an HTML string) so each name can have its own click listener.
function clusterList(markers) {
    const box = document.createElement("div");
    box.className = "cluster-list";

    const title = document.createElement("h3");
    title.textContent = `${markers.length} artisans here`;
    box.appendChild(title);

    markers.forEach((marker) => {
        const item = artisanMarkers.find((entry) => entry.marker === marker);
        if (!item) {
            return;
        }

        const properties = item.feature.properties;
        const style = CRAFT_STYLES[properties.craft_type] || CRAFT_STYLES.OTHER;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "cluster-list-item";
        button.innerHTML =
            `<span class="cluster-list-icon" style="background: ${style.color}">${style.icon}</span>` +
            `<span><strong>${escapeHtml(properties.name)}</strong>` +
            `<small>${escapeHtml(properties.craft_type_display)}</small></span>`;

        // Open the normal artisan popup at that workshop.
        button.addEventListener("click", () => {
            L.popup()
                .setLatLng(marker.getLatLng())
                .setContent(createArtisanPopup(item.feature))
                .openOn(map);
        });

        box.appendChild(button);
    });

    return box;
}
const regionLayer = L.layerGroup().addTo(map);
const routeLayer = L.layerGroup().addTo(map);

const bufferLayer = L.layerGroup().addTo(map);

const routeLayersById = {};

const resultsSubtitle =
    document.getElementById("resultsSubtitle");

const DEFAULT_RESULTS_SUBTITLE =
    "Discover makers from your selected area.";

let artisanData = [];
let artisanMarkers = [];

let selectedLocation = null;
let selectedLocationMarker = null;
let searchRadiusCircle = null;

let artisanLocationMap = null;
let artisanLocationMarker = null;
let newArtisanLocation = null;

let editingArtisanId = null;

let addressSearchTimer = null;

const mapStatus =
    document.getElementById("mapStatus");

const resultsContainer =
    document.getElementById("results");

const searchInput =
    document.getElementById("searchInput");

const craftFilter =
    document.getElementById("craftFilter");

const regionFilter =
    document.getElementById("regionFilter");

const radiusSelect =
    document.getElementById("radiusSelect");

const selectedLocationInfo =
    document.getElementById("selectedLocationInfo");

const toggleArtisans =
    document.getElementById("toggleArtisans");

const toggleRegions =
    document.getElementById("toggleRegions");

const toggleRoutes =
    document.getElementById("toggleRoutes");

const artisanModal =
    document.getElementById("artisanModal");

const artisanModalTitle =
    document.getElementById("artisanModalTitle");

const saveArtisanBtn =
    document.getElementById("saveArtisanBtn");

const openAddArtisanBtn =
    document.getElementById("openAddArtisanBtn");

const closeArtisanModalBtn =
    document.getElementById("closeArtisanModalBtn");

const cancelArtisanBtn =
    document.getElementById("cancelArtisanBtn");

const artisanForm =
    document.getElementById("artisanForm");

const artisanLocationDisplay =
    document.getElementById("artisanLocationDisplay");

const artisanFormMessage =
    document.getElementById("artisanFormMessage");

const artisanAddressInput =
    document.getElementById("artisanAddress");

function setStatus(message) {
    mapStatus.textContent = message;
}

// Follow API pages so every workshop, region and route is loaded.
async function fetchAllFeatures(url, errorMessage) {
    const allFeatures = [];
    let nextUrl = url;

    while (nextUrl) {
        const response = await fetch(nextUrl);

        if (!response.ok) {
            throw new Error(errorMessage);
        }

        const data = await response.json();

        allFeatures.push(
            ...(data.results?.features || data.features || [])
        );

        nextUrl = data.next;
    }

    return allFeatures;
}

// Treat workshop text as text, not HTML.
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

// Turn an API error into readable text.
// Errors look like: {"error": {"status", "message", "details"}}
function formatApiErrors(data) {
    if (!data || typeof data !== "object") {
        return "";
    }

    // Show the field errors if there are any, otherwise the main message.
    if (data.error && typeof data.error === "object") {
        const { message, details } = data.error;
        const detailText = details ? formatApiErrors(details) : "";
        return detailText || message || "";
    }

    // Field errors, for example {"name": ["This field is required."]}
    const source = data.properties || data;

    return Object.entries(source)
        .map(([field, messages]) => {
            const text = Array.isArray(messages)
                ? messages.join(" ")
                : typeof messages === "object"
                    ? formatApiErrors(messages)
                    : String(messages);

            return field === "non_field_errors"
                ? text
                : `${field.replace(/_/g, " ")}: ${text}`;
        })
        .join(" ");
}

function getCookie(name) {
    let cookieValue = null;

    if (document.cookie && document.cookie !== "") {
        const cookies = document.cookie.split(";");

        for (let i = 0; i < cookies.length; i++) {
            const cookie = cookies[i].trim();

            if (
                cookie.substring(
                    0,
                    name.length + 1
                ) === `${name}=`
            ) {
                cookieValue = decodeURIComponent(
                    cookie.substring(
                        name.length + 1
                    )
                );

                break;
            }
        }
    }

    return cookieValue;
}

// Include the CSRF token when sending changes to Django.
function getApiHeaders() {
    const headers = {
        "Content-Type": "application/json"
    };

    const csrfToken =
        getCookie("csrftoken");

    if (csrfToken) {
        headers["X-CSRFToken"] =
            csrfToken;
    }

    return headers;
}

function createArtisanPopup(feature) {
    const properties =
        feature.properties;

    return `
        <h3>${escapeHtml(properties.name)}</h3>

        <p>
            <strong>Artisan:</strong>
            ${escapeHtml(properties.artisan_name)}
        </p>

        <p>
            <strong>Craft:</strong>
            ${escapeHtml(properties.craft_type_display)}
        </p>

        <p>
            <strong>Address:</strong>
            ${escapeHtml(properties.address)}
        </p>

        <p>
            <strong>Region:</strong>
            ${escapeHtml(properties.region_name || "None")}
        </p>

        <p>
            <strong>Hours:</strong>
            ${escapeHtml(properties.opening_hours || "Not available")}
        </p>

        ${heritagePopupSection(feature)}
    `;
}

function displayArtisans(features) {
    if (
        toggleArtisans &&
        toggleArtisans.checked &&
        !map.hasLayer(artisanLayer)
    ) {
        map.addLayer(artisanLayer);
    }

    artisanLayer.clearLayers();
    artisanMarkers = [];

    features.forEach((feature) => {
        if (
            !feature.geometry ||
            !feature.geometry.coordinates
        ) {
            return;
        }

        const coordinates =
            feature.geometry.coordinates;

        // Coloured pin for the craft; "title" shows the name on hover.
        const marker =
            L.marker(
                [coordinates[1], coordinates[0]],
                {
                    icon: craftIcon(feature.properties.craft_type),
                    title: feature.properties.name,
                }
            );

        marker.bindPopup(
            createArtisanPopup(feature)
        );

        marker.addTo(
            artisanLayer
        );

        artisanMarkers.push({
            feature: feature,
            marker: marker
        });
    });

    updateResults(features);
}

function updateResults(features) {
    resultsContainer.innerHTML = "";

    const resultsPanel = document.getElementById("resultsPanel");
    if (resultsPanel) {
        resultsPanel.scrollTop = 0;
    }

    if (features.length === 0) {
        resultsContainer.innerHTML = `
            <div class="empty-results">
                <p>
                    No artisans found in this area.
                </p>
            </div>
        `;

        return;
    }

    features.forEach((feature) => {
        const properties =
            feature.properties;

        const canManageArtisan =
            currentUser.isAuthenticated &&
            properties.owner_username ===
                currentUser.username;

        const managementButtons =
            canManageArtisan
                ? `
                    <div class="result-actions">

                        <button
                            type="button"
                            class="edit-artisan-btn"
                        >
                            Edit
                        </button>

                        <button
                            type="button"
                            class="delete-artisan-btn"
                        >
                            Delete
                        </button>

                    </div>
                `
                : "";

        const result =
            document.createElement("div");

        result.className =
            "result-item";

        result.innerHTML = `
            <div class="result-category">
                ${escapeHtml(properties.craft_type_display)}
                ${
                    properties.distance_to_route_m !== undefined
                        ? `<span class="route-distance">· ${escapeHtml(properties.distance_to_route_m)} m from route</span>`
                        : ""
                }
            </div>

            <h3>
                ${escapeHtml(properties.name)}
            </h3>

            <p class="artisan-name">
                ${escapeHtml(properties.artisan_name)}
            </p>

            <p class="result-address">
                ${escapeHtml(properties.address)}
            </p>

            <p class="result-description">
                ${escapeHtml(properties.description || "")}
            </p>

            <div class="result-footer">

                <span>
                    ${
                        escapeHtml(properties.region_name ||
                        "Independent artisan")
                    }
                </span>

                ${managementButtons}

            </div>
        `;

        const editButton =
            result.querySelector(
                ".edit-artisan-btn"
            );

        const deleteButton =
            result.querySelector(
                ".delete-artisan-btn"
            );

        if (editButton) {
            editButton.addEventListener(
                "click",
                function (event) {
                    event.stopPropagation();

                    openEditArtisanModal(
                        feature
                    );
                }
            );
        }

        if (deleteButton) {
            deleteButton.addEventListener(
                "click",
                function (event) {
                    event.stopPropagation();

                    deleteArtisan(
                        feature
                    );
                }
            );
        }

        result.addEventListener(
            "click",
            function () {
                const coordinates =
                    feature.geometry.coordinates;

                resultsContainer
                    .querySelectorAll(".result-item.selected")
                    .forEach((item) => item.classList.remove("selected"));
                result.classList.add("selected");

                const mapCard = document.getElementById("explore");
                const mapBox = mapCard.getBoundingClientRect();
                const headerHeight = 80;

                if (mapBox.top < headerHeight || mapBox.bottom > window.innerHeight) {
                    mapCard.scrollIntoView({ behavior: "smooth", block: "start" });
                }

                const markerObject =
                    artisanMarkers.find(
                        (item) =>
                            item.feature.id ===
                            feature.id
                    );

                if (!markerObject) {
                    map.setView([coordinates[1], coordinates[0]], 16);
                    return;
                }

                const marker = markerObject.marker;

                if (!map.hasLayer(artisanLayer)) {
                    map.addLayer(artisanLayer);
                    if (toggleArtisans) {
                        toggleArtisans.checked = true;
                    }
                }

                const latLng = marker.getLatLng();
                const openIfStillShown = () => {
                    if (artisanLayer.hasLayer(marker)) {
                        marker.openPopup();
                    }
                };

                map.stop();

                if (map.getZoom() >= 16 && map.getBounds().contains(latLng)) {
                    openIfStillShown();
                } else {
                    map.once("moveend", openIfStillShown);
                    map.setView(latLng, 17);
                }
            }
        );

        result.tabIndex = 0;
        result.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && event.target === result) {
                event.preventDefault();
                result.click();
            }
        });

        resultsContainer.appendChild(
            result
        );
    });
}

async function loadArtisans() {
    try {
        setStatus(
            "Loading artisans..."
        );

        artisanData = await fetchAllFeatures(
            "/api/v1/artisans/?page_size=500",
            "Unable to load artisans."
        );

        showResults(
            artisanData
        );

        setStatus(
            `${artisanData.length} artisans loaded`
        );
    } catch (error) {
        console.error(error);

        setStatus(
            "Error loading artisans."
        );
    }
}

async function loadRegions() {
    try {
        const features = await fetchAllFeatures(
            "/api/v1/regions/?page_size=500",
            "Unable to load regions."
        );

        populateRegionSelects(features);

        regionLayer.clearLayers();

        L.geoJSON(
            features,
            {
                style: REGION_STYLE,

                onEachFeature:
                    function (
                        feature,
                        layer
                    ) {
                        layer.bindPopup(`
                            <h3>
                                ${escapeHtml(feature.properties.name)}
                            </h3>

                            <p>
                                ${escapeHtml(feature.properties.region_type)}
                            </p>

                            <p>
                                ${escapeHtml(feature.properties.description)}
                            </p>

                            <p>
                                <strong>${feature.properties.artisan_count}</strong>
                                artisan${feature.properties.artisan_count === 1 ? "" : "s"} in this area
                            </p>
                        `);

                        // Highlight the region while the mouse is over it.
                        layer.on("mouseover", () => {
                            layer.setStyle(REGION_HOVER_STYLE);
                            layer.bringToFront();
                        });

                        layer.on("mouseout", () => {
                            layer.setStyle(REGION_STYLE);
                        });

                        layer.on(
                            "click",
                            function (event) {
                                selectMapLocation(
                                    event.latlng.lat,
                                    event.latlng.lng
                                );
                            }
                        );
                    }
            }
        ).addTo(
            regionLayer
        );
    } catch (error) {
        console.error(error);
    }
}

async function loadRoutes() {
    try {
        const features = await fetchAllFeatures(
            "/api/v1/routes/?page_size=500",
            "Unable to load routes."
        );

        routeLayer.clearLayers();

        renderRouteCards(features);

        L.geoJSON(
            features,
            {
                style: {
                    color: "#a2512e",
                    weight: 4,
                    opacity: 0.9,
                    dashArray: "7, 5"
                },

                onEachFeature:
                    function (
                        feature,
                        layer
                    ) {
                        routeLayersById[feature.id] = layer;

                        layer.bindPopup(`
                            <h3>
                                ${escapeHtml(feature.properties.name)}
                            </h3>

                            <p>
                                ${escapeHtml(feature.properties.route_type_display)}
                            </p>

                            <p>
                                ${escapeHtml(feature.properties.description)}
                            </p>

                            <p>
                                <strong>
                                    Distance:
                                </strong>

                                ${
                                    escapeHtml(feature.properties.distance_km ||
                                    "N/A")
                                } km
                            </p>

                            <div class="route-buffer-actions">
                                <span>Artisans along this route:</span>
                                <button type="button" class="route-buffer-btn"
                                    data-route-id="${escapeHtml(feature.id)}"
                                    data-distance="200">within 200 m</button>
                                <button type="button" class="route-buffer-btn"
                                    data-route-id="${escapeHtml(feature.id)}"
                                    data-distance="500">within 500 m</button>
                            </div>
                        `);

                        layer.on(
                            "click",
                            function (event) {
                                selectMapLocation(
                                    event.latlng.lat,
                                    event.latlng.lng
                                );
                            }
                        );
                    }
            }
        ).addTo(
            routeLayer
        );
    } catch (error) {
        console.error(error);
    }
}

let baseFeatures = [];

function getActiveFilters() {
    return {
        search: searchInput.value.toLowerCase().trim(),
        craft: craftFilter.value,
        region: regionFilter.value,
    };
}

function matchesActiveFilters(feature) {
    const { search, craft, region } = getActiveFilters();
    const p = feature.properties;

    const searchableText = [
        p.name,
        p.artisan_name,
        p.address,
        p.description,
        p.craft_type_display,
    ].join(" ").toLowerCase();

    return (
        (!search || searchableText.includes(search)) &&
        (!craft || p.craft_type === craft) &&
        (!region || String(p.region) === region)
    );
}

function filterQueryString() {
    const { search, craft, region } = getActiveFilters();
    const params = new URLSearchParams();

    if (search) params.set("search", search);
    if (craft) params.set("craft_type", craft);
    if (region) params.set("region", region);

    const text = params.toString();
    return text ? `&${text}` : "";
}

function updateFilterNote(shown, total) {
    const note = document.getElementById("filterNote");

    if (!note) {
        return;
    }

    const { search, craft, region } = getActiveFilters();
    const active = [];

    if (search) active.push(`"${search}"`);
    if (craft) active.push(craftFilter.selectedOptions[0].text.trim());
    if (region) active.push(regionFilter.selectedOptions[0].text.trim());

    note.textContent = active.length
        ? `Showing ${shown} of ${total} - filters: ${active.join(", ")}`
        : "";
}

// Keep the current search results so filters work on the same set of workshops.
function showResults(features) {
    baseFeatures = features;

    const filtered = baseFeatures.filter(matchesActiveFilters);

    displayArtisans(filtered);
    updateFilterNote(filtered.length, baseFeatures.length);

    return filtered;
}

function applyFilters() {
    const filtered = showResults(baseFeatures);

    setStatus(
        `${filtered.length} matching artisans`
    );
}

async function filterByRegion() {
    bufferLayer.clearLayers();

    const regionId =
        regionFilter.value;

    if (!regionId) {
        showResults(
            artisanData
        );

        setStatus(
            `${artisanData.length} artisans loaded`
        );

        return;
    }

    try {
        setStatus(
            "Loading region artisans..."
        );

        const response =
            await fetch(
                `/api/v1/regions/${regionId}/artisans/`
            );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                formatApiErrors(data) ||
                "Unable to load region artisans."
            );
        }

        const features =
            data.features ||
            [];

        showResults(
            features
        );

        if (
            !map.hasLayer(
                regionLayer
            )
        ) {
            map.addLayer(
                regionLayer
            );
        }

        if (toggleRegions) {
            toggleRegions.checked =
                true;
        }

        setStatus(
            `${data.count} artisans in ${data.query.region_name}`
        );
    } catch (error) {
        console.error(error);

        setStatus(
            error.message
        );
    }
}

// Reuse this point for nearby and nearest searches.
function selectMapLocation(
    lat,
    lng
) {
    selectedLocation = {
        lat: lat,
        lng: lng
    };

    if (
        selectedLocationMarker
    ) {
        map.removeLayer(
            selectedLocationMarker
        );
    }

    selectedLocationMarker =
        L.circleMarker(
            [lat, lng],
            {
                radius: 9,
                color: "#3f4a3d",
                weight: 3,
                fillColor: "#a2512e",
                fillOpacity: 1,
                interactive: false
            }
        ).addTo(map);

    if (
        selectedLocationInfo
    ) {
        selectedLocationInfo
            .classList
            .add("active");

        selectedLocationInfo.innerHTML = `
            <strong>
                Search location selected
            </strong>
            <br>
            ${lat.toFixed(5)},
            ${lng.toFixed(5)}
        `;
    }

    setStatus(
        "Search location selected."
    );
}

map.on(
    "click",
    function (event) {
        selectMapLocation(
            event.latlng.lat,
            event.latlng.lng
        );
    }
);

async function runNearbySearch(
    lat,
    lng
) {
    const radius =
        radiusSelect.value;

    try {
        setStatus(
            "Searching nearby artisans..."
        );

        const response =
            await fetch(
                `/api/v1/artisans/nearby/?lat=${lat}&lng=${lng}&radius_km=${radius}${filterQueryString()}`
            );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                formatApiErrors(data) ||
                "Radius search failed."
            );
        }

        const features =
            data.features ||
            [];

        showResults(
            features
        );

        if (
            searchRadiusCircle
        ) {
            map.removeLayer(
                searchRadiusCircle
            );
        }

        searchRadiusCircle =
            L.circle(
                [lat, lng],
                {
                    radius:
                        Number(radius) *
                        1000,

                    color:
                        "#a2512e",

                    weight: 2,
                    opacity: 0.7,

                    fillColor:
                        "#a2512e",

                    fillOpacity:
                        0.06
                }
            ).addTo(map);

        map.fitBounds(
            searchRadiusCircle
                .getBounds(),
            {
                padding:
                    [20, 20]
            }
        );

        setStatus(
            `${data.count} artisans within ${radius} km`
        );
    } catch (error) {
        console.error(error);

        setStatus(
            error.message
        );
    }
}

function findNearbyArtisans() {
    if (selectedLocation) {
        runNearbySearch(
            selectedLocation.lat,
            selectedLocation.lng
        );

        return;
    }

    setStatus(
        "Getting your location..."
    );

    navigator.geolocation
        .getCurrentPosition(
            (position) => {
                const lat =
                    position.coords
                        .latitude;

                const lng =
                    position.coords
                        .longitude;

                selectMapLocation(
                    lat,
                    lng
                );

                runNearbySearch(
                    lat,
                    lng
                );
            },

            () => {
                setStatus(
                    "Click the map to choose a search location."
                );
            }
        );
}

async function runNearestSearch(
    lat,
    lng
) {
    try {
        setStatus(
            "Finding nearest artisan..."
        );

        const response =
            await fetch(
                `/api/v1/artisans/nearest/?lat=${lat}&lng=${lng}${filterQueryString()}`
            );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                formatApiErrors(data) ||
                "Nearest search failed."
            );
        }

        // The nearest search returns a collection with one workshop.
        const feature =
            data.features[0];

        showResults(
            [feature]
        );

        const coordinates =
            feature.geometry
                .coordinates;

        map.fitBounds(
            [
                [
                    lat,
                    lng
                ],

                [
                    coordinates[1],
                    coordinates[0]
                ]
            ],
            {
                padding:
                    [80, 80]
            }
        );

        if (
            artisanMarkers.length >
            0
        ) {
            artisanMarkers[0]
                .marker
                .openPopup();
        }

        setStatus(
            `Nearest artisan: ${feature.properties.distance_km} km away`
        );
    } catch (error) {
        console.error(error);

        setStatus(
            error.message
        );
    }
}

function findNearestArtisan() {
    if (selectedLocation) {
        runNearestSearch(
            selectedLocation.lat,
            selectedLocation.lng
        );

        return;
    }

    setStatus(
        "Getting your location..."
    );

    navigator.geolocation
        .getCurrentPosition(
            (position) => {
                const lat =
                    position.coords
                        .latitude;

                const lng =
                    position.coords
                        .longitude;

                selectMapLocation(
                    lat,
                    lng
                );

                runNearestSearch(
                    lat,
                    lng
                );
            },

            () => {
                setStatus(
                    "Click the map to choose a search location."
                );
            }
        );
}

function openArtisanModal() {
    editingArtisanId =
        null;

    artisanModalTitle
        .textContent =
        "Add Artisan";

    saveArtisanBtn
        .textContent =
        "Save Artisan";

    artisanForm.reset();

    resetArtisanLocationPicker();

    artisanFormMessage
        .textContent =
        "";

    artisanFormMessage
        .classList
        .remove(
            "error",
            "success"
        );

    artisanModal
        .classList
        .add("open");

    activateModalFocus();

    setTimeout(
        () => {
            initialiseArtisanLocationMap();
        },
        150
    );
}

function closeArtisanModal() {
    artisanModal
        .classList
        .remove("open");

    deactivateModalFocus();

    artisanFormMessage
        .textContent =
        "";

    artisanFormMessage
        .classList
        .remove(
            "error",
            "success"
        );

    clearTimeout(
        addressSearchTimer
    );
}

function initialiseArtisanLocationMap() {
    const mapElement =
        document.getElementById(
            "artisanLocationMap"
        );

    if (!mapElement) {
        console.error(
            "artisanLocationMap element was not found."
        );

        return;
    }

    if (!artisanLocationMap) {
        artisanLocationMap =
            L.map(
                "artisanLocationMap"
            ).setView(
                [53.3498, -6.2603],
                13
            );

        L.tileLayer(
            OSM_TILE_URL,
            {
                attribution:
                    OSM_ATTRIBUTION,

                maxZoom: 19
            }
        ).addTo(
            artisanLocationMap
        );

        artisanLocationMap.on(
            "click",
            function (event) {
                selectArtisanFormLocation(
                    event.latlng.lat,
                    event.latlng.lng
                );
            }
        );
    }

    artisanLocationMap
        .invalidateSize();

    if (
        newArtisanLocation
    ) {
        artisanLocationMap
            .setView(
                [
                    newArtisanLocation.lat,
                    newArtisanLocation.lng
                ],
                15
            );
    }
}

function selectArtisanFormLocation(
    lat,
    lng
) {
    newArtisanLocation = {
        lat: lat,
        lng: lng
    };

    if (
        artisanLocationMarker
    ) {
        artisanLocationMap
            .removeLayer(
                artisanLocationMarker
            );
    }

    artisanLocationMarker =
        L.circleMarker(
            [lat, lng],
            {
                radius: 9,
                color: "#3f4a3d",
                weight: 3,
                fillColor: "#a2512e",
                fillOpacity: 1
            }
        ).addTo(
            artisanLocationMap
        );

    artisanLocationMarker
        .bindPopup(
            "<strong>Artisan location</strong>"
        );

    artisanLocationDisplay
        .textContent =
        `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function updateArtisanLocationDisplay() {
    if (
        !artisanLocationDisplay
    ) {
        return;
    }

    if (
        !newArtisanLocation
    ) {
        artisanLocationDisplay
            .textContent =
            "No location selected";

        return;
    }

    artisanLocationDisplay
        .textContent =
        `${newArtisanLocation.lat.toFixed(5)}, ` +
        `${newArtisanLocation.lng.toFixed(5)}`;
}

function resetArtisanLocationPicker() {
    newArtisanLocation =
        null;

    if (
        artisanLocationMap &&
        artisanLocationMarker
    ) {
        artisanLocationMap
            .removeLayer(
                artisanLocationMarker
            );
    }

    artisanLocationMarker =
        null;

    if (
        artisanLocationDisplay
    ) {
        artisanLocationDisplay
            .textContent =
            "No location selected";
    }

    if (
        artisanLocationMap
    ) {
        artisanLocationMap
            .setView(
                [53.3498, -6.2603],
                13
            );
    }
}

async function geocodeArtisanAddress() {
    const address =
        artisanAddressInput
            .value
            .trim();

    if (
        address.length < 3
    ) {
        return;
    }

    if (
        !artisanLocationMap
    ) {
        initialiseArtisanLocationMap();
    }

    try {
        artisanFormMessage
            .textContent =
            "Finding address...";

        artisanFormMessage
            .classList
            .remove(
                "error",
                "success"
            );

        const parts = address
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean);

        // Try a shorter address if the full address is not found.
        const candidates = [
            address,
            address.replace(/^\s*\d+[a-zA-Z]?\s+/, ""),
            parts.slice(1).join(", "),
            parts.slice(-1).join(", "),
        ].filter(
            (candidate, index, list) =>
                candidate && list.indexOf(candidate) === index
        );

        let match = null;
        let usedCandidate = "";

        for (const candidate of candidates) {
            const query = encodeURIComponent(`${candidate}, Ireland`);

            const response = await fetch(
                `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ie&q=${query}`,
                { headers: { "Accept": "application/json" } }
            );

            if (!response.ok) {
                throw new Error("Address search failed.");
            }

            const results = await response.json();

            if (results.length > 0) {
                match = results[0];
                usedCandidate = candidate;
                break;
            }

            // Wait a second before trying another address with Nominatim.
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }

        if (!match) {
            artisanFormMessage
                .textContent =
                "Address not found. Click the map to place the artisan.";

            artisanFormMessage
                .classList
                .add("error");

            return;
        }

        const exact = usedCandidate === address;
        const lat = Number(match.lat);
        const lng = Number(match.lon);

        selectArtisanFormLocation(
            lat,
            lng
        );

        artisanLocationMap
            .setView(
                [lat, lng],
                exact ? 17 : 15
            );

        artisanFormMessage
            .textContent =
            exact
                ? "Address located on the map."
                : `Exact address not in OpenStreetMap - placed near "${usedCandidate}". Click the map to adjust the pin.`;

        artisanFormMessage
            .classList
            .add("success");
    } catch (error) {
        console.error(error);

        artisanFormMessage
            .textContent =
            "Unable to locate the address. Choose the location manually on the map.";

        artisanFormMessage
            .classList
            .add("error");
    }
}

// Fill the form with the existing workshop before saving changes.
function openEditArtisanModal(
    feature
) {
    const properties =
        feature.properties;

    const coordinates =
        feature.geometry.coordinates;

    editingArtisanId =
        feature.id;

    artisanModalTitle
        .textContent =
        "Edit Artisan";

    saveArtisanBtn
        .textContent =
        "Update Artisan";

    artisanFormMessage
        .textContent =
        "";

    artisanFormMessage
        .classList
        .remove(
            "error",
            "success"
        );

    document
        .getElementById(
            "artisanBusinessName"
        )
        .value =
        properties.name || "";

    document
        .getElementById(
            "artisanName"
        )
        .value =
        properties.artisan_name || "";

    document
        .getElementById(
            "artisanCraftType"
        )
        .value =
        properties.craft_type || "";

    document
        .getElementById(
            "artisanAddress"
        )
        .value =
        properties.address || "";

    document
        .getElementById(
            "artisanDescription"
        )
        .value =
        properties.description || "";

    document
        .getElementById(
            "artisanOpeningHours"
        )
        .value =
        properties.opening_hours || "";

    document
        .getElementById(
            "artisanPhone"
        )
        .value =
        properties.phone || "";

    document
        .getElementById(
            "artisanWebsite"
        )
        .value =
        properties.website || "";

    document
        .getElementById(
            "artisanRegion"
        )
        .value =
        properties.region || "";

    newArtisanLocation = {
        lat:
            coordinates[1],

        lng:
            coordinates[0]
    };

    artisanModal
        .classList
        .add("open");

    activateModalFocus();

    updateArtisanLocationDisplay();

    setTimeout(
        () => {
            initialiseArtisanLocationMap();

            selectArtisanFormLocation(
                coordinates[1],
                coordinates[0]
            );

            artisanLocationMap
                .setView(
                    [
                        coordinates[1],
                        coordinates[0]
                    ],
                    16
                );
        },
        150
    );
}

// POST creates a workshop; PATCH updates an existing one.
async function saveArtisan(
    event
) {
    event.preventDefault();

    artisanFormMessage
        .textContent =
        "";

    artisanFormMessage
        .classList
        .remove(
            "error",
            "success"
        );

    if (
        !newArtisanLocation
    ) {
        artisanFormMessage
            .textContent =
            "Please choose the artisan location using the address or the map.";

        artisanFormMessage
            .classList
            .add("error");

        return;
    }

    const name =
        document
            .getElementById(
                "artisanBusinessName"
            )
            .value
            .trim();

    const artisanName =
        document
            .getElementById(
                "artisanName"
            )
            .value
            .trim();

    const craftType =
        document
            .getElementById(
                "artisanCraftType"
            )
            .value;

    const address =
        artisanAddressInput
            .value
            .trim();

    const description =
        document
            .getElementById(
                "artisanDescription"
            )
            .value
            .trim();

    const openingHours =
        document
            .getElementById(
                "artisanOpeningHours"
            )
            .value
            .trim();

    const phone =
        document
            .getElementById(
                "artisanPhone"
            )
            .value
            .trim();

    const website =
        document
            .getElementById(
                "artisanWebsite"
            )
            .value
            .trim();

    const regionValue =
        document
            .getElementById(
                "artisanRegion"
            )
            .value;

    if (
        !name ||
        !artisanName ||
        !craftType ||
        !address
    ) {
        artisanFormMessage
            .textContent =
            "Please complete all required fields.";

        artisanFormMessage
            .classList
            .add("error");

        return;
    }

    const payload = {
        type: "Feature",

        geometry: {
            type: "Point",

            coordinates: [
                newArtisanLocation.lng,
                newArtisanLocation.lat
            ]
        },

        properties: {
            name:
                name,

            artisan_name:
                artisanName,

            craft_type:
                craftType,

            description:
                description,

            address:
                address,

            phone:
                phone,

            website:
                website,

            opening_hours:
                openingHours,

            region:
                regionValue
                    ? Number(
                        regionValue
                    )
                    : null
        }
    };

    const isEditing =
        editingArtisanId !==
        null;

    const requestUrl =
        isEditing
            ? `/api/v1/artisans/${editingArtisanId}/`
            : "/api/v1/artisans/";

    const requestMethod =
        isEditing
            ? "PATCH"
            : "POST";

    try {
        artisanFormMessage
            .textContent =
            isEditing
                ? "Updating artisan..."
                : "Saving artisan...";

        const response =
            await fetch(
                requestUrl,
                {
                    method:
                        requestMethod,

                    headers:
                        getApiHeaders(),

                    body:
                        JSON.stringify(
                            payload
                        )
                }
            );

        let data = {};

        try {
            data =
                await response.json();
        } catch {
            data = {};
        }

        if (!response.ok) {
            console.error(
                "Artisan save error:",
                data
            );

            throw new Error(
                formatApiErrors(data) ||
                "Unable to save artisan. Check the form values."
            );
        }

        artisanFormMessage
            .textContent =
            isEditing
                ? "Artisan updated successfully."
                : "Artisan added successfully.";

        artisanFormMessage
            .classList
            .add("success");

        artisanForm.reset();

        resetArtisanLocationPicker();

        editingArtisanId =
            null;

        await loadArtisans();

        setStatus(
            isEditing
                ? "Artisan updated successfully."
                : "New artisan added successfully."
        );

        setTimeout(
            () => {
                closeArtisanModal();
            },
            700
        );
    } catch (error) {
        console.error(error);

        artisanFormMessage
            .textContent =
            error.message;

        artisanFormMessage
            .classList
            .add("error");
    }
}

// Ask before deleting the selected workshop.
async function deleteArtisan(
    feature
) {
    const properties =
        feature.properties;

    const confirmed =
        window.confirm(
            `Delete "${properties.name}"?\n\nThis action cannot be undone.`
        );

    if (!confirmed) {
        return;
    }

    try {
        setStatus(
            `Deleting ${properties.name}...`
        );

        const response =
            await fetch(
                `/api/v1/artisans/${feature.id}/`,
                {
                    method:
                        "DELETE",

                    headers:
                        getApiHeaders()
                }
            );

        if (!response.ok) {
            let data = {};

            try {
                data =
                    await response.json();
            } catch {
                data = {};
            }

            console.error(
                "Delete artisan error:",
                data
            );

            throw new Error(
                "Unable to delete artisan."
            );
        }

        await loadArtisans();

        setStatus(
            "Artisan deleted successfully."
        );
    } catch (error) {
        console.error(error);

        setStatus(
            error.message
        );
    }
}

// Clear the searches and restore the full workshop list.
function resetMap() {
    bufferLayer.clearLayers();
    clearHeritageSites();

    // Remove the "my location" accuracy circle too.
    if (accuracyCircle) {
        map.removeLayer(accuracyCircle);
        accuracyCircle = null;
    }

    if (resultsSubtitle) {
        resultsSubtitle.textContent = DEFAULT_RESULTS_SUBTITLE;
    }

    searchInput.value =
        "";

    craftFilter.value =
        "";

    regionFilter.value =
        "";

    selectedLocation =
        null;

    if (
        selectedLocationMarker
    ) {
        map.removeLayer(
            selectedLocationMarker
        );

        selectedLocationMarker =
            null;
    }

    if (
        searchRadiusCircle
    ) {
        map.removeLayer(
            searchRadiusCircle
        );

        searchRadiusCircle =
            null;
    }

    if (
        selectedLocationInfo
    ) {
        selectedLocationInfo
            .classList
            .remove("active");

        selectedLocationInfo
            .textContent =
            "Click anywhere on the map to choose a search location.";
    }

    if (
        toggleArtisans
    ) {
        toggleArtisans.checked =
            true;

        if (
            !map.hasLayer(
                artisanLayer
            )
        ) {
            map.addLayer(
                artisanLayer
            );
        }
    }

    if (
        toggleRegions
    ) {
        toggleRegions.checked =
            true;

        if (
            !map.hasLayer(
                regionLayer
            )
        ) {
            map.addLayer(
                regionLayer
            );
        }
    }

    if (
        toggleRoutes
    ) {
        toggleRoutes.checked =
            true;

        if (
            !map.hasLayer(
                routeLayer
            )
        ) {
            map.addLayer(
                routeLayer
            );
        }
    }

    showResults(
        artisanData
    );

    map.setView(
        [53.3498, -6.2603],
        13
    );

    setStatus(
        `${artisanData.length} artisans loaded`
    );
}

searchInput.addEventListener(
    "input",
    applyFilters
);

craftFilter.addEventListener(
    "change",
    applyFilters
);

regionFilter.addEventListener(
    "change",
    filterByRegion
);

document
    .getElementById(
        "findNearbyBtn"
    )
    .addEventListener(
        "click",
        findNearbyArtisans
    );

document
    .getElementById(
        "findNearestBtn"
    )
    .addEventListener(
        "click",
        findNearestArtisan
    );

document
    .getElementById(
        "resetBtn"
    )
    .addEventListener(
        "click",
        resetMap
    );

toggleArtisans.addEventListener(
    "change",
    function () {
        if (this.checked) {
            map.addLayer(
                artisanLayer
            );
        } else {
            map.removeLayer(
                artisanLayer
            );
        }
    }
);

toggleRegions.addEventListener(
    "change",
    function () {
        if (this.checked) {
            map.addLayer(
                regionLayer
            );
        } else {
            map.removeLayer(
                regionLayer
            );
        }
    }
);

toggleRoutes.addEventListener(
    "change",
    function () {
        if (this.checked) {
            map.addLayer(
                routeLayer
            );
        } else {
            map.removeLayer(
                routeLayer
            );
        }
    }
);

openAddArtisanBtn.addEventListener(
    "click",
    openArtisanModal
);

closeArtisanModalBtn.addEventListener(
    "click",
    closeArtisanModal
);

cancelArtisanBtn.addEventListener(
    "click",
    closeArtisanModal
);

artisanForm.addEventListener(
    "submit",
    saveArtisan
);

artisanForm.addEventListener(
    "keydown",
    function (event) {
        if (
            event.key === "Enter" &&
            event.target.tagName === "INPUT"
        ) {
            event.preventDefault();
        }
    }
);

artisanAddressInput.addEventListener(
    "input",
    function () {
        clearTimeout(
            addressSearchTimer
        );

        const address =
            artisanAddressInput
                .value
                .trim();

        if (
            address.length < 3
        ) {
            return;
        }

        addressSearchTimer =
            setTimeout(
                geocodeArtisanAddress,
                700
            );
    }
);

artisanAddressInput.addEventListener(
    "blur",
    function () {
        clearTimeout(
            addressSearchTimer
        );

        const address =
            artisanAddressInput
                .value
                .trim();

        if (
            address.length >= 3
        ) {
            geocodeArtisanAddress();
        }
    }
);

let focusBeforeModal = null;

const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(",");

function getModalFocusableElements() {
    return [...artisanModal.querySelectorAll(FOCUSABLE_SELECTOR)]
        .filter((element) => element.offsetParent !== null);
}

// Move keyboard focus into the dialog and return it when closed.
function activateModalFocus() {

    focusBeforeModal = document.activeElement;

    artisanModal.setAttribute("aria-hidden", "false");

    setTimeout(() => {
        document.getElementById("artisanBusinessName")?.focus();
    }, 50);
}

function deactivateModalFocus() {
    artisanModal.setAttribute("aria-hidden", "true");

    if (focusBeforeModal && typeof focusBeforeModal.focus === "function") {
        focusBeforeModal.focus();
    }

    focusBeforeModal = null;
}

// Keep Tab navigation inside the open dialog.
artisanModal.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !artisanModal.classList.contains("open")) {
        return;
    }

    const focusable = getModalFocusableElements();

    if (focusable.length === 0) {
        return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});

const modalBackdrop =
    artisanModal.querySelector(
        ".artisan-modal-backdrop"
    );

modalBackdrop.addEventListener(
    "click",
    closeArtisanModal
);

document.addEventListener(
    "keydown",
    function (event) {
        if (
            event.key ===
                "Escape" &&
            artisanModal
                .classList
                .contains("open")
        ) {
            closeArtisanModal();
        }
    }
);

function populateRegionSelects(features) {
    const sortedRegions = [...features].sort((a, b) =>
        a.properties.name.localeCompare(b.properties.name)
    );

    const fillSelect = (select, firstLabel) => {
        if (!select) {
            return;
        }

        const previousValue = select.value;

        select.innerHTML = "";
        select.add(new Option(firstLabel, ""));

        sortedRegions.forEach((feature) => {

            select.add(
                new Option(feature.properties.name, String(feature.id))
            );
        });

        if ([...select.options].some((o) => o.value === previousValue)) {
            select.value = previousValue;
        }
    };

    fillSelect(regionFilter, "All regions");
    fillSelect(
        document.getElementById("artisanRegion"),
        "Detect from location"
    );
}

// Draw the route buffer and show the workshops inside it.
async function showArtisansAlongRoute(routeId, distanceMetres) {
    try {
        setStatus("Finding artisans along the route...");

        const response = await fetch(
            `/api/v1/routes/${encodeURIComponent(routeId)}/artisans-nearby/?distance_m=${encodeURIComponent(distanceMetres)}`
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                formatApiErrors(data) || "Unable to run the route search."
            );
        }

        bufferLayer.clearLayers();

        // The buffer polygon comes back in "query.search_area".
        const corridor = L.geoJSON(data.query.search_area, {
            style: {
                color: "#a2512e",
                weight: 1,
                dashArray: "4, 4",
                fillColor: "#a2512e",
                fillOpacity: 0.08,
            },
            interactive: false,
        }).addTo(bufferLayer);

        const features = data.features || [];

        showResults(features);

        map.closePopup();
        map.fitBounds(corridor.getBounds(), { padding: [30, 30] });

        if (resultsSubtitle) {
            resultsSubtitle.textContent =
                `Within ${data.query.distance_m} m of ${data.query.route_name}`;
        }

        setStatus(
            `${data.count} artisan${data.count === 1 ? "" : "s"} within ` +
            `${data.query.distance_m} m of ${data.query.route_name}`
        );
    } catch (error) {
        console.error(error);
        setStatus(error.message);
    }
}

map.on("popupopen", (event) => {
    const popupElement = event.popup.getElement();

    if (!popupElement) {
        return;
    }

    popupElement
        .querySelectorAll(".route-buffer-btn")
        .forEach((button) => {
            button.addEventListener("click", (clickEvent) => {
                clickEvent.stopPropagation();

                showArtisansAlongRoute(
                    button.dataset.routeId,
                    button.dataset.distance
                );
            });
        });
});

function renderRouteCards(features) {
    const container = document.getElementById("routeCards");

    if (!container) {
        return;
    }

    if (features.length === 0) {
        container.innerHTML =
            '<p class="text-muted">No heritage routes yet.</p>';
        return;
    }

    container.innerHTML = features.map((feature) => {
        const p = feature.properties;

        return `
            <article class="route-card">
                <div class="result-category">
                    ${escapeHtml(p.route_type_display)}
                    <span class="route-distance">· ${escapeHtml(p.distance_km ?? "?")} km</span>
                </div>
                <h3>${escapeHtml(p.name)}</h3>
                <p>${escapeHtml(p.description)}</p>
                <div class="route-card-actions">
                    <button type="button" class="route-card-btn"
                        data-action="show" data-route-id="${escapeHtml(feature.id)}">
                        Show on map
                    </button>
                    <button type="button" class="route-card-btn primary"
                        data-action="buffer" data-route-id="${escapeHtml(feature.id)}">
                        Artisans within 200 m
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

document.getElementById("routeCards")?.addEventListener("click", (event) => {
    const button = event.target.closest(".route-card-btn");

    if (!button) {
        return;
    }

    const routeId = button.dataset.routeId;

    document.getElementById("explore").scrollIntoView({ behavior: "smooth" });

    if (button.dataset.action === "buffer") {
        showArtisansAlongRoute(routeId, 200);
        return;
    }

    const layer = routeLayersById[routeId];

    if (layer) {
        if (toggleRoutes && !toggleRoutes.checked) {
            toggleRoutes.checked = true;
            map.addLayer(routeLayer);
        }

        map.fitBounds(layer.getBounds(), { padding: [40, 40] });
        layer.openPopup(layer.getCenter());
    }
});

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

setLegendCollapsed(window.matchMedia("(max-width: 820px)").matches);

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
        button.textContent = "📍";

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

// "✕ Hide heritage sites" button in the bottom-left corner of the map.
// It only appears while heritage places are shown.
const HeritageHideControl = L.Control.extend({
    options: { position: "bottomleft" },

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

// Remove the circle and the dots, and hide the button again.
function clearHeritageSites() {
    heritageLayer.clearLayers();
    heritageHideButton.hidden = true;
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
    heritageHideButton.textContent =
        `✕ Hide ${features.length} heritage site${features.length === 1 ? "" : "s"}`;
    heritageHideButton.hidden = false;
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

    if (!box) {
        return;
    }

    box.querySelector(".popup-heritage-btn").addEventListener(
        "click",
        () => showHeritageNearby(box, event.popup)
    );
});

// ---------- PWA (installable app + offline use) ----------

// Register the service worker (templates/pwa/sw.js, served at /sw.js).
// Browsers only allow this on HTTPS or on localhost.
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch((error) => {
            console.warn("Service worker could not be registered:", error);
        });
    });
}

// Show the offline banner while there is no connection.
const offlineBanner = document.getElementById("offlineBanner");

function updateOnlineStatus() {
    offlineBanner.hidden = navigator.onLine;

    if (!navigator.onLine) {
        setStatus("Offline: showing the last saved data.");
    }
}

window.addEventListener("offline", updateOnlineStatus);
window.addEventListener("online", () => {
    updateOnlineStatus();
    setStatus("Back online. Reload the page to get the latest data.");
});
updateOnlineStatus();

// "Install app" button. Chrome fires beforeinstallprompt when the app
// can be installed; we keep the event and show our own button instead.
const installAppBtn = document.getElementById("installAppBtn");
let installPrompt = null;

window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    installAppBtn.hidden = false;
});

installAppBtn.addEventListener("click", async () => {
    if (!installPrompt) {
        return;
    }

    installPrompt.prompt();
    await installPrompt.userChoice;

    // The saved prompt can only be used once.
    installPrompt = null;
    installAppBtn.hidden = true;
});

window.addEventListener("appinstalled", () => {
    installAppBtn.hidden = true;
});

initialiseMap();
