// HeritageConnect map page - controls.js
// Reset button, filter and layer controls, and keyboard support for
// the Add/Edit window.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// Clear the searches and restore the full workshop list.
function resetMap() {
    bufferLayer.clearLayers();
    clearHeritageSites();
    setActiveArtisan(null);

    // Remove the "my location" accuracy circle too.
    if (accuracyCircle) {
        map.removeLayer(accuracyCircle);
        accuracyCircle = null;
    }

    if (resultsSubtitle) {
        resultsSubtitle.textContent = DEFAULT_RESULTS_SUBTITLE;
    }

    searchInput.value =
        "";

    craftFilter.value =
        "";

    regionFilter.value =
        "";

    selectedLocation =
        null;

    if (
        selectedLocationMarker
    ) {
        map.removeLayer(
            selectedLocationMarker
        );

        selectedLocationMarker =
            null;
    }

    if (
        searchRadiusCircle
    ) {
        map.removeLayer(
            searchRadiusCircle
        );

        searchRadiusCircle =
            null;
    }

    if (
        selectedLocationInfo
    ) {
        selectedLocationInfo
            .classList
            .remove("active");

        selectedLocationInfo
            .textContent =
            "Click anywhere on the map to choose a search location.";
    }

    if (
        toggleArtisans
    ) {
        toggleArtisans.checked =
            true;

        if (
            !map.hasLayer(
                artisanLayer
            )
        ) {
            map.addLayer(
                artisanLayer
            );
        }
    }

    if (
        toggleRegions
    ) {
        toggleRegions.checked =
            true;

        if (
            !map.hasLayer(
                regionLayer
            )
        ) {
            map.addLayer(
                regionLayer
            );
        }
    }

    if (
        toggleRoutes
    ) {
        toggleRoutes.checked =
            true;

        if (
            !map.hasLayer(
                routeLayer
            )
        ) {
            map.addLayer(
                routeLayer
            );
        }
    }

    showResults(
        artisanData
    );

    map.setView(
        [53.3498, -6.2603],
        13
    );

    setStatus(
        `${artisanData.length} artisans loaded`
    );
}

searchInput.addEventListener(
    "input",
    applyFilters
);

craftFilter.addEventListener(
    "change",
    applyFilters
);

regionFilter.addEventListener(
    "change",
    filterByRegion
);

document
    .getElementById(
        "findNearbyBtn"
    )
    .addEventListener(
        "click",
        findNearbyArtisans
    );

document
    .getElementById(
        "findNearestBtn"
    )
    .addEventListener(
        "click",
        findNearestArtisan
    );

document
    .getElementById(
        "resetBtn"
    )
    .addEventListener(
        "click",
        resetMap
    );

toggleArtisans.addEventListener(
    "change",
    function () {
        if (this.checked) {
            map.addLayer(
                artisanLayer
            );
        } else {
            map.removeLayer(
                artisanLayer
            );
        }
    }
);

toggleRegions.addEventListener(
    "change",
    function () {
        if (this.checked) {
            map.addLayer(
                regionLayer
            );
        } else {
            map.removeLayer(
                regionLayer
            );
        }
    }
);

toggleRoutes.addEventListener(
    "change",
    function () {
        if (this.checked) {
            map.addLayer(
                routeLayer
            );
        } else {
            map.removeLayer(
                routeLayer
            );
        }
    }
);

openAddArtisanBtn.addEventListener(
    "click",
    openArtisanModal
);

closeArtisanModalBtn.addEventListener(
    "click",
    closeArtisanModal
);

cancelArtisanBtn.addEventListener(
    "click",
    closeArtisanModal
);

artisanForm.addEventListener(
    "submit",
    saveArtisan
);

artisanForm.addEventListener(
    "keydown",
    function (event) {
        if (
            event.key === "Enter" &&
            event.target.tagName === "INPUT"
        ) {
            event.preventDefault();
        }
    }
);

artisanAddressInput.addEventListener(
    "input",
    function () {
        clearTimeout(
            addressSearchTimer
        );

        const address =
            artisanAddressInput
                .value
                .trim();

        if (
            address.length < 3
        ) {
            return;
        }

        addressSearchTimer =
            setTimeout(
                geocodeArtisanAddress,
                700
            );
    }
);

artisanAddressInput.addEventListener(
    "blur",
    function () {
        clearTimeout(
            addressSearchTimer
        );

        const address =
            artisanAddressInput
                .value
                .trim();

        if (
            address.length >= 3
        ) {
            geocodeArtisanAddress();
        }
    }
);

let focusBeforeModal = null;

const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(",");

function getModalFocusableElements() {
    return [...artisanModal.querySelectorAll(FOCUSABLE_SELECTOR)]
        .filter((element) => element.offsetParent !== null);
}

// Move keyboard focus into the dialog and return it when closed.
function activateModalFocus() {

    focusBeforeModal = document.activeElement;

    artisanModal.setAttribute("aria-hidden", "false");

    setTimeout(() => {
        document.getElementById("artisanBusinessName")?.focus();
    }, 50);
}

function deactivateModalFocus() {
    artisanModal.setAttribute("aria-hidden", "true");

    if (focusBeforeModal && typeof focusBeforeModal.focus === "function") {
        focusBeforeModal.focus();
    }

    focusBeforeModal = null;
}

// Keep Tab navigation inside the open dialog.
artisanModal.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !artisanModal.classList.contains("open")) {
        return;
    }

    const focusable = getModalFocusableElements();

    if (focusable.length === 0) {
        return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});

const modalBackdrop =
    artisanModal.querySelector(
        ".artisan-modal-backdrop"
    );

modalBackdrop.addEventListener(
    "click",
    closeArtisanModal
);

document.addEventListener(
    "keydown",
    function (event) {
        if (
            event.key ===
                "Escape" &&
            artisanModal
                .classList
                .contains("open")
        ) {
            closeArtisanModal();
        }
    }
);
