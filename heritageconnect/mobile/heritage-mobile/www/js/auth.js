// Login with a token (Lab 10: tokens are useful for mobile clients).
// The app logs in once, keeps the token on the phone and sends it with
// every request. Logging out deletes the token on the server too.
class AuthManager {
    constructor() {
        this.token = storage.get(CONFIG.CACHE.TOKEN_KEY);
        this.username = storage.get(CONFIG.CACHE.USERNAME_KEY);
    }

    isLoggedIn() {
        return Boolean(this.token);
    }

    async login(username, password) {
        const data = await network.request(CONFIG.ENDPOINTS.LOGIN, {
            method: "POST",
            body: { username: username, password: password },
        });

        this.save(data.token, data.username);
    }

    async logout() {
        try {
            if (network.isOnline()) {
                await network.request(CONFIG.ENDPOINTS.LOGOUT, { method: "POST" });
            }
        } catch (e) {
            console.warn("Logout request failed:", e);
        } finally {
            // Forget the token on the phone in any case.
            this.save(null, null);
        }
    }

    // On start, check the saved token still works (it may have been
    // deleted on the server). A 401 answer means: log in again.
    async checkSavedToken() {
        if (!this.token || !network.isOnline()) {
            return;
        }
        try {
            const me = await network.request(CONFIG.ENDPOINTS.ME);
            this.save(this.token, me.username);
        } catch (e) {
            if (e.status === 401) {
                this.save(null, null);
            }
        }
    }

    save(token, username) {
        this.token = token;
        this.username = username;

        if (token) {
            storage.set(CONFIG.CACHE.TOKEN_KEY, token);
            storage.set(CONFIG.CACHE.USERNAME_KEY, username);
        } else {
            storage.remove(CONFIG.CACHE.TOKEN_KEY);
            storage.remove(CONFIG.CACHE.USERNAME_KEY);
        }
    }
}

const auth = new AuthManager();
