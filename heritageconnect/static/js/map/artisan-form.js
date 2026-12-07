// HeritageConnect map page - artisan-form.js
// Add / edit / delete a workshop: the form window, the small map for
// choosing the location and the address search.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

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
                lastManualPinTime = Date.now();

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

    const searchStartTime = Date.now();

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

        // The user clicked the map while we were searching: keep their pin.
        if (lastManualPinTime > searchStartTime) {
            artisanFormMessage.textContent =
                "Address found, but your own pin on the map was kept.";
            artisanFormMessage.classList.add("success");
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
