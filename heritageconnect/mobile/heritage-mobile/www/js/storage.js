// Local Storage Manager (from Lab 11).
// Saves data on the phone with the time it was saved, so the app can
// still show artisans, regions and routes when there is no internet.
class StorageManager {
    constructor() {
        this.storage = window.localStorage;
    }

    set(key, value) {
        try {
            const data = { value: value, timestamp: Date.now() };
            this.storage.setItem(key, JSON.stringify(data));
        } catch (e) {
            console.error("Storage error:", e);
        }
    }

    get(key) {
        const item = this.read(key);
        return item ? item.value : null;
    }

    // When the value was saved (used for "saved at 14:05").
    savedAt(key) {
        const item = this.read(key);
        return item ? new Date(item.timestamp) : null;
    }

    read(key) {
        try {
            const item = this.storage.getItem(key);
            return item ? JSON.parse(item) : null;
        } catch (e) {
            console.error("Storage retrieval error:", e);
            return null;
        }
    }

    remove(key) {
        this.storage.removeItem(key);
    }
}

const storage = new StorageManager();
