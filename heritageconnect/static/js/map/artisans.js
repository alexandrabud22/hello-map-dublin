// HeritageConnect map page - artisans.js
// Artisan cards and markers, loading data from the API, filters and
// the spatial searches (nearby, nearest, by region).
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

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
            artisanPopupElement(feature),
            artisanPopupOptions()
        );

        // Opening a marker's popup (a click, or Enter on a focused marker)
        // selects its card too. Leaflet opens the popup on Enter without
        // a "click" event, so "popupopen" covers mouse and keyboard.
        marker.on("popupopen", () => setActiveArtisan(feature.id));

        // The cluster group re-draws markers when the map zooms, which
        // resets their CSS classes, so put the highlight back.
        marker.on("add", () => {
            if (feature.id === activeArtisanId) {
                marker.getElement()?.classList.add("is-active");
            }
        });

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

// ---------- Sorting the cards ("Sort by") ----------

const sortSelect = document.getElementById("sortSelect");

// The cards shown last, so "Sort by" can sort them again without
// redrawing the map markers (an open popup stays open).
let lastResults = [];

// Remembered between visits; localStorage can fail (private mode).
try {
    sortSelect.value = localStorage.getItem("heritage-sort") || "name";
} catch (error) {
    sortSelect.value = "name";
}

sortSelect.addEventListener("change", () => {
    try {
        localStorage.setItem("heritage-sort", sortSelect.value);
    } catch (error) {
        // Not important: the cards are just sorted by name next visit.
    }
    updateResults(lastResults);
});

function sortArtisans(features) {
    const lastStop = artisanById(trailIds[trailIds.length - 1]);

    // Options that need a point or a trail are greyed out without one.
    sortSelect.querySelector('[value="near"]').disabled = !selectedLocation;
    sortSelect.querySelector('[value="trail"]').disabled = !lastStop;
    if (sortSelect.selectedOptions[0]?.disabled) {
        sortSelect.value = "name";
    }

    const byName = (a, b) => a.properties.name.localeCompare(b.properties.name);
    // Metres from a point, measured by Leaflet (the API already did the
    // spatial search; this only orders the cards on screen).
    const metresFrom = (lat, lng) => (feature) => map.distance(
        [lat, lng],
        [feature.geometry.coordinates[1], feature.geometry.coordinates[0]]
    );
    const sorted = [...features];

    switch (sortSelect.value) {
    case "near": {
        const distance = metresFrom(selectedLocation.lat, selectedLocation.lng);
        return sorted.sort((a, b) => distance(a) - distance(b));
    }
    case "trail": {
        // Makers already in the trail go last: the next stop is at the top.
        const [lng, lat] = lastStop.geometry.coordinates;
        const distance = metresFrom(lat, lng);
        const inTrail = (f) => (trailIds.includes(f.id) ? 1 : 0);
        return sorted.sort((a, b) => inTrail(a) - inTrail(b) || distance(a) - distance(b));
    }
    case "heritage":
        return sorted.sort((a, b) =>
            (b.properties.heritage_nearby || 0) - (a.properties.heritage_nearby || 0) || byName(a, b));
    case "craft":
        return sorted.sort((a, b) =>
            a.properties.craft_type.localeCompare(b.properties.craft_type) || byName(a, b));
    default:
        return sorted.sort(byName);
    }
}

function updateResults(features) {
    lastResults = features;
    features = sortArtisans(features);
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

        // Used to find the card again when its marker is clicked.
        result.dataset.artisanId = feature.id;

        if (feature.id === activeArtisanId) {
            result.classList.add("selected");
            result.setAttribute("aria-current", "true");
        }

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

            ${
                properties.heritage_nearby
                    ? `<p class="result-heritage">🏛 ${properties.heritage_nearby} heritage site${properties.heritage_nearby === 1 ? "" : "s"} within 500 m</p>`
                    : ""
            }

            <div class="result-footer">

                <span>
                    ${
                        escapeHtml(properties.region_name ||
                        "Independent artisan")
                    }
                </span>

                <button
                    type="button"
                    class="trail-toggle-btn"
                    data-artisan-id="${escapeHtml(feature.id)}"
                    aria-pressed="${trailIds.includes(feature.id)}"
                >
                    ${trailIds.includes(feature.id) ? "✓ In trail" : "+ Add to trail"}
                </button>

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

                // Highlight this card and its marker.
                setActiveArtisan(feature.id);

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

        // Saved trail: forget makers that no longer exist, then show it.
        trailIds = trailIds.filter((id) => artisanById(id));
        saveTrail();
        renderTrailBar();

        // The region numbers change when workshops are added or removed.
        loadRegionStats();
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
                pane: "regionsPane",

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

                        regionLayersById[feature.id] = layer;

                        // Highlight the region while the mouse is over it.
                        layer.on("mouseover", () => {
                            layer.setStyle(REGION_HOVER_STYLE);
                            layer.bringToFront();
                        });

                        // Back to its normal (or shaded) colour.
                        layer.on("mouseout", () => {
                            layer.setStyle(regionStyleFor(feature.id));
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

        applyRegionShading();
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

        // A nearby search is easiest to read closest first.
        sortSelect.value = "near";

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
