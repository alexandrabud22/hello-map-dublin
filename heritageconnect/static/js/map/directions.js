// HeritageConnect map page - directions.js
// Walking directions to a workshop (OSRM through our own API).
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// ---------- Walking directions (OSRM, through our own API) ----------

// Start point: the point chosen on the map (click or the location button), otherwise the
// browser's location.
function getDirectionsStart() {
    if (selectedLocation) {
        return Promise.resolve(selectedLocation);
    }

    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("no geolocation"));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (position) => resolve({
                lat: position.coords.latitude,
                lng: position.coords.longitude,
            }),
            reject,
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
        );
    });
}

async function showDirections(box, popup) {
    const result = box.querySelector(".popup-directions-result");
    const artisanId = box.querySelector(".popup-directions-btn").dataset.artisanId;

    result.textContent = "Finding a walking route…";
    popup.update();

    let start;
    try {
        start = await getDirectionsStart();
    } catch (error) {
        result.textContent =
            "Choose a start point first: click the map or use the location button, then try again.";
        popup.update();
        return;
    }

    try {
        const response = await fetch(
            `/api/v1/artisans/${encodeURIComponent(artisanId)}/directions/?lat=${start.lat}&lng=${start.lng}`
        );
        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error?.details?.lat?.[0] ||
                data.error?.message ||
                "Unable to find a route."
            );
        }

        const route = data.properties;

        // Draw the route: a white outline under a coloured line, so it is
        // easy to see on top of the map.
        directionsLayer.clearLayers();
        L.geoJSON(data, { style: { color: "#ffffff", weight: 8, opacity: 0.9 } })
            .addTo(directionsLayer);
        const line = L.geoJSON(data, {
            style: {
                color: "#2f6f8f",
                weight: 5,
                dashArray: route.straight_line ? "6 8" : null,
            },
        }).addTo(directionsLayer);

        L.circleMarker([start.lat, start.lng], {
            radius: 7,
            color: "#ffffff",
            weight: 3,
            fillColor: "#2f6f8f",
            fillOpacity: 1,
        }).bindTooltip("Start").addTo(directionsLayer);

        const summary = route.straight_line
            ? `About <strong>${formatMetres(route.distance_m)}</strong> · ` +
              `<strong>${formatMinutes(route.duration_min)}</strong> walk ` +
              `<span>(route service busy: straight line)</span>`
            : `<strong>${formatMetres(route.distance_m)}</strong> · ` +
              `<strong>${formatMinutes(route.duration_min)}</strong> walk`;
        result.innerHTML = summary;

        // Zoom to the whole route. This closes the artisan popup (its marker
        // is re-drawn), so the summary is shown again at the workshop.
        const end = data.geometry.coordinates[data.geometry.coordinates.length - 1];
        // On a narrow map the popup is kept narrower and below the map
        // buttons, so it is not cut off or covered by "Map layers".
        const mapWidth = map.getSize().x;
        const narrow = mapWidth < 600;
        const showSummary = () => {
            L.popup({
                className: "directions-popup",
                maxWidth: Math.max(180, Math.min(300, mapWidth - 100)),
                // Narrow map: open below the buttons on the left (zoom, location, Clear).
                autoPanPaddingTopLeft: narrow ? [20, 260] : [70, 70],
                autoPanPaddingBottomRight: narrow ? [20, 80] : [70, 70],
            })
                .setLatLng([end[1], end[0]])
                .setContent(`<strong>${escapeHtml(route.artisan_name)}</strong><br>${summary}`)
                .openOn(map);
        };

        // Close the artisan popup so it does not cover the route, zoom to
        // the whole route, then show the short summary at the workshop.
        map.closePopup();
        map.fitBounds(line.getBounds(), { padding: [70, 70], maxZoom: 17, animate: false });
        showSummary();

        showClearButton("✕ Clear directions");
        setStatus(
            `Walking route to ${route.artisan_name}: ${formatMetres(route.distance_m)}, ` +
            `${formatMinutes(route.duration_min)} (© OpenStreetMap contributors, OSRM).`
        );
    } catch (error) {
        result.textContent = error.message;
    }

    popup.update();
}
