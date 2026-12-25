#!/usr/bin/env python3
"""Builds the Orrery sample repository.

SAMPLE DATA: the project, its people and its history are invented for trying out GitTimeMachine.
The Git objects are real: this script runs ordinary git commands with fixed dates, so the
result is the same every time.

Usage: python3 make_sample.py <new-folder> [--bundle file]
"""
import os, struct, subprocess, sys, zlib
from datetime import datetime, timedelta, timezone

root = os.path.abspath(sys.argv[1])
os.makedirs(root)
PEOPLE = {"ines": "Ines Okafor", "tomas": "Tomas Lindqvist", "mei": "Mei Tanaka", "ravi": "Ravi Menon"}
clock = datetime(2024, 2, 5, 9, 12, tzinfo=timezone(timedelta(hours=1)))


def git(*a, **env):
    e = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_SYSTEM": "/dev/null", **env}
    return subprocess.run(["git", "-C", root, *a], check=True, env=e, capture_output=True, text=True).stdout.strip()


def who(p):
    d = clock.isoformat()
    n, m = PEOPLE[p], f"{p}@orrery.example"
    return dict(GIT_AUTHOR_NAME=n, GIT_AUTHOR_EMAIL=m, GIT_COMMITTER_NAME=n, GIT_COMMITTER_EMAIL=m, GIT_AUTHOR_DATE=d, GIT_COMMITTER_DATE=d)


def put(path, text):
    p = os.path.join(root, path)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f:
        f.write(text if isinstance(text, bytes) else text.encode())


def add(path, text):
    with open(os.path.join(root, path), "ab") as f:
        f.write(text.encode())


def swap(path, a, b):
    p = os.path.join(root, path)
    s = open(p, encoding="utf8").read()
    assert a in s, (path, a)
    put(path, s.replace(a, b))


