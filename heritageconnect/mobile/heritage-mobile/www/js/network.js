// Network Manager (based on Lab 11).
// Knows if the phone is online and sends all requests to the API.
class NetworkManager {
    constructor() {
        this.online = navigator.onLine;
        this.setupListeners();
    }

    setupListeners() {
        // The network-information plugin fires these events on "document",
        // normal browsers fire them on "window", so listen to both.
        for (const name of ["online", "offline"]) {
            const handler = () => {
                this.online = name === "online";
                this.updateStatus();
            };
            document.addEventListener(name, handler);
            window.addEventListener(name, handler);
        }
    }

    isOnline() {
        // With the plugin we can ask the phone directly.
        if (navigator.connection && window.Connection) {
            return navigator.connection.type !== window.Connection.NONE;
        }
        return this.online;
    }

    updateStatus() {
        const online = this.isOnline();
        const dot = document.getElementById("connectionDot");

        dot.className = online ? "dot online" : "dot offline";
        document.getElementById("connectionText").textContent =
            online ? "Online" : "Offline";
        document.body.classList.toggle("is-offline", !online);
    }

    // Send a request to the HeritageConnect API.
    // Adds the login token when there is one and turns API errors
    // ({"error": {...}}) into a normal JavaScript Error with a message.
    async request(path, options = {}) {
        const headers = { Accept: "application/json" };

        if (auth.token) {
            headers.Authorization = `Token ${auth.token}`;
        }
        if (options.body) {
            headers["Content-Type"] = "application/json";
        }

        const response = await fetch(CONFIG.API_BASE_URL + path, {
            method: options.method || "GET",
            headers: headers,
            body: options.body ? JSON.stringify(options.body) : undefined,
        });

        let data = null;
        if (response.status !== 204) {
            try {
                data = await response.json();
            } catch (e) {
                data = null;
            }
        }

        if (!response.ok) {
            const error = new Error(apiErrorMessage(data, response.status));
            error.status = response.status;
            throw error;
        }

        return data;
    }

    // Try the server first and save a copy. If that fails (offline),
    // use the copy saved on the phone.
    async fetchWithCache(path, cacheKey) {
        if (this.isOnline()) {
            try {
                const data = await this.request(path);
                storage.set(cacheKey, data);
                return { data: data, fromCache: false };
            } catch (e) {
                console.error("Fetch error:", e);
            }
        }

        return { data: storage.get(cacheKey), fromCache: true };
    }
}

// The API always answers errors as {"error": {"message", "details"}}.
function apiErrorMessage(data, status) {
    const error = data && data.error;
    if (!error) {
        return `Request failed (${status}).`;
    }

    // Field errors, e.g. {"name": ["This field is required."]}
    if (error.details && typeof error.details === "object") {
        const parts = Object.values(error.details).flat().map(String);
        if (parts.length) {
            return parts.join(" ");
        }
    }
    return error.message || `Request failed (${status}).`;
}

const network = new NetworkManager();
