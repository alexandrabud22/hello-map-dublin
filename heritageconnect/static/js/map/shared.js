// HeritageConnect map page - shared.js
// Shared state and helpers used by the other files: page elements,
// the status line, API helpers (fetch, CSRF, errors) and the artisan popup.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

const resultsSubtitle =
    document.getElementById("resultsSubtitle");

const DEFAULT_RESULTS_SUBTITLE =
    "Discover makers from your selected area.";

let artisanData = [];
let artisanMarkers = [];

// The maker selected on the map or in the list (card + marker highlighted).
let activeArtisanId = null;

// Makers chosen for the craft trail (artisan ids, in the order picked).
// Saved in localStorage so they survive a refresh, and shared with the
// Craft Trail page (static/js/craft_trail.js uses the same key).
const TRAIL_STORAGE_KEY = "heritage-trail";

function loadSavedTrail() {
    try {
        const ids = JSON.parse(localStorage.getItem(TRAIL_STORAGE_KEY) || "[]");
        return Array.isArray(ids) ? ids.map(Number).filter(Number.isInteger) : [];
    } catch (error) {
        return []; // private mode or broken value: start empty
    }
}

function saveTrail() {
    try {
        localStorage.setItem(TRAIL_STORAGE_KEY, JSON.stringify(trailIds));
    } catch (error) {
        // Not important: the trail just will not survive a refresh.
    }
}

let trailIds = loadSavedTrail();

let selectedLocation = null;
let selectedLocationMarker = null;
let searchRadiusCircle = null;

let artisanLocationMap = null;
let artisanLocationMarker = null;
let newArtisanLocation = null;

let editingArtisanId = null;

let addressSearchTimer = null;

// Time of the last click on the small form map. An address search that
// finishes after this click must not move the pin the user placed.
let lastManualPinTime = 0;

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

let statusTimer = null;

function setStatus(message) {
    clearTimeout(statusTimer);
    mapStatus.textContent = message;

    // A long message is cut with "..." on the map; hovering shows all of it.
    mapStatus.title = message;
}

// A short notice that goes away by itself after a few seconds, then the
// status shows `afterwards` (e.g. "13 artisans loaded").
function showTemporaryStatus(message, afterwards, milliseconds = 5000) {
    setStatus(message);

    statusTimer = setTimeout(() => {
        if (mapStatus.textContent === message) {
            mapStatus.textContent = afterwards;
        }
    }, milliseconds);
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

// Popup size and position for artisan popups. On a phone-sized map the
// popup is narrower, and the map pans so it opens below the map buttons
// (top) and to the right of the left-hand buttons. Desktop is unchanged.
function artisanPopupOptions() {
    if (window.matchMedia("(max-width: 820px)").matches) {
        return {
            // At most 240px, and narrower on very small phones so it still
            // fits beside the buttons on the left.
            maxWidth: Math.min(240, map.getSize().x - 100),
            autoPanPaddingTopLeft: [60, 70],
            autoPanPaddingBottomRight: [12, 30],
        };
    }
    return {};
}

// The artisan popup as a real HTML element (not a string). Leaflet keeps
// an element when popup.update() resizes the popup; with a string it
// re-builds the popup from scratch, which wiped the Heritage nearby list
// and the directions result.
function artisanPopupElement(feature) {
    const box = document.createElement("div");
    box.className = "artisan-popup"; // used to centre artisan popups
    box.innerHTML = createArtisanPopup(feature);
    return box;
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

        <div class="popup-links">
            <button type="button" class="popup-card-link"
                    data-artisan-id="${escapeHtml(feature.id)}">
                Show in list ↓
            </button>
            <button type="button" class="popup-trail-btn"
                    data-artisan-id="${escapeHtml(feature.id)}">
                + Add to trail
            </button>
        </div>

        ${heritagePopupSection(feature)}
    `;
}
