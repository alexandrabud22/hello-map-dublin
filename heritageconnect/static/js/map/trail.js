// HeritageConnect map page - trail.js
// Craft trail: choosing 2-6 makers and opening the Craft Trail page.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// ---------- Craft trail (several makers in one walking route) ----------
// Pick 2-6 makers, then Django orders them (nearest next, PostGIS) and
// OSRM draws one walking route through all of them.

const MAX_TRAIL_STOPS = 6;
const trailBar = document.getElementById("trailBar");

function artisanById(id) {
    return artisanData.find((feature) => feature.id === id);
}

// "+ Add to trail" <-> "✓ In trail" on a card or popup button.
function updateTrailButton(button) {
    const inTrail = trailIds.includes(Number(button.dataset.artisanId));
    button.textContent = inTrail ? "✓ In trail" : "+ Add to trail";
    button.setAttribute("aria-pressed", String(inTrail));
    button.classList.toggle("in-trail", inTrail);
}

function toggleTrailStop(id) {
    if (trailIds.includes(id)) {
        trailIds = trailIds.filter((trailId) => trailId !== id);
    } else if (trailIds.length >= MAX_TRAIL_STOPS) {
        setStatus(`A trail can have at most ${MAX_TRAIL_STOPS} makers.`);
        return;
    } else {
        trailIds.push(id);
    }

    saveTrail();
    renderTrailBar();

    // Sort the cards again: "Closest to last trail stop" changes with every
    // stop, and that option is only available while the trail has a stop.
    updateResults(lastResults);
}

function renderTrailBar() {
    document
        .querySelectorAll(".trail-toggle-btn, .popup-trail-btn")
        .forEach(updateTrailButton);

    if (!trailBar) {
        return;
    }
    trailBar.hidden = trailIds.length === 0;

    document.getElementById("trailCount").textContent =
        `${trailIds.length} of ${MAX_TRAIL_STOPS} makers` +
        (trailIds.length < 2 ? " · add at least 2" : "");

    document.getElementById("trailChips").innerHTML = trailIds
        .map((id) => {
            const feature = artisanById(id);
            const name = feature ? feature.properties.name : `Maker ${id}`;
            return `
                <li>
                    ${escapeHtml(name)}
                    <button type="button" class="trail-chip-remove"
                            data-artisan-id="${escapeHtml(id)}"
                            aria-label="Remove ${escapeHtml(name)} from the trail">✕</button>
                </li>
            `;
        })
        .join("");

    document.getElementById("planTrailBtn").disabled = trailIds.length < 2;
}

// One click listener for all the "+ Add to trail" buttons on the cards.
// It listens in the capture phase (true), so it runs before the card's own
// click listener and can stop the card from also moving the map.
resultsContainer.addEventListener("click", (event) => {
    const button = event.target.closest(".trail-toggle-btn");
    if (button) {
        event.stopPropagation();
        toggleTrailStop(Number(button.dataset.artisanId));
    }
}, true);

document.getElementById("trailChips")?.addEventListener("click", (event) => {
    const remove = event.target.closest(".trail-chip-remove");
    if (remove) {
        toggleTrailStop(Number(remove.dataset.artisanId));
    }
});

document.getElementById("clearTrailBtn")?.addEventListener("click", () => {
    trailIds = [];
    saveTrail();
    renderTrailBar();

    // Sort the cards again: "Closest to last trail stop" changes with every
    // stop, and that option is only available while the trail has a stop.
    updateResults(lastResults);
});

// "Plan my trail →" opens the Craft Trail page, which draws the route on
// its own calm map (this map already has clusters, routes and regions).
// The makers go in the link, plus the point chosen on the map as start.
function planTrail() {
    const query = new URLSearchParams({ stops: trailIds.join(",") });
    if (selectedLocation) {
        query.set(
            "start",
            `${selectedLocation.lat.toFixed(5)},${selectedLocation.lng.toFixed(5)}`
        );
    }
    window.location.href = `/heritage/trail/?${query}`;
}

document.getElementById("planTrailBtn")?.addEventListener("click", planTrail);
