// HeritageConnect map page - insights.js
// Region insights: spatial statistics from PostGIS and the shaded map.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// ---------- Region insights (spatial analytics from PostGIS) ----------

// Numbers for each region by id, from /api/v1/regions/stats/.
let regionStats = {};

// Light to dark terracotta: more = darker.
const SHADE_COLOURS = ["#f4e7dd", "#e7c6ad", "#d69b77", "#bb6d45", "#8a4526"];

const shadeSelect = document.getElementById("shadeSelect");
const shadeLegend = document.getElementById("shadeLegend");

async function loadRegionStats() {
    const container = document.getElementById("regionStats");

    try {
        const response = await fetch("/api/v1/regions/stats/");
        if (!response.ok) {
            throw new Error("Unable to load region insights.");
        }
        const data = await response.json();

        regionStats = {};
        data.results.forEach((region) => {
            regionStats[region.id] = region;
        });

        renderRegionStats(data.results);
        applyRegionShading();
    } catch (error) {
        console.error(error);
        if (container) {
            container.innerHTML = `<p class="text-muted">${escapeHtml(error.message)}</p>`;
        }
    }
}

// One card per region with its numbers.
function renderRegionStats(regions) {
    const container = document.getElementById("regionStats");
    if (!container) {
        return;
    }

    // The highest density, to draw the small bars.
    const maxDensity = Math.max(...regions.map((r) => r.artisans_per_km2), 1);

    container.innerHTML = regions.map((region) => {
        const craft = CRAFT_STYLES[region.top_craft];
        const barWidth = Math.round((region.artisans_per_km2 / maxDensity) * 100);

        return `
            <button type="button" class="region-stat-card" data-region-id="${escapeHtml(region.id)}">
                <span class="region-stat-type">${escapeHtml(region.region_type)}</span>
                <h3>${escapeHtml(region.name)}</h3>

                <dl>
                    <div><dt>Area</dt><dd>${region.area_km2} km²</dd></div>
                    <div><dt>Artisans</dt><dd>${region.artisans}</dd></div>
                    <div><dt>Heritage sites</dt><dd>${region.heritage_sites}</dd></div>
                    <div><dt>Heritage route</dt><dd>${region.route_km} km</dd></div>
                </dl>

                <div class="region-density">
                    <span>${region.artisans_per_km2} artisans per km²</span>
                    <span class="region-density-bar"><span style="width: ${barWidth}%"></span></span>
                </div>

                <p class="region-top-craft">
                    ${craft
                        ? `Main craft: ${craft.icon} ${escapeHtml(region.top_craft_display)}`
                        : "No artisans yet"}
                </p>
            </button>
        `;
    }).join("");
}

// Click a card: zoom to that region on the map.
document.getElementById("regionStats")?.addEventListener("click", (event) => {
    const card = event.target.closest(".region-stat-card");
    if (!card) {
        return;
    }
    const layer = regionLayersById[card.dataset.regionId];
    if (!layer) {
        return;
    }
    document.getElementById("explore").scrollIntoView({ behavior: "smooth" });
    map.fitBounds(layer.getBounds(), { padding: [40, 40] });
    layer.openPopup(layer.getBounds().getCenter());
});

// Style of a region: shaded by the chosen number, or the normal style.
function regionStyleFor(regionId) {
    const field = shadeSelect?.value;
    const stats = regionStats[regionId];

    if (!field || !stats) {
        return REGION_STYLE;
    }

    const values = Object.values(regionStats).map((r) => r[field]);
    const max = Math.max(...values, 1);
    // 0 -> lightest colour, max -> darkest colour.
    const step = Math.min(
        SHADE_COLOURS.length - 1,
        Math.floor((stats[field] / max) * (SHADE_COLOURS.length - 1))
    );

    return {
        color: "#8a4526",
        weight: 2,
        opacity: 0.8,
        fillColor: SHADE_COLOURS[step],
        fillOpacity: 0.55,
    };
}

function applyRegionShading() {
    Object.entries(regionLayersById).forEach(([id, layer]) => {
        layer.setStyle(regionStyleFor(id));
    });

    // Small legend: lightest = 0, darkest = the highest value.
    const field = shadeSelect?.value;
    if (!shadeLegend) {
        return;
    }
    if (!field || Object.keys(regionStats).length === 0) {
        shadeLegend.hidden = true;
        return;
    }
    const max = Math.max(...Object.values(regionStats).map((r) => r[field]), 1);
    shadeLegend.innerHTML = `
        <span>0</span>
        ${SHADE_COLOURS.map((c) => `<i style="background: ${c}"></i>`).join("")}
        <span>${max}</span>
    `;
    shadeLegend.hidden = false;
}

shadeSelect?.addEventListener("change", () => {
    // Make sure the regions are visible when shading is chosen.
    if (shadeSelect.value && toggleRegions && !toggleRegions.checked) {
        toggleRegions.checked = true;
        map.addLayer(regionLayer);
    }
    applyRegionShading();
});
