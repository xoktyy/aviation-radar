
import os
import time
import requests

from flask import Flask, jsonify, send_from_directory, request

# Папка, в которой находится server.py
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(
    __name__,
    static_folder=BASE_DIR,
    static_url_path=""
)

SARATOV = {
    "lamin": 50.8,
    "lamax": 52.3,
    "lomin": 44.8,
    "lomax": 47.2
}

CENTER_LAT = 51.5405
CENTER_LON = 45.9901
RADIUS_NM = 100

CACHE_SECONDS = 60
cache = {}


def inside_area(lat, lon):
    return (
        lat is not None
        and lon is not None
        and SARATOV["lamin"] <= lat <= SARATOV["lamax"]
        and SARATOV["lomin"] <= lon <= SARATOV["lomax"]
    )


def get_opensky(world=False):
    url = "https://opensky-network.org/api/states/all"
    params = None if world else SARATOV

    response = requests.get(
        url,
        params=params,
        timeout=30
    )
    response.raise_for_status()

    result = {}

    for state in response.json().get("states") or []:
        lat = state[6]
        lon = state[5]

        if lat is None or lon is None:
            continue

        if not world and not inside_area(lat, lon):
            continue

        hex_id = state[0].lower()

        result[hex_id] = {
            "icao24": hex_id,
            "callsign": (state[1] or "").strip(),
            "country": state[2],
            "latitude": lat,
            "longitude": lon,
            "altitude": state[7],
            "velocity": state[9],
            "heading": state[10],
            "on_ground": state[8],
            "registration": None,
            "aircraft_type": None,
            "source": "OpenSky"
        }

    return result


def get_adsblol():
    url = (
        f"https://api.adsb.lol/v2/point/"
        f"{CENTER_LAT}/{CENTER_LON}/{RADIUS_NM}"
    )

    response = requests.get(url, timeout=20)
    response.raise_for_status()

    result = {}

    for plane in response.json().get("ac") or []:
        lat = plane.get("lat")
        lon = plane.get("lon")

        if not inside_area(lat, lon):
            continue

        hex_id = (plane.get("hex") or "").lower()

        if not hex_id:
            continue

        raw_altitude = plane.get("alt_baro")

        on_ground = (
            raw_altitude == "ground"
            or plane.get("alt_geom") == "ground"
        )

        altitude = None

        if isinstance(raw_altitude, (int, float)):
            altitude = raw_altitude * 0.3048
        elif not on_ground:
            geom = plane.get("alt_geom")

            if isinstance(geom, (int, float)):
                altitude = geom * 0.3048

        speed_knots = plane.get("gs")

        velocity = (
            speed_knots * 0.514444
            if isinstance(speed_knots, (int, float))
            else None
        )

        result[hex_id] = {
            "icao24": hex_id,
            "callsign": (plane.get("flight") or "").strip(),
            "country": None,
            "latitude": lat,
            "longitude": lon,
            "altitude": altitude,
            "velocity": velocity,
            "heading": plane.get("track"),
            "on_ground": on_ground,
            "registration": plane.get("r"),
            "aircraft_type": plane.get("t"),
            "source": "adsb.lol"
        }

    return result


def load_aircraft(mode):
    merged = {}
    source_status = {}

    world = mode == "world"

    # OpenSky
    try:
        opensky = get_opensky(world=world)
        merged.update(opensky)
        source_status["OpenSky"] = "ONLINE"

    except requests.RequestException as error:
        source_status["OpenSky"] = "ERROR"
        print("OpenSky error:", error)

    # adsb.lol
    if not world:
        try:
            adsblol = get_adsblol()

            for hex_id, plane in adsblol.items():
                if hex_id in merged:
                    merged[hex_id]["registration"] = plane["registration"]
                    merged[hex_id]["aircraft_type"] = plane["aircraft_type"]

                    if plane["callsign"]:
                        merged[hex_id]["callsign"] = plane["callsign"]

                    merged[hex_id]["on_ground"] = plane["on_ground"]
                    merged[hex_id]["source"] = "OpenSky + adsb.lol"

                else:
                    merged[hex_id] = plane

            source_status["adsb.lol"] = "ONLINE"

        except requests.RequestException as error:
            source_status["adsb.lol"] = "ERROR"
            print("adsb.lol error:", error)

    else:
        source_status["adsb.lol"] = "REGIONAL ONLY"

    aircraft = list(merged.values())

    return {
        "source": "OpenSky + adsb.lol" if not world else "OpenSky",
        "mode": mode,
        "area": "Worldwide" if world else "Saratov and surroundings",
        "count": len(aircraft),
        "updated": int(time.time()),
        "sources": source_status,
        "aircraft": aircraft
    }


# Главная страница
@app.route("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")


# API самолётов
@app.route("/api/aircraft")
def aircraft():
    mode = request.args.get("mode", "saratov").lower()

    if mode not in ("world", "saratov"):
        return jsonify({"error": "Unknown mode"}), 400

    now = time.monotonic()
    saved = cache.get(mode)

    if (
        saved is None
        or now - saved["time"] >= CACHE_SECONDS
    ):
        data = load_aircraft(mode)

        cache[mode] = {
            "time": now,
            "data": data
        }

    return jsonify(cache[mode]["data"])


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 8000)),
        debug=False
    )
