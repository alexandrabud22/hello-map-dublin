// HeritageConnect map page - list-link.js
// Linking the maker list and the map: selected card and highlighted
// marker, and centring the popup.
// The files in static/js/map/ share one global scope and are loaded in
// order by templates/heritage_map.html.

// ---------- Maker list <-> map ----------

function markerForArtisan(id) {
    return artisanMarkers.find((item) => item.feature.id === id)?.marker;
}

function cardForArtisan(id) {
    return resultsContainer.querySelector(
        `.result-item[data-artisan-id="${CSS.escape(String(id))}"]`
    );
}

// Highlight one maker: its card in the list and its marker on the map.
// null clears the highlight.
function setActiveArtisan(id) {
    resultsContainer
        .querySelectorAll(".result-item.selected")
        .forEach((card) => {
            card.classList.remove("selected");
            card.removeAttribute("aria-current");
        });

    artisanMarkers.forEach(({ marker }) => {
        marker.getElement()?.classList.remove("is-active");
        marker.setZIndexOffset(0);
    });

    activeArtisanId = id;

    if (id === null || id === undefined) {
        return;
    }

    const card = cardForArtisan(id);
    if (card) {
        card.classList.add("selected");
        card.setAttribute("aria-current", "true");
    }

    const marker = markerForArtisan(id);
    if (marker) {
        // Drawn on top of nearby markers.
        marker.setZIndexOffset(1000);
        marker.getElement()?.classList.add("is-active");
    }
}

// "Show in list" button in the artisan popup: scroll to the card and
// put the keyboard focus on it.
function showCardInList(id) {
    const card = cardForArtisan(id);
    if (!card) {
        return;
    }
    setActiveArtisan(id);
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.focus({ preventScroll: true });
}

// Moves the map so the artisan popup and its pin sit in the middle of the
// map. Leaflet's own autoPan only moves the map until the popup fits.
function centrePopup(popup) {
    const element = popup.getElement();
    if (!element) {
        return;
    }
    const mapBox = map.getContainer().getBoundingClientRect();
    const popupTop = element.getBoundingClientRect().top - mapBox.top;
    const pinY = map.latLngToContainerPoint(popup.getLatLng()).y;

    // Height of "popup + pin" together, from the popup top to the pin tip.
    const total = pinY - popupTop;
    const half = map.getSize().y / 2;

    // Normally the pin tip goes half of that below the centre. If the
    // popup is very tall, keep its top 10px inside the map and the pin
    // at least 30px above the bottom.
    let shift = total / 2;
    shift = Math.max(shift, total - half + 10);
    shift = Math.min(shift, half - 30);

    const pinPoint = map.project(popup.getLatLng());
    map.panTo(map.unproject(pinPoint.subtract([0, shift])), { animate: true });
}

map.on("popupopen", (event) => {
    // Clicks on buttons inside a popup must not also count as a click on
    // the map (that chose a new search point and closed the popup).
    L.DomEvent.disableClickPropagation(event.popup.getElement());

    if (event.popup.getElement()?.querySelector(".artisan-popup")) {
        // Wait one frame so the popup has its final size.
        requestAnimationFrame(() => centrePopup(event.popup));
    }

    const button =
        event.popup.getElement()?.querySelector(".popup-card-link");

    if (button && !button.dataset.connected) {
        button.dataset.connected = "true";
        button.addEventListener("click", () =>
            showCardInList(Number(button.dataset.artisanId))
        );
    }

    const trailButton =
        event.popup.getElement()?.querySelector(".popup-trail-btn");

    if (trailButton) {
        updateTrailButton(trailButton);
        if (!trailButton.dataset.connected) {
            trailButton.dataset.connected = "true";
            trailButton.addEventListener("click", () =>
                toggleTrailStop(Number(trailButton.dataset.artisanId))
            );
        }
    }
});
