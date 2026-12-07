// HeritageConnect map page - pwa.js
// PWA: install button, online/offline notice, and starting the app.
// This file is loaded last, so every other file is ready when
// initialiseMap() runs at the bottom.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// ---------- PWA (installable app + offline use) ----------

// Register the service worker (templates/pwa/sw.js, served at /sw.js).
// Browsers only allow this on HTTPS or on localhost.
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch((error) => {
            console.warn("Service worker could not be registered:", error);
        });
    });
}

// Show the offline banner while there is no connection.
const offlineBanner = document.getElementById("offlineBanner");

// What the status said before going offline, to show again afterwards.
let statusBeforeOffline = null;

function updateOnlineStatus() {
    offlineBanner.hidden = navigator.onLine;

    if (!navigator.onLine) {
        statusBeforeOffline = statusBeforeOffline || mapStatus.textContent;
        setStatus("Offline: showing the last saved data.");
    }
}

window.addEventListener("offline", updateOnlineStatus);
window.addEventListener("online", () => {
    updateOnlineStatus();

    // The notice disappears after 5 seconds instead of staying on the map.
    showTemporaryStatus(
        "Back online. Reload the page to get the latest data.",
        statusBeforeOffline || `${artisanData.length} artisans loaded`
    );
    statusBeforeOffline = null;
});
updateOnlineStatus();

// "Install app" button. Chrome fires beforeinstallprompt when the app
// can be installed; we keep the event and show our own button instead.
const installAppBtn = document.getElementById("installAppBtn");
let installPrompt = null;

window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    installAppBtn.hidden = false;
});

installAppBtn.addEventListener("click", async () => {
    if (!installPrompt) {
        return;
    }

    installPrompt.prompt();
    await installPrompt.userChoice;

    // The saved prompt can only be used once.
    installPrompt = null;
    installAppBtn.hidden = true;
});

window.addEventListener("appinstalled", () => {
    installAppBtn.hidden = true;
});

initialiseMap();
