// Application start-up and screen logic (based on Lab 11's app.js).
// The layout follows the website: intro, filters, map, artisan cards
// and heritage routes on one scrolling page.
class HeritageApp {
    constructor() {
        this.initialized = false;
        this.artisans = [];
        this.regions = [];
        this.routes = [];

        // Chosen search point (map tap or GPS) and the last search result.
        this.searchPoint = null;
        this.searchResults = null;
        this.searchLabel = "";

        // Craft trail: ids of the chosen workshops (2 to 6).
        this.trailIds = [];
        // Workshop highlighted on the map and in the list.
        this.activeId = null;
    }

    async init() {
        if (this.initialized) {
            return;
        }
        this.initialized = true;
        console.log("Initializing HeritageConnect app...");

        mapManager.initialize();
        mapManager.onMapClick = (lat, lng) => this.setSearchPoint(lat, lng, "Search location selected");
        mapManager.onLocate = () => this.useMyLocation();
        mapManager.onSelectArtisan = (id) => this.setActiveCard(id);

        this.fillCraftOptions();
        this.bindEvents();
        network.updateStatus();
        this.updateOfflineBanner();

        await auth.checkSavedToken();
        this.updateHeader();
        await this.loadData();
    }

    bindEvents() {
        const byId = (id) => document.getElementById(id);

        byId("searchInput").addEventListener("input", () => this.render());
        byId("craftFilter").addEventListener("change", () => this.render());
        byId("regionFilter").addEventListener("change", () => this.render());

        byId("nearbyBtn").addEventListener("click", () => this.searchNearby());
        byId("nearestBtn").addEventListener("click", () => this.findNearest());
        byId("heritageBtn").addEventListener("click", () => this.heritageNearMe());
        mapManager.onAlerts = () => this.toggleAlerts();

        // Sort: remember the choice on the phone.
        const sortSelect = byId("sortSelect");
        sortSelect.value = savedSort();
        sortSelect.addEventListener("change", () => {
            saveSort(sortSelect.value);
            this.renderList();
        });
        byId("geofenceClose").addEventListener("click", () => this.hideAlert());
        byId("geofenceView").addEventListener("click", () => {
            this.hideAlert();
            if (this.alertArtisanId) {
                this.openDetails(this.alertArtisanId);
            }
        });
        byId("clearSearchBtn").addEventListener("click", () => this.clearSearch());

        byId("reloadBtn").addEventListener("click", () => this.loadData());
        byId("accountBtn").addEventListener("click", () => this.openAccount());
        byId("addBtn").addEventListener("click", () => this.openAddForm());
        byId("panelClose").addEventListener("click", () => closePanel());

        // One click listener per list (event delegation). Each card has
        // three buttons: the card itself, "Map" and "+ Trail".
        byId("results").addEventListener("click", (event) => {
            const card = event.target.closest(".result-item");
            if (!card) {
                return;
            }
            const id = Number(card.dataset.id);
            if (event.target.closest(".card-map-btn")) {
                this.showOnMap(id);
            } else if (event.target.closest(".card-trail-btn")) {
                this.toggleTrailStop(id);
            } else if (event.target.closest(".result-main")) {
                this.openDetails(id);
            }
        });

        // Craft trail bar.
        byId("planTrailBtn").addEventListener("click", () => this.planTrail());
        byId("clearTrailBtn").addEventListener("click", () => this.clearTrail());
        byId("trailChips").addEventListener("click", (event) => {
            const remove = event.target.closest(".trail-chip-remove");
            if (remove) {
                this.toggleTrailStop(Number(remove.dataset.id));
            }
        });

        // Android back button (Cordova) and Escape close the bottom sheet
        // first, instead of leaving the app.
        document.addEventListener("backbutton", () => {
            if (!byId("panel").hidden) {
                closePanel();
            } else if (navigator.app && navigator.app.exitApp) {
                navigator.app.exitApp();
            }
        }, false);
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !byId("panel").hidden) {
                closePanel();
            }
        });
        byId("routeCards").addEventListener("click", (event) => {
            const card = event.target.closest(".route-card");
            if (card) {
                mapManager.focusRoute(Number(card.dataset.id));
                byId("explore").scrollIntoView({ behavior: "smooth" });
            }
        });

        // Connection changes: update the banner and reload when back online.
        for (const target of [document, window]) {
            target.addEventListener("offline", () => this.updateOfflineBanner());
            target.addEventListener("online", () => {
                this.updateOfflineBanner();
                this.loadData();
            });
        }
    }

    // ---------- Data ----------

    // Load the three layers at the same time. Offline, the copies saved
    // on the phone are used instead.
    async loadData() {
        showLoading();

        const [artisans, regions, routes] = await Promise.all([
            network.fetchWithCache(CONFIG.ENDPOINTS.ARTISANS, CONFIG.CACHE.ARTISANS_KEY),
            network.fetchWithCache(CONFIG.ENDPOINTS.REGIONS, CONFIG.CACHE.REGIONS_KEY),
            network.fetchWithCache(CONFIG.ENDPOINTS.ROUTES, CONFIG.CACHE.ROUTES_KEY),
        ]);

        this.artisans = featuresOf(artisans.data);
        this.regions = featuresOf(regions.data);
        this.routes = featuresOf(routes.data);

        mapManager.showRegions(this.regions);
        mapManager.showRoutes(this.routes);
        this.fillRegionOptions();
        this.renderRoutes();
        this.render();

        if (!artisans.data) {
            setStatus("No data yet. Connect to the internet once to download it.");
        } else if (artisans.fromCache) {
            const saved = storage.savedAt(CONFIG.CACHE.ARTISANS_KEY);
            setStatus(`Offline: saved ${formatTime(saved)}`);
        } else {
            setStatus(`${this.artisans.length} artisans loaded`);
        }

        network.updateStatus();
        this.updateOfflineBanner();
        hideLoading();
    }

    fillCraftOptions() {
        const select = document.getElementById("craftFilter");
        for (const [key, craft] of Object.entries(CONFIG.CRAFTS)) {
            select.add(new Option(craft.label, key));
        }
    }

    fillRegionOptions() {
        const select = document.getElementById("regionFilter");
        const current = select.value;
        select.length = 1; // keep "All regions"
        for (const region of this.regions) {
            select.add(new Option(region.properties.name, region.id));
        }
        select.value = current;
    }

    // ---------- Artisan list + map markers ----------

    // Artisans shown right now: the search result (if any) or everyone,
    // then the search box, craft and region filters (like the website).
    visibleArtisans() {
        const words = document.getElementById("searchInput").value.trim().toLowerCase();
        const craftKey = document.getElementById("craftFilter").value;
        const regionId = document.getElementById("regionFilter").value;

        const list = (this.searchResults || this.artisans).filter((f) => {
            const p = f.properties;
            const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;
            const text = `${p.name} ${p.artisan_name} ${p.address} ${craft.label}`.toLowerCase();

            return (!words || text.includes(words)) &&
                (!craftKey || p.craft_type === craftKey) &&
                (!regionId || String(p.region) === regionId);
        });

        return this.sortArtisans(list);
    }

    // Order of the list, from the "Sort by" menu. Distances are worked out
    // on the phone (distanceKm), so sorting also works offline.
    sortArtisans(list) {
        const select = document.getElementById("sortSelect");
        const lastStop = this.artisans.find(
            (f) => f.id === this.trailIds[this.trailIds.length - 1]);

        // Options that need a point or a trail are greyed out without one.
        select.querySelector('[value="near"]').disabled = !this.searchPoint;
        select.querySelector('[value="trail"]').disabled = !lastStop;
        if (select.selectedOptions[0]?.disabled) {
            select.value = this.searchResults ? "near" : "name";
        }

        const byName = (a, b) => a.properties.name.localeCompare(b.properties.name);
        const metresFrom = (point) => (f) => distanceKm(
            point.lat, point.lng, f.geometry.coordinates[1], f.geometry.coordinates[0]);

        switch (select.value) {
        case "near": {
            const distance = metresFrom(this.searchPoint);
            return list.sort((a, b) => distance(a) - distance(b));
        }
        case "trail": {
            // Makers already in the trail go last: the next stop is at the top.
            const [lng, lat] = lastStop.geometry.coordinates;
            const distance = metresFrom({ lat, lng });
            const inTrail = (f) => (this.trailIds.includes(f.id) ? 1 : 0);
            return list.sort((a, b) => inTrail(a) - inTrail(b) || distance(a) - distance(b));
        }
        case "heritage":
            return list.sort((a, b) =>
                (b.properties.heritage_nearby || 0) - (a.properties.heritage_nearby || 0) || byName(a, b));
        case "craft":
            return list.sort((a, b) =>
                a.properties.craft_type.localeCompare(b.properties.craft_type) || byName(a, b));
        default:
            return list.sort(byName);
        }
    }

    render() {
        const artisans = this.visibleArtisans();
        mapManager.showArtisans(artisans);
        this.renderList(artisans);
    }

    // Only the cards (the map markers stay, so an open popup stays open).
    renderList(artisans = this.visibleArtisans()) {
        document.getElementById("resultsTitle").textContent =
            this.searchResults ? "Artisans nearby" : "Artisans";
        document.getElementById("resultsSubtitle").textContent = this.searchResults
            ? `${artisans.length} found ${this.searchLabel}.`
            : `${artisans.length} makers across Dublin.`;
        document.getElementById("clearSearchBtn").hidden = !this.searchResults;

        document.getElementById("results").innerHTML =
            artisans.map((f) => artisanCard(f, this)).join("") ||
            `<p class="muted">No artisans match your search.</p>`;
    }

    renderRoutes() {
        document.getElementById("routeCards").innerHTML = this.routes.map((f) => {
            const p = f.properties;
            const length = p.distance_km ? `${Number(p.distance_km).toFixed(1)} km` : "";
            return (
                `<button class="route-card" type="button" data-id="${escapeHtml(f.id)}">` +
                `<span class="result-craft">${escapeHtml(p.route_type_display || "Route")}</span>` +
                `<h3>${escapeHtml(p.name)}</h3>` +
                (p.description ? `<p>${escapeHtml(p.description)}</p>` : "") +
                (length ? `<p><strong>${length}</strong> · tap to show on the map</p>` : "") +
                `</button>`
            );
        }).join("") || `<p class="muted">No routes loaded yet.</p>`;
    }

    // ---------- Search point and searches ----------

    setSearchPoint(lat, lng, label, accuracy) {
        this.searchPoint = { lat, lng };
        mapManager.showSearchPoint(lat, lng, accuracy);

        const info = document.getElementById("pointInfo");
        info.textContent = `${label}: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        info.classList.add("selected");
    }

    async useMyLocation() {
        showLoading();
        try {
            const position = await getPosition();
            const { latitude, longitude, accuracy } = position.coords;
            this.setSearchPoint(latitude, longitude, "Your location", accuracy);
            mapManager.map.setView([latitude, longitude], 15);
        } catch (error) {
            setStatus(locationErrorMessage(error));
        } finally {
            hideLoading();
        }
    }

    // Search uses the tapped point, or the phone's GPS if none was chosen.
    async getSearchPoint() {
        if (!this.searchPoint) {
            await this.useMyLocation();
        }
        return this.searchPoint;
    }

    // Search Nearby: PostGIS "nearby" search online, distance worked out
    // on the phone when offline.
    async searchNearby() {
        const point = await this.getSearchPoint();
        if (!point) {
            return;
        }
        const radius = Number(document.getElementById("radiusSelect").value);

        showLoading();
        try {
            if (network.isOnline()) {
                const params = new URLSearchParams({ lat: point.lat, lng: point.lng, radius_km: radius });
                const data = await network.request(`${CONFIG.ENDPOINTS.NEARBY}?${params}`);
                this.searchResults = data.features;
                this.searchLabel = `within ${radius} km (PostGIS search)`;
            } else {
                this.searchResults = nearbyOffline(this.artisans, point.lat, point.lng, radius);
                this.searchLabel = `within ${radius} km (worked out offline)`;
            }

            mapManager.showSearchPoint(point.lat, point.lng);
            mapManager.showRadius(point.lat, point.lng, radius);
            // A nearby search is easiest to read closest first.
            document.getElementById("sortSelect").value = "near";
            this.render();
            // Stay on the map so the search circle is visible; the cards
            // below update and the user can scroll down to them.
            setStatus(`${this.searchResults.length} artisans within ${radius} km · scroll down for the list`);
        } catch (error) {
            setStatus(error.message);
        } finally {
            hideLoading();
        }
    }

    // Find Nearest: the single closest artisan to the search point.
    async findNearest() {
        const point = await this.getSearchPoint();
        if (!point) {
            return;
        }

        showLoading();
        try {
            let nearest;
            if (network.isOnline()) {
                const params = new URLSearchParams({ lat: point.lat, lng: point.lng });
                const data = await network.request(`${CONFIG.ENDPOINTS.NEAREST}?${params}`);
                nearest = data.features[0];
            } else {
                nearest = nearbyOffline(this.artisans, point.lat, point.lng, Infinity)[0];
            }
            if (!nearest) {
                setStatus("No artisans found.");
                return;
            }

            this.searchResults = [nearest];
            this.searchLabel = "closest to your point";
            this.render();
            mapManager.focusArtisan(nearest.id);
            setStatus(`Nearest: ${nearest.properties.name}`);
        } catch (error) {
            setStatus(error.message);
        } finally {
            hideLoading();
        }
    }

    clearSearch() {
        this.searchResults = null;
        this.searchPoint = null;
        mapManager.clearSearch();

        const info = document.getElementById("pointInfo");
        info.textContent = "Tap the map or the location button to choose a search location.";
        info.classList.remove("selected");

        this.render();
        setStatus(`${this.artisans.length} artisans loaded`);
    }

    // ---------- Details card ----------

    openDetails(id) {
        const feature =
            this.artisans.find((f) => f.id === id) ||
            (this.searchResults || []).find((f) => f.id === id);
        if (!feature) {
            return;
        }
        const p = feature.properties;
        const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;

        // Only show the rows that have a value.
        const rows = [
            ["Artisan", escapeHtml(p.artisan_name)],
            ["Region", escapeHtml(p.region_name)],
            ["Address", escapeHtml(p.address)],
            ["Opening hours", escapeHtml(p.opening_hours)],
            ["Phone", p.phone
                ? `<a href="tel:${escapeHtml(p.phone.replace(/[^0-9+]/g, ""))}">${escapeHtml(p.phone)}</a>`
                : ""],
            // Only real web addresses become links (never "javascript:" etc.).
            ["Website", /^https?:\/\//i.test(p.website || "")
                ? `<a href="${escapeHtml(p.website)}" target="_blank" rel="noopener">Open website</a>`
                : ""],
            ["Added by", escapeHtml(p.owner_username)],
        ].filter(([, value]) => value);

        openPanel(`
            <div class="details-craft" style="color:${craft.color}">${escapeHtml(craft.label)}</div>
            <h2>${escapeHtml(p.name)}</h2>
            ${p.description ? `<p class="details-text">${escapeHtml(p.description)}</p>` : ""}
            <dl class="details">
                ${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join("")}
            </dl>
            <div class="details-actions">
                <button id="showOnMapBtn" class="btn primary" type="button">Show on map</button>
                <button id="directionsBtn" class="btn" type="button">Directions</button>
            </div>
            <p id="directionsResult" class="directions-result" hidden></p>
            ${heritageSection("Heritage nearby")}
        `);

        // Heritage places around this workshop (OpenStreetMap data).
        const [lng, lat] = feature.geometry.coordinates;
        this.connectHeritageSection(lat, lng);

        document.getElementById("showOnMapBtn").addEventListener("click", () => this.showOnMap(id));

        document.getElementById("directionsBtn").addEventListener("click", () =>
            this.showDirections(feature)
        );
    }

    // ---------- Walking directions ----------

    // Walking route from the tapped point / GPS to the workshop.
    // Online: OSRM route through our API. Offline: straight line and an
    // estimate worked out on the phone.
    async showDirections(feature) {
        const result = document.getElementById("directionsResult");
        result.hidden = false;
        result.textContent = "Finding a walking route…";

        const start = await this.getSearchPoint();
        if (!start) {
            result.textContent = "Tap the map or allow location to choose a start point.";
            return;
        }

        const [endLng, endLat] = feature.geometry.coordinates;
        let route;

        try {
            if (!network.isOnline()) {
                throw new Error("offline");
            }
            const params = new URLSearchParams({ lat: start.lat, lng: start.lng });
            route = await network.request(`${CONFIG.ENDPOINTS.DIRECTIONS(feature.id)}?${params}`);
        } catch (error) {
            // A server answer like "too far to walk" is shown as it is.
            if (error.status === 400) {
                result.textContent = error.message;
                return;
            }
            const metres = distanceKm(start.lat, start.lng, endLat, endLng) * 1000;
            route = {
                type: "Feature",
                geometry: { type: "LineString", coordinates: [[start.lng, start.lat], [endLng, endLat]] },
                properties: {
                    distance_m: Math.round(metres),
                    duration_min: Math.max(1, Math.round(metres / 80)),
                    straight_line: true,
                },
            };
        }

        const p = route.properties;
        result.innerHTML =
            `<strong>${formatMetres(p.distance_m)}</strong> · <strong>${formatMinutes(p.duration_min)}</strong> walk` +
            (p.straight_line ? " <span>(straight line, no route service)</span>" : "");

        mapManager.showDirections(route, start.lat, start.lng);
        setStatus(`Walking route to ${feature.properties.name}: ${formatMetres(p.distance_m)}, ${formatMinutes(p.duration_min)}`);
    }

    // ---------- Card <-> map link ----------

    // "Map" on a card: scroll up to the map and open the marker.
    showOnMap(id) {
        closePanel();
        document.getElementById("explore").scrollIntoView({ behavior: "smooth" });
        mapManager.focusArtisan(id);
    }

    // A marker was chosen on the map: highlight its card in the list.
    setActiveCard(id) {
        this.activeId = id;
        for (const card of document.querySelectorAll(".result-item")) {
            card.classList.toggle("is-active", Number(card.dataset.id) === id);
        }
    }

    // "List ↓" in a popup: scroll down to the matching card.
    showCardInList(id) {
        const card = document.querySelector(`.result-item[data-id="${id}"]`);
        if (!card) {
            setStatus("This maker is hidden by the filters.");
            return;
        }
        this.setActiveCard(id);
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.querySelector(".result-main").focus({ preventScroll: true });
    }

    // ---------- Craft trail ----------

    // "+ Trail" on a card or in a popup adds or removes a workshop.
    toggleTrailStop(id) {
        if (this.trailIds.includes(id)) {
            this.trailIds = this.trailIds.filter((stopId) => stopId !== id);
        } else if (this.trailIds.length >= CONFIG.MAX_TRAIL_STOPS) {
            setStatus(`A trail can have up to ${CONFIG.MAX_TRAIL_STOPS} makers.`);
            return;
        } else {
            this.trailIds.push(id);
        }
        // The old route is out of date now.
        document.getElementById("trailResult").innerHTML = "";
        this.renderTrailBar();

        // "Closest to last trail stop" changes with every stop, so the list
        // is sorted again (the map markers stay as they are).
        this.renderList();
    }

    renderTrailBar() {
        const count = this.trailIds.length;
        document.getElementById("trailBar").hidden = count === 0;
        document.getElementById("trailCount").textContent =
            `${count} of ${CONFIG.MAX_TRAIL_STOPS} makers` + (count < 2 ? " · add at least 2" : "");
        document.getElementById("planTrailBtn").disabled = count < 2;

        document.getElementById("trailChips").innerHTML = this.trailIds.map((id) => {
            const feature = this.artisans.find((f) => f.id === id);
            const name = feature ? feature.properties.name : `Maker ${id}`;
            return (
                `<li>${escapeHtml(name)}` +
                `<button class="trail-chip-remove" type="button" data-id="${id}" ` +
                `aria-label="Remove ${escapeHtml(name)} from the trail">✕</button></li>`
            );
        }).join("");

        // Update the "+ Trail" buttons on the cards without redrawing them.
        for (const button of document.querySelectorAll(".card-trail-btn")) {
            const added = this.trailIds.includes(Number(button.closest(".result-item").dataset.id));
            button.classList.toggle("in-trail", added);
            button.textContent = added ? "✓ In trail" : "+ Trail";
            button.setAttribute("aria-pressed", String(added));
        }
    }

    // Online: Django orders the stops (nearest next, PostGIS) and asks
    // OSRM for the walking route. Offline: the same idea on the phone
    // with straight lines.
    async planTrail() {
        const result = document.getElementById("trailResult");
        result.textContent = "Planning the walking trail…";
        const start = this.searchPoint; // optional

        let trail;
        try {
            if (!network.isOnline()) {
                throw new Error("offline");
            }
            const params = new URLSearchParams({ ids: this.trailIds.join(",") });
            if (start) {
                params.set("lat", start.lat);
                params.set("lng", start.lng);
            }
            trail = await network.request(`${CONFIG.ENDPOINTS.TRAIL}?${params}`);
        } catch (error) {
            // A real answer from the API (e.g. "too far to walk") is shown.
            if (error.status === 400 || error.status === 404) {
                result.textContent = error.message;
                return;
            }
            trail = trailOffline(this.trailIds.map((id) =>
                this.artisans.find((f) => f.id === id)).filter(Boolean), start);
        }

        const t = trail.properties;
        mapManager.showTrail(trail, Boolean(start));

        result.innerHTML = `
            <p class="trail-total">
                <strong>${formatMetres(t.distance_m)}</strong> ·
                <strong>${formatMinutes(t.duration_min)}</strong> walk, ${t.stops.length} makers
                ${t.straight_line ? "<span>(straight lines, no route service)</span>" : ""}
            </p>
            <ol class="trail-stops">
                ${t.stops.map((stop) => `
                    <li>
                        <strong>${escapeHtml(stop.name)}</strong>
                        <span>${escapeHtml(stop.craft_type_display)}
                        ${stop.leg_distance_m
                            ? `· ${formatMetres(stop.leg_distance_m)}, ${formatMinutes(stop.leg_duration_min)}`
                            : "· start here"}</span>
                    </li>
                `).join("")}
            </ol>
        `;

        setStatus(`Craft trail: ${formatMetres(t.distance_m)}, ${formatMinutes(t.duration_min)}`);
        document.getElementById("explore").scrollIntoView({ behavior: "smooth" });
    }

    clearTrail() {
        this.trailIds = [];
        document.getElementById("trailResult").innerHTML = "";
        mapManager.clearHeritage(); // removes the drawn route as well
        this.renderTrailBar();
    }

    // ---------- Heritage nearby (OpenStreetMap places) ----------

    // "🏛 Heritage sites near me": uses the tapped point or the phone's GPS.
    async heritageNearMe() {
        const point = await this.getSearchPoint();
        if (!point) {
            return;
        }
        openPanel(`
            <h2>Heritage sites near you</h2>
            <p class="muted">Around ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}.
            Tap the map first to search somewhere else.</p>
            ${heritageSection("Closest first")}
        `);
        this.connectHeritageSection(point.lat, point.lng);
    }

    // Load the list now and again when the radius is changed.
    connectHeritageSection(lat, lng) {
        const select = document.getElementById("heritageRadius");
        select.addEventListener("change", () => this.loadHeritage(lat, lng, select.value));
        this.loadHeritage(lat, lng, select.value);
    }

    // Django finds the places with PostGIS (and asks Overpass only for new
    // areas). The answer is saved on the phone, so it also works offline.
    async loadHeritage(lat, lng, radius) {
        const list = document.getElementById("heritageList");
        list.innerHTML = `<li class="muted">Searching OpenStreetMap…</li>`;

        const params = new URLSearchParams({
            lat: lat.toFixed(5),
            lng: lng.toFixed(5),
            radius_m: radius,
        });
        const cacheKey =
            `${CONFIG.CACHE.HERITAGE_PREFIX}${lat.toFixed(4)}_${lng.toFixed(4)}_${radius}`;

        const result = await network.fetchWithCache(
            `${CONFIG.ENDPOINTS.HERITAGE_NEARBY}?${params}`, cacheKey
        );

        // The panel may have been closed or changed while waiting.
        if (!document.body.contains(list)) {
            return;
        }

        if (!result.data) {
            list.innerHTML = `<li class="muted">Heritage places need an internet connection the first time.</li>`;
            return;
        }

        const features = result.data.features || [];
        mapManager.showHeritage(features, lat, lng, radius);

        if (features.length === 0) {
            list.innerHTML = `<li class="muted">No heritage sites within ${formatMetres(radius)}.</li>`;
        } else {
            list.innerHTML = features.slice(0, 10).map((f) => `
                <li>
                    <strong>🏛 ${escapeHtml(f.properties.name)}</strong>
                    <span>${escapeHtml(f.properties.category_display)} · ${formatMetres(f.properties.distance_m)}</span>
                </li>
            `).join("");
            if (features.length > 10) {
                list.insertAdjacentHTML("beforeend",
                    `<li class="muted">+ ${features.length - 10} more on the map</li>`);
            }
        }

        if (result.fromCache) {
            list.insertAdjacentHTML("beforeend", `<li class="muted">Offline: saved list.</li>`);
        } else if (result.data.query && result.data.query.data === "unavailable") {
            list.insertAdjacentHTML("beforeend",
                `<li class="muted">OpenStreetMap is busy, showing saved places only.</li>`);
        }
        setStatus(`${features.length} heritage sites within ${formatMetres(radius)}`);
    }

    // ---------- Nearby alerts (geofencing) ----------

    toggleAlerts() {
        if (geofence.isOn()) {
            geofence.stop();
            mapManager.clearUserPosition();
            this.hideAlert();
            setStatus("Nearby alerts off");
        } else {
            // The geofence checks the artisans saved on the phone.
            geofence.getArtisans = () => this.artisans;
            geofence.onMove = (lat, lng, accuracy) =>
                mapManager.showUserPosition(lat, lng, accuracy);
            geofence.onEnter = (feature, metres) => this.showAlert(feature, metres);
            geofence.onError = (error) => {
                setStatus(locationErrorMessage(error));
                // No permission: switch the alerts (and the bell) off again.
                if (error.code === 1) {
                    geofence.stop();
                    mapManager.setAlertsOn(false);
                }
            };

            try {
                geofence.start();
                setStatus(`Nearby alerts on: you will be told within ${CONFIG.GEOFENCE.ENTER_M} m of a workshop`);
            } catch (error) {
                setStatus(error.message);
                return;
            }
        }

        mapManager.setAlertsOn(geofence.isOn());
    }

    showAlert(feature, metres) {
        const p = feature.properties;
        const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;
        const openText = openNowText(p.opening_hours);

        this.alertArtisanId = feature.id;
        document.getElementById("geofenceText").innerHTML = `
            <strong>You're ${Math.round(metres)} m from ${escapeHtml(p.name)}</strong>
            <span>${escapeHtml(craft.label)} by ${escapeHtml(p.artisan_name)}${openText ? " · " + escapeHtml(openText) : ""}</span>
        `;
        document.getElementById("geofenceToast").hidden = false;

        // Short double buzz (needs the VIBRATE permission, see config.xml).
        if (navigator.vibrate) {
            navigator.vibrate([200, 100, 200]);
        }
        setStatus(`Near ${p.name}`);
    }

    hideAlert() {
        document.getElementById("geofenceToast").hidden = true;
    }

    // ---------- Add artisan ----------

    // + Add: a new workshop at the chosen point or the phone's GPS position.
    async openAddForm() {
        if (!network.isOnline()) {
            setStatus("Adding an artisan needs an internet connection.");
            return;
        }
        if (!auth.isLoggedIn()) {
            this.openAccount();
            return;
        }

        let point = this.searchPoint;
        let where = "the point you chose on the map";
        if (!point) {
            showLoading();
            try {
                const position = await getPosition();
                point = { lat: position.coords.latitude, lng: position.coords.longitude };
                where = "your current location";
            } catch (error) {
                // No GPS (e.g. permission denied): use the middle of the map.
                point = mapManager.center();
                where = "the centre of the map";
            }
            hideLoading();
        }

        const options = Object.entries(CONFIG.CRAFTS)
            .map(([key, c]) => `<option value="${key}">${escapeHtml(c.label)}</option>`)
            .join("");

        openPanel(`
            <h2>Add an artisan</h2>
            <p class="muted">The workshop will be placed at ${where}
            (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}).
            Tip: tap the map first to choose another place.</p>
            <form id="addForm" class="form">
                <label>Workshop name<input name="name" required maxlength="150"></label>
                <label>Artisan name<input name="artisan_name" required maxlength="150"></label>
                <label>Craft category<select name="craft_type">${options}</select></label>
                <label>Address<input name="address" required maxlength="255"></label>
                <label>Description<textarea name="description" rows="2"></textarea></label>
                <p id="formMessage" class="form-message" role="alert"></p>
                <button class="btn primary" type="submit">Save artisan</button>
            </form>
        `);

        document.getElementById("addForm").addEventListener("submit", (event) => {
            event.preventDefault();
            this.saveArtisan(event.target, point);
        });
    }

    async saveArtisan(form, point) {
        const message = document.getElementById("formMessage");
        const values = Object.fromEntries(new FormData(form));

        // The API expects a GeoJSON Feature (longitude first).
        const feature = {
            type: "Feature",
            geometry: { type: "Point", coordinates: [point.lng, point.lat] },
            properties: values,
        };

        message.textContent = "Saving...";
        try {
            const created = await network.request(CONFIG.ENDPOINTS.CREATE_ARTISAN, {
                method: "POST",
                body: feature,
            });

            closePanel();
            this.clearSearch();
            await this.loadData();
            document.getElementById("explore").scrollIntoView({ behavior: "smooth" });
            mapManager.focusArtisan(created.id);
            setStatus(`Saved "${created.properties.name}"`);
        } catch (error) {
            if (error.status === 401) {
                auth.save(null, null);
                this.updateHeader();
            }
            message.textContent = error.message;
        }
    }

    // ---------- Account ----------

    // Login form, or logout when already logged in.
    openAccount() {
        if (auth.isLoggedIn()) {
            openPanel(`
                <h2>Account</h2>
                <p>Logged in as <strong>${escapeHtml(auth.username)}</strong>.</p>
                <button id="logoutBtn" class="btn" type="button">Log out</button>
            `);
            document.getElementById("logoutBtn").addEventListener("click", async () => {
                await auth.logout();
                this.updateHeader();
                closePanel();
                setStatus("Logged out");
            });
            return;
        }

        openPanel(`
            <h2>Log in</h2>
            <p class="muted">Use your HeritageConnect website account.</p>
            <form id="loginForm" class="form">
                <label>Username<input name="username" autocomplete="username" required></label>
                <label>Password<input name="password" type="password"
                    autocomplete="current-password" required></label>
                <p id="formMessage" class="form-message" role="alert"></p>
                <button class="btn primary" type="submit">Log in</button>
            </form>
        `);

        document.getElementById("loginForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const message = document.getElementById("formMessage");
            const { username, password } = Object.fromEntries(new FormData(event.target));

            if (!network.isOnline()) {
                message.textContent = "Logging in needs an internet connection.";
                return;
            }

            message.textContent = "Logging in...";
            try {
                await auth.login(username, password);
                this.updateHeader();
                closePanel();
                setStatus(`Logged in as ${auth.username}`);
            } catch (error) {
                // Do not say if the username or the password was wrong.
                message.textContent =
                    error.status === 400 ? "Wrong username or password." : error.message;
            }
        });
    }

    updateHeader() {
        document.getElementById("accountBtn").textContent =
            auth.isLoggedIn() ? auth.username : "Login";
        // Like the website: "+ Add" only for logged-in users.
        document.getElementById("addBtn").hidden = !auth.isLoggedIn();
    }

    updateOfflineBanner() {
        document.getElementById("offlineBanner").hidden = network.isOnline();
        network.updateStatus();
    }
}

// ---------- Small helpers ----------

// Card in the artisan list (same content as the website's result cards).
// The card is an <article> with three buttons inside (a button cannot
// hold other buttons): open details, show on the map, add to the trail.
function artisanCard(f, state) {
    const p = f.properties;
    const craft = CONFIG.CRAFTS[p.craft_type] || CONFIG.CRAFTS.OTHER;
    const inTrail = state.trailIds.includes(f.id);
    const active = state.activeId === f.id;
    return (
        `<article class="result-item${active ? " is-active" : ""}" data-id="${escapeHtml(f.id)}">` +
        `<button class="result-main" type="button" aria-label="Details for ${escapeHtml(p.name)}">` +
        `<span class="result-craft">${escapeHtml(craft.label)}</span>` +
        `<h3>${escapeHtml(p.name)}</h3>` +
        `<p>${escapeHtml(p.artisan_name)}</p>` +
        `<p>${escapeHtml(p.address)}</p>` +
        // Heritage score from the API: heritage places within 500 m.
        (p.heritage_nearby
            ? `<p class="result-heritage">🏛 ${p.heritage_nearby} heritage site${p.heritage_nearby === 1 ? "" : "s"} within 500 m</p>`
            : "") +
        `</button>` +
        `<div class="card-actions">` +
        (p.distance_km !== undefined
            ? `<span class="result-distance">${Number(p.distance_km).toFixed(2)} km away</span>`
            : "") +
        `<button class="card-map-btn" type="button">Map</button>` +
        `<button class="card-trail-btn${inTrail ? " in-trail" : ""}" type="button" aria-pressed="${inTrail}">` +
        `${inTrail ? "✓ In trail" : "+ Trail"}</button>` +
        `</div>` +
        `</article>`
    );
}

// Lists come back paginated ({results: {features}}), searches as {features}.
// The "Heritage nearby" part of a panel: radius choice + list.
function heritageSection(title) {
    return `
        <section class="heritage-nearby">
            <div class="heritage-head">
                <h3>🏛 ${escapeHtml(title)}</h3>
                <select id="heritageRadius" aria-label="Heritage search radius">
                    <option value="500">500 m</option>
                    <option value="1000">1 km</option>
                    <option value="2000">2 km</option>
                </select>
            </div>
            <ul id="heritageList" class="heritage-list"></ul>
            <p class="muted small">Data © OpenStreetMap contributors</p>
        </section>
    `;
}

function featuresOf(data) {
    if (!data) {
        return [];
    }
    return (data.results && data.results.features) || data.features || [];
}

// GPS position as a Promise. On the phone this uses the geolocation plugin.
function getPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Location is not available on this device."));
            return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 60000,
        });
    });
}

function locationErrorMessage(error) {
    if (error && error.code === 1) {
        return "Location permission was denied. Tap the map instead.";
    }
    if (error && error.code !== undefined) {
        return "Could not find your location. Tap the map instead.";
    }
    return (error && error.message) || "Something went wrong.";
}

// Offline search: straight-line distance (haversine formula) to each
// saved artisan, keeping those inside the radius, nearest first.
function nearbyOffline(artisans, lat, lng, radiusKm) {
    return artisans
        .map((f) => {
            const [aLng, aLat] = f.geometry.coordinates;
            const distance = distanceKm(lat, lng, aLat, aLng);
            return { ...f, properties: { ...f.properties, distance_km: distance } };
        })
        .filter((f) => f.properties.distance_km <= radiusKm)
        .sort((a, b) => a.properties.distance_km - b.properties.distance_km);
}

// Offline craft trail: from the start (or the first maker) always walk
// to the closest maker not visited yet, joined by straight lines.
function trailOffline(features, start) {
    const left = [...features];
    let current = start || {
        lat: left[0].geometry.coordinates[1],
        lng: left[0].geometry.coordinates[0],
    };
    const coordinates = [[current.lng, current.lat]];
    const stops = [];
    let total = 0;

    while (left.length) {
        left.sort((a, b) =>
            distanceKm(current.lat, current.lng, a.geometry.coordinates[1], a.geometry.coordinates[0]) -
            distanceKm(current.lat, current.lng, b.geometry.coordinates[1], b.geometry.coordinates[0]));
        const next = left.shift();
        const [lng, lat] = next.geometry.coordinates;
        const metres = distanceKm(current.lat, current.lng, lat, lng) * 1000;
        const craft = CONFIG.CRAFTS[next.properties.craft_type] || CONFIG.CRAFTS.OTHER;
        total += metres;

        stops.push({
            order: stops.length + 1,
            id: next.id,
            name: next.properties.name,
            craft_type_display: craft.label,
            lat,
            lng,
            leg_distance_m: Math.round(metres),
            leg_duration_min: Math.round(metres / 80),
        });
        if (metres > 0) {
            coordinates.push([lng, lat]);
        }
        current = { lat, lng };
    }

    const first = { lat: coordinates[0][1], lng: coordinates[0][0] };
    return {
        type: "Feature",
        geometry: { type: "LineString", coordinates },
        properties: {
            distance_m: Math.round(total),
            duration_min: Math.max(1, Math.round(total / 80)),
            straight_line: true,
            start: first,
            stops,
        },
    };
}

// The chosen "Sort by" option is kept on the phone. localStorage can
// fail (e.g. private mode), so it falls back to name order.
function savedSort() {
    try {
        return localStorage.getItem("heritage-sort") || "name";
    } catch (error) {
        return "name";
    }
}

function saveSort(value) {
    try {
        localStorage.setItem("heritage-sort", value);
    } catch (error) {
        // Not important: the list just starts sorted by name next time.
    }
}

function distanceKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatTime(date) {
    return date
        ? date.toLocaleString([], { dateStyle: "short", timeStyle: "short" })
        : "at an unknown time";
}

function setStatus(text) {
    document.getElementById("statusText").textContent = text;
}

function openPanel(html) {
    document.getElementById("panelContent").innerHTML = html;
    document.getElementById("panel").hidden = false;
}

function closePanel() {
    document.getElementById("panel").hidden = true;
}

function showLoading() {
    document.getElementById("loading").classList.remove("hidden");
}

function hideLoading() {
    document.getElementById("loading").classList.add("hidden");
}

// ---------- Start the app ----------
const app = new HeritageApp();

// Inside Cordova, wait until the plugins are ready (Lab 11).
document.addEventListener("deviceready", () => {
    console.log("Cordova device ready");
    app.init();
}, false);

// Fallback for testing in a normal browser.
if (!window.cordova) {
    console.log("Running in browser mode");
    window.addEventListener("load", () => app.init());
}
