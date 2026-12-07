// HeritageConnect map page - routes.js
// Heritage routes: the route cards and the makers within 200 m / 500 m
// of a route (ST_Buffer through the API).
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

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
