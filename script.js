
const radar = document.querySelector(".radar");

let aircraft = [];
let selectedAircraft = null;
let currentMode = "saratov";
let loading = false;

const SARATOV = {
    lat: 51.5405,
    lon: 45.9901,
    latRange: 1.5,
    lonRange: 2.4
};

// ================================
// CLOCK
// ================================

function updateClock() {
    document.getElementById("clock").textContent =
        new Date().toLocaleTimeString("ru-RU");
}

setInterval(updateClock, 1000);
updateClock();

// ================================
// MAP
// ================================

const map = L.map("map").setView(
    [SARATOV.lat, SARATOV.lon],
    9
);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 18
}).addTo(map);

map.attributionControl.setPrefix(false);

const aircraftLayer = L.layerGroup().addTo(map);
const airportLayer = L.layerGroup().addTo(map);

const airportIcon = L.divIcon({
    className: "",
    html: `
        <div class="airport-marker">
            <svg width="42" height="42" viewBox="0 0 42 42"
                 xmlns="http://www.w3.org/2000/svg">

                <rect x="1" y="1" width="40" height="40"
                      rx="9" fill="#14251f"
                      stroke="#42e8b4" stroke-width="1.5"/>

                <rect x="17" y="5" width="8" height="32"
                      rx="1" fill="#42e8b4"
                      transform="rotate(45 21 21)"/>

                <rect x="20" y="8" width="2" height="26"
                      fill="#14251f"
                      transform="rotate(45 21 21)"/>

                <path d="M9 29 L14 24 L18 28 L13 33 Z"
                      fill="#42e8b4"/>

                <path d="M24 14 L29 9 L33 13 L28 18 Z"
                      fill="#42e8b4"/>
            </svg>
        </div>
    `,
    iconSize: [42, 42],
    iconAnchor: [21, 21]
});

L.marker([51.7128, 46.1711], {
    icon: airportIcon
})
.addTo(airportLayer)
.bindPopup(`
    <b>АЭРОПОРТ ГАГАРИН</b><br>
    GSV / UWSG<br>
    Саратовская область
`);

// ================================
// MODE SWITCH
// ================================

const worldButton = document.getElementById("mode-world");
const saratovButton = document.getElementById("mode-saratov");

worldButton.addEventListener("click", () => {
    switchMode("world");
});

saratovButton.addEventListener("click", () => {
    switchMode("saratov");
});

async function switchMode(mode) {
    if (currentMode === mode && !loading) {
        return;
    }

    currentMode = mode;
    selectedAircraft = null;
    aircraft = [];

    worldButton.classList.toggle("active", mode === "world");
    saratovButton.classList.toggle("active", mode === "saratov");

    if (mode === "world") {
        map.setView([20, 0], 2);
        airportLayer.clearLayers();

        document.getElementById("map-subtitle").textContent =
            "WORLDWIDE AIRSPACE MAP";
    } else {
        map.setView([SARATOV.lat, SARATOV.lon], 9);
        airportLayer.addTo(map);

        document.getElementById("map-subtitle").textContent =
            "SARATOV AIRSPACE MAP";
    }

    map.invalidateSize();

    clearAircraftInfo();
    renderContacts();
    renderRadar();
    renderMap();

    await loadAircraft();
}

// ================================
// COORDINATES TO RADAR
// ================================

function coordinatesToRadar(lat, lon) {
    return {
        x: 50 + ((lon - SARATOV.lon) / SARATOV.lonRange) * 100,
        y: 50 - ((lat - SARATOV.lat) / SARATOV.latRange) * 100
    };
}

// ================================
// LOAD AIRCRAFT
// ================================

async function loadAircraft() {
    if (loading) return;

    loading = true;

    const requestedMode = currentMode;

    try {
        const response = await fetch(
            `/api/aircraft?mode=${requestedMode}`
        );

        if (!response.ok) {
            throw new Error("Server error: " + response.status);
        }

        const data = await response.json();

        // Не применяем старый ответ после переключения режима
        if (requestedMode !== currentMode) return;

        aircraft = data.aircraft || [];

        renderRadar();
        renderContacts();
        renderMap();

        document.getElementById("contact-count").textContent =
            `${aircraft.length} CONTACTS`;

        document.querySelector(".live-label").textContent =
            "● LIVE";

        if (selectedAircraft) {
            const updated = aircraft.find(
                plane => plane.icao24 === selectedAircraft
            );

            if (updated) {
                selectAircraft(updated.icao24);
            } else {
                selectedAircraft = null;
                clearAircraftInfo();
            }
        }

        if (!selectedAircraft && aircraft.length > 0) {
            selectAircraft(aircraft[0].icao24);
        }

        console.log(
            `RADAR ${requestedMode.toUpperCase()}:`,
            aircraft.length
        );

    } catch (error) {
        console.error("RADAR ERROR:", error);

        if (requestedMode === currentMode) {
            document.querySelector(".live-label").textContent =
                "● CONNECTION ERROR";
        }

    } finally {
        loading = false;
    }
}

// ================================
// RADAR TARGETS
// ================================

function renderRadar() {
    radar.querySelectorAll(".target").forEach(
        target => target.remove()
    );

    // Круговой радар работает только для Саратова
    if (currentMode !== "saratov") {
        return;
    }

    aircraft.forEach(plane => {
        if (plane.latitude == null || plane.longitude == null) {
            return;
        }

        const position = coordinatesToRadar(
            plane.latitude,
            plane.longitude
        );

        if (
            position.x < 0 || position.x > 100 ||
            position.y < 0 || position.y > 100
        ) {
            return;
        }

        const target = document.createElement("div");

        target.className = "target";
        target.dataset.id = plane.icao24;

        target.style.left = position.x + "%";
        target.style.top = position.y + "%";

        if (plane.icao24 === selectedAircraft) {
            target.classList.add("selected");
        }

        target.addEventListener("click", () => {
            selectAircraft(plane.icao24);
        });

        radar.appendChild(target);
    });
}