def step(hours):
    """Moves the clock on. Larger gaps skip days, and work happens between nine and seven."""
    global clock
    later = clock + timedelta(hours=1, minutes=hours * 7 % 53)
    if hours >= 12 or later.hour >= 19:
        later = (clock + timedelta(days=max(1, hours // 6))).replace(hour=9 + hours * 5 % 9, minute=hours * 7 % 60)
    clock = later


def commit(p, msg, hours=30):
    step(hours)
    git("add", "-A")
    git("commit", "-q", "-m", msg, **who(p))


def merge(p, branch, msg, hours=20):
    step(hours)
    git("merge", "-q", "--no-ff", branch, "-m", msg, **who(p))


def tag(name, p, msg):
    git("tag", "-a", name, "-m", msg, **who(p))


def png(w, h, f):
    raw = b"".join(b"\0" + b"".join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + c(b"IDAT", zlib.compress(raw, 9)) + c(b"IEND", b"")


def ring(x, y):
    d = ((x - 48) ** 2 + (y - 48) ** 2) ** 0.5
    return (240, 190, 90) if d < 9 else (90, 200, 220) if abs(d - 24) < 1.2 or abs(d - 38) < 1.2 else (24, 28, 33)


git("init", "-q", "-b", "main")
put("README.md", "# Orrery\n\nA small library that works out where the planets are.\n\nSAMPLE DATA: this project is invented for trying out GitTimeMachine.\n")
put("LICENSE", "MIT License\n\nCopyright (c) 2024 The Orrery authors (sample data)\n")
commit("ines", "Start the project")
put("orrery/__init__.py", '"""Planet positions without a telescope."""\n\n__version__ = "0.1.0"\n')
put("orrery/kepler.py", '''"""Solving Kepler's equation."""
import math


def eccentric_anomaly(mean, ecc):
    """Newton's method. Both angles are in radians."""
    e = mean
    for _ in range(10):
        e = e - (e - ecc * math.sin(e) - mean) / (1 - ecc * math.cos(e))
    return e
''')
commit("ines", "feat: solve Kepler's equation")
put("tests/test_kepler.py", '''from orrery.kepler import eccentric_anomaly


def test_circle():
    assert eccentric_anomaly(1.0, 0.0) == 1.0


def test_known_value():
    assert abs(eccentric_anomaly(0.5, 0.2) - 0.6154) < 1e-3
''')
commit("ines", "test: cover circular and known orbits")
rows = [("mercury", .387, .2056, 87.97), ("venus", .723, .0068, 224.7), ("earth", 1.0, .0167, 365.26), ("mars", 1.524, .0934, 686.98)]
put("data/planets.csv", "name,semi_major_au,eccentricity,period_days\n" + "".join(",".join(map(str, r)) + "\n" for r in rows))
commit("tomas", "Add elements for the inner planets")
put("orrery/tables.py", '''"""Reading planet tables."""
import csv


def load(path):
    with open(path) as f:
        return {r["name"]: r for r in csv.DictReader(f)}
''')
put("scripts/plot_orbit.py", '''"""Draws one orbit as text. Handy before we had the viewer."""
import sys

from orrery.kepler import eccentric_anomaly
from orrery.tables import load


def main(name):
    planet = load("data/planets.csv")[name]
    ecc = float(planet["eccentricity"])
    for step in range(24):
        e = eccentric_anomaly(step * 0.2618, ecc)
        print(f"{step:2d} " + " " * int(e * 8) + "*")


if __name__ == "__main__":
    main(sys.argv[1])
''')
commit("tomas", "Load planet tables and print a rough orbit", 26)
add("data/planets.csv", "jupiter,5.203,0.0484,4332.59\nsaturn,9.537,0.0542,10759.22\n")
commit("tomas", "Add Jupiter and Saturn", 50)
put("docs/notes.txt", "Angles are radians everywhere.\nEpoch is J2000.\nAsk Mei about light-time correction.\n")
put("docs/maths.md", "# The maths\n\nMean anomaly grows evenly with time. Eccentric anomaly does not, so it has to be solved for.\n")
commit("mei", "docs: write down the conventions we agreed on")

git("switch", "-q", "-c", "viewer")
put("viewer/index.html", '<!doctype html>\n<title>Orrery</title>\n<canvas id="sky" width="800" height="800"></canvas>\n<script src="viewer.js"></script>\n')
put("viewer/viewer.js", '''const sky = document.getElementById("sky").getContext("2d");

function planet(x, y, r, colour) {
  sky.fillStyle = colour;
  sky.beginPath();
  sky.arc(400 + x, 400 + y, r, 0, Math.PI * 2);
  sky.fill();
}

planet(0, 0, 14, "gold");
''')
commit("mei", "feat: first canvas viewer", 40)
put("viewer/assets/icon.png", png(96, 96, ring))
add("viewer/viewer.js", '\nfunction orbit(radius) {\n  sky.strokeStyle = "#456";\n  sky.beginPath();\n  sky.arc(400, 400, radius, 0, Math.PI * 2);\n  sky.stroke();\n}\n\n[60, 100, 140, 190].forEach(orbit);\n')
commit("mei", "feat(viewer): draw orbits and add an icon")
git("switch", "-q", "main")
swap("orrery/kepler.py", "    for _ in range(10):\n        e = e - (e - ecc * math.sin(e) - mean) / (1 - ecc * math.cos(e))\n    return e\n",
     "    for _ in range(50):\n        step = (e - ecc * math.sin(e) - mean) / (1 - ecc * math.cos(e))\n        e -= step\n        if abs(step) < 1e-12:\n            return e\n    raise ArithmeticError(\"Kepler's equation did not converge\")\n")
commit("ines", "fix: stop iterating once the answer settles", 9)
put("orrery/legacy_julian.py", '''"""Julian dates, the long way round."""


def julian_day(year, month, day):
    a = (14 - month) // 12
    y = year + 4800 - a
    m = month + 12 * a - 3
    return day + (153 * m + 2) // 5 + 365 * y + y // 4 - y // 100 + y // 400 - 32045


def from_iso(text):
    y, m, d = (int(p) for p in text.split("-"))
    return julian_day(y, m, d)
''')
commit("ravi", "Add Julian day conversion")
git("switch", "-q", "viewer")
swap("viewer/viewer.js", '"gold"', '"#f0be5a"')
swap("viewer/viewer.js", '"#456"', '"#5ac8dc"')
commit("mei", "style(viewer): use the palette from the icon", 12)
git("switch", "-q", "main")
merge("ines", "viewer", "Merge branch 'viewer'")
tag("v0.1.0", "ines", "First version with a viewer")
swap("orrery/legacy_julian.py", "def from_iso(text):\n", "def from_iso(text):\n    \"\"\"Accepts YYYY-MM-DD.\"\"\"\n")
commit("ravi", "docs: say which date format is accepted", 60)
put("orrery/time.py", '''"""Time scales."""
from datetime import datetime, timezone

J2000 = 2451545.0


def julian_day(moment: datetime) -> float:
    seconds = moment.astimezone(timezone.utc).timestamp()
    return seconds / 86400 + 2440587.5


def centuries_since_j2000(moment: datetime) -> float:
    return (julian_day(moment) - J2000) / 36525
''')
os.remove(os.path.join(root, "orrery/legacy_julian.py"))
commit("ines", "refactor: replace the Julian day helper with datetime\n\nThe old module only handled whole days. Nothing imports it any more.", 45)

git("switch", "-q", "-c", "outer-planets")
add("data/planets.csv", "uranus,19.191,0.0472,30688.5\nneptune,30.069,0.0086,60182\n")
commit("tomas", "Add Uranus and Neptune")
put("data/moons.csv", "name,planet,semi_major_km,period_days\nmoon,earth,384400,27.32\nio,jupiter,421700,1.769\neuropa,jupiter,671034,3.551\nganymede,jupiter,1070412,7.155\ncallisto,jupiter,1882709,16.69\ntitan,saturn,1221870,15.95\n")
commit("tomas", "Add the large moons", 28)
git("switch", "-q", "main")
os.makedirs(os.path.join(root, "orrery/core"), exist_ok=True)
git("mv", "orrery/kepler.py", "orrery/core/kepler.py")
git("mv", "orrery/time.py", "orrery/core/time.py")
put("orrery/core/__init__.py", "")
swap("tests/test_kepler.py", "orrery.kepler", "orrery.core.kepler")
swap("scripts/plot_orbit.py", "orrery.kepler", "orrery.core.kepler")
commit("ines", "refactor: move the maths into orrery/core", 15)
git("switch", "-q", "-c", "light-time")
put("orrery/core/light.py", '''"""Light-time correction."""
AU_LIGHT_SECONDS = 499.004784


def light_time(distance_au: float) -> float:
    """Seconds that light needs to cover the distance."""
    return distance_au * AU_LIGHT_SECONDS
''')
commit("mei", "feat: work out light time", 10)
put("tests/test_light.py", "from orrery.core.light import light_time\n\n\ndef test_one_au():\n    assert round(light_time(1)) == 499\n")
commit("mei", "test: light takes about eight minutes from the Sun")
git("switch", "-q", "main")
merge("ines", "outer-planets", "Merge branch 'outer-planets'")
put("orrery/core/position.py", '''"""Heliocentric positions."""
import math

from .kepler import eccentric_anomaly


def in_plane(semi_major, ecc, mean):
    """x and y in the plane of the orbit, in au."""
    e = eccentric_anomaly(mean, ecc)
    x = semi_major * (math.cos(e) - ecc)
    y = semi_major * math.sqrt(1 - ecc ** 2) * math.sin(e)
    return x, y
''')
commit("ravi", "feat: positions in the orbital plane")
git("switch", "-q", "light-time")
merge("mei", "main", "Merge main into light-time", 4)
add("orrery/core/light.py", "\n\ndef apparent(position_at, moment, distance_au):\n    \"\"\"Where the planet appears now, not where it is now.\"\"\"\n    return position_at(moment - light_time(distance_au))\n")
commit("mei", "feat: apparent positions", 22)
git("switch", "-q", "main")
merge("ines", "light-time", "Merge branch 'light-time'")
tag("v0.2.0", "ines", "Positions and light time")
put("docs/観測メモ.md", "# 観測メモ\n\n木星は日没後、東の空に見える。\n")
put("docs/señales.md", "# Señales\n\nLa luz tarda ocho minutos en llegar desde el Sol.\n")
commit("mei", "docs: observing notes in Japanese and Spanish", 70)
os.remove(os.path.join(root, "scripts/plot_orbit.py"))
os.remove(os.path.join(root, "docs/notes.txt"))
commit("tomas", "chore: remove the text plotter and old notes\n\nThe viewer does this now, and the notes moved into docs/maths.md.", 33)
add("docs/maths.md", "\n## Conventions\n\nAngles are radians. The epoch is J2000.\n")
commit("tomas", "docs: keep the conventions next to the maths", 2)

git("switch", "-q", "-c", "rust-core")
put("core/Cargo.toml", '[package]\nname = "orrery-core"\nversion = "0.1.0"\nedition = "2021"\n')
put("core/src/lib.rs", '''/// Solves Kepler's equation. Both angles are in radians.
pub fn eccentric_anomaly(mean: f64, ecc: f64) -> Option<f64> {
    let mut e = mean;
    for _ in 0..50 {
        let step = (e - ecc * e.sin() - mean) / (1.0 - ecc * e.cos());
        e -= step;
        if step.abs() < 1e-12 {
            return Some(e);
        }
    }
    None
}
''')
commit("ravi", "feat: try the solver in Rust", 26)
add("core/src/lib.rs", "\n#[cfg(test)]\nmod tests {\n    use super::*;\n\n    #[test]\n    fn circle() {\n        assert_eq!(eccentric_anomaly(1.0, 0.0), Some(1.0));\n    }\n}\n")
commit("ravi", "test: circular orbit in Rust")
git("switch", "-q", "main")
swap("viewer/viewer.js", "[60, 100, 140, 190]", "[60, 100, 140, 190, 260, 340]")
commit("mei", "feat(viewer): show Jupiter and Saturn", 18)
git("switch", "-q", "-c", "hotfix-eccentricity", "v0.2.0")
swap("data/planets.csv", "0.0068", "0.00677")
commit("tomas", "fix: correct the eccentricity of Venus", 6)
git("switch", "-q", "main")
merge("tomas", "hotfix-eccentricity", "Merge branch 'hotfix-eccentricity'", 3)
git("branch", "-q", "-D", "hotfix-eccentricity")
put("viewer/controls.js", '''let speed = 1;

export function faster() {
  speed = Math.min(speed * 2, 64);
}

export function slower() {
  speed = Math.max(speed / 2, 0.25);
}

export const days = (seconds) => seconds * speed;
''')
commit("mei", "feat(viewer): speed controls", 48)
put("viewer/assets/icon.png", png(96, 96, lambda x, y: ring(x, y) if (x + y) % 7 else (124, 140, 255)))
put("orrery/tables.py", '''"""Reading planet tables."""
import csv
from pathlib import Path

DATA = Path(__file__).parent.parent / "data"


def load(name="planets"):
    with open(DATA / f"{name}.csv", newline="") as f:
        return {r["name"]: r for r in csv.DictReader(f)}
''')
commit("tomas", "feat: load tables by name, refresh the icon")
swap("orrery/__init__.py", "0.1.0", "0.3.0")
put("CHANGELOG.md", "# Changes\n\n## 0.3.0\n\n- Speed controls in the viewer\n- Tables load by name\n- Corrected eccentricity of Venus\n")
commit("ines", "chore: release 0.3.0", 24)
tag("v0.3.0", "ines", "Speed controls")
git("switch", "-q", "-c", "eclipses")
put("orrery/eclipse.py", '''"""Rough eclipse finder."""


def aligned(sun_lon, moon_lon, node_lon, limit=0.27):
    """True when the Moon is new and close enough to its node."""
    near = lambda a, b: abs((a - b + 3.14159) % 6.28318 - 3.14159)
    return near(sun_lon, moon_lon) < 0.05 and near(moon_lon, node_lon) < limit
''')
commit("ines", "feat: rough eclipse finder", 35)
git("switch", "-q", "main")
add("README.md", "\n## Use\n\n```python\nfrom orrery.tables import load\n\nload()[\"mars\"]\n```\n")
commit("ravi", "docs: show how to load a planet", 20)

if "--bundle" in sys.argv:
    out = os.path.abspath(sys.argv[sys.argv.index("--bundle") + 1])
    git("bundle", "create", out, "HEAD", "--all")
print(git("rev-list", "--all", "--count"), "commits,", git("rev-parse", "HEAD"))
