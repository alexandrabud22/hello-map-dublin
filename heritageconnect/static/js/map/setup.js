// HeritageConnect map page - setup.js
// Map setup: the Leaflet map, base maps, craft colours and pins,
// region styles and the map layers (clusters, regions, routes).
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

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
            L.popup(artisanPopupOptions())
                .setLatLng(marker.getLatLng())
                .setContent(artisanPopupElement(item.feature))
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

// Region polygons by id, so the analytics can colour them.
const regionLayersById = {};

// Regions are drawn in their own lower "pane", so routes and markers are
// always on top of them (even when the regions are shaded).
map.createPane("regionsPane");
map.getPane("regionsPane").style.zIndex = 350; // normal shapes are 400