// ================================
// CONTACTS TABLE
// ================================

function renderContacts() {
    const table = document.getElementById("contacts-body");

    table.innerHTML = "";

    aircraft.forEach((plane, index) => {
        const row = document.createElement("div");

        row.className = "table-row contact-row";
        row.dataset.id = plane.icao24;

        const speed = plane.velocity == null
            ? "—"
            : Math.round(plane.velocity * 3.6) + " KM/H";

        const altitude = plane.altitude == null
            ? "—"
            : Math.round(plane.altitude) + " M";

        row.innerHTML = `
            <span>${String(index + 1).padStart(3, "0")}</span>
            <span>${escapeHTML(plane.aircraft_type || "UNKNOWN")}</span>
            <span>${escapeHTML(plane.callsign || "UNKNOWN")}</span>
            <span>${speed}</span>
            <span>${altitude}</span>
            <span class="tracked">TRACKED</span>
        `;

        row.addEventListener("click", () => {
            selectAircraft(plane.icao24);
        });

        table.appendChild(row);
    });
}

// ================================
// HTML SECURITY
// ================================

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// ================================
// SELECT AIRCRAFT
// ================================

function selectAircraft(id) {
    const plane = aircraft.find(
        item => item.icao24 === id
    );

    if (!plane) return;

    selectedAircraft = id;

    document.getElementById("aircraft-name").textContent =
        plane.callsign || plane.icao24.toUpperCase();

    document.querySelector(".aircraft-type").textContent =
        plane.aircraft_type || "UNKNOWN AIRCRAFT";

    document.getElementById("speed").innerHTML =
        plane.velocity == null
            ? "—"
            : `${Math.round(plane.velocity * 3.6)} <small>KM/H</small>`;

    document.getElementById("altitude").innerHTML =
        plane.altitude == null
            ? "—"
            : `${Math.round(plane.altitude)} <small>M</small>`;

    document.getElementById("heading").textContent =
        plane.heading == null
            ? "—"
            : `${Math.round(plane.heading)}°`;

    document.getElementById("callsign").textContent =
        plane.callsign || "UNKNOWN";

    document.querySelectorAll(".contact-row").forEach(row => {
        row.classList.toggle(
            "active",
            row.dataset.id === id
        );
    });

    document.querySelectorAll(".target").forEach(target => {
        target.classList.toggle(
            "selected",
            target.dataset.id === id
        );
    });
}

// ================================
// CLEAR AIRCRAFT INFO
// ================================

function clearAircraftInfo() {
    document.getElementById("aircraft-name").textContent =
        "NO CONTACT";

    document.querySelector(".aircraft-type").textContent =
        "AWAITING SIGNAL";

    document.getElementById("speed").innerHTML = "—";
    document.getElementById("altitude").innerHTML = "—";
    document.getElementById("heading").textContent = "—";
    document.getElementById("callsign").textContent = "—";
}

// ================================
// MAP AIRCRAFT
// ================================

function renderMap() {
    aircraftLayer.clearLayers();

    // Для мировой карты используем лёгкие точки,
    // чтобы большое количество бортов не тормозило браузер.
    const isWorld = currentMode === "world";

    const planesToRender = isWorld
        ? aircraft.slice(0, 5000)
        : aircraft;

    planesToRender.forEach(plane => {
        if (
            plane.latitude == null ||
            plane.longitude == null
        ) return;

        if (isWorld) {
            const marker = L.circleMarker(
                [plane.latitude, plane.longitude],
                {
                    radius: 3,
                    color: "#42e8b4",
                    fillColor: "#42e8b4",
                    fillOpacity: 0.85,
                    weight: 1
                }
            );

            marker.addTo(aircraftLayer);
            bindAircraftPopup(marker, plane);

            marker.on("click", () => {
                selectAircraft(plane.icao24);
            });

        } else {
            const heading = plane.heading ?? 0;

            const planeIcon = L.divIcon({
                className: "",
                html: `
                    <div class="aircraft-marker"
                         style="transform: rotate(${heading}deg)">
                        ▲
                    </div>
                `,
                iconSize: [28, 28],
                iconAnchor: [14, 14]
            });

            const marker = L.marker(
                [plane.latitude, plane.longitude],
                { icon: planeIcon }
            );

            marker.addTo(aircraftLayer);
            bindAircraftPopup(marker, plane);

            marker.on("click", () => {
                selectAircraft(plane.icao24);
            });
        }
    });
}

// ================================
// AIRCRAFT POPUP
// ================================

function bindAircraftPopup(marker, plane) {
    marker.bindPopup(`
        <b>${escapeHTML(plane.callsign || plane.icao24)}</b><br>
        Высота: ${
            plane.altitude == null
                ? "—"
                : Math.round(plane.altitude) + " м"
        }<br>
        Скорость: ${
            plane.velocity == null
                ? "—"
                : Math.round(plane.velocity * 3.6) + " км/ч"
        }<br>
        Курс: ${
            plane.heading == null
                ? "—"
                : Math.round(plane.heading) + "°"
        }
    `);
}

// ================================
// START
// ================================

loadAircraft();

setInterval(() => {
    loadAircraft();
}, 15000);

console.log("RADAR LIVE SYSTEM INITIALIZED");
