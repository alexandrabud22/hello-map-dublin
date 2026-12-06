// App settings in one place (Lab 11 pattern).

// In the browser preview (http://localhost:8002) Nginx forwards /api/ to the
// local Django app, so the API is on the same origin. Inside the Android app
// there is no proxy, so it calls the live Azure server directly (HTTPS).
const IS_PREVIEW = window.location.port === "8002";

const CONFIG = {
    API_BASE_URL: IS_PREVIEW
        ? ""
        : "https://heritageconnect-ab.swedencentral.cloudapp.azure.com",

    ENDPOINTS: {
        ARTISANS: "/api/v1/artisans/?page_size=500",
        REGIONS: "/api/v1/regions/?page_size=500",
        ROUTES: "/api/v1/routes/?page_size=500",
        NEARBY: "/api/v1/artisans/nearby/",
        NEAREST: "/api/v1/artisans/nearest/",
        CREATE_ARTISAN: "/api/v1/artisans/",
        LOGIN: "/api/v1/auth/token/",
        LOGOUT: "/api/v1/auth/logout/",
        ME: "/api/v1/auth/me/",
        // OpenStreetMap heritage places, saved in PostGIS by Django.
        HERITAGE_NEARBY: "/api/v1/heritage-sites/nearby/",
    },

    MAP: {
        DEFAULT_CENTER: [53.3498, -6.2603], // Dublin
        DEFAULT_ZOOM: 13,
        MAX_ZOOM: 19,
        TILE_URL: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        ATTRIBUTION:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },

    // Keys for the data saved on the phone (localStorage).
    CACHE: {
        ARTISANS_KEY: "hc_artisans",
        REGIONS_KEY: "hc_regions",
        ROUTES_KEY: "hc_routes",
        TOKEN_KEY: "hc_token",
        USERNAME_KEY: "hc_username",
        // One saved answer per place and radius, e.g. hc_heritage_53.3450_-6.2650_500
        HERITAGE_PREFIX: "hc_heritage_",
    },

    // Dark ink, the same as the website's heritage sites.
    HERITAGE_COLOR: "#3d3631",
    HERITAGE_LANDMARKS: ["MUSEUM", "GALLERY", "CASTLE", "CHURCH", "ARCHAEOLOGY"],

    // Same colours and icons as the website.
    CRAFTS: {
        POTTERY: { label: "Pottery", color: "#a2512e", icon: "🏺" },
        WEAVING: { label: "Weaving", color: "#6b7f3a", icon: "🧶" },
        WOODCARVING: { label: "Woodcarving", color: "#7a5230", icon: "🪵" },
        TEXTILES: { label: "Textiles", color: "#8c3f6b", icon: "🧵" },
        JEWELLERY: { label: "Jewellery", color: "#b08a1f", icon: "💍" },
        LEATHER: { label: "Leatherwork", color: "#5a4a3f", icon: "👞" },
        PAINTING: { label: "Painting", color: "#2f6f8f", icon: "🎨" },
        OTHER: { label: "Other", color: "#6b6259", icon: "✦" },
    },
};
