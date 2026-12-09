"""Vergleicht die hls.js-Version der Karte mit der im neuesten HA-Release.

Kette: neuestes stabiles HA-Core-Release -> frontend/manifest.json
(home-assistant-frontend==X) -> package.json des Frontends bei Tag X -> "hls.js".
Schreibt das Ergebnis nach $GITHUB_OUTPUT (match, card, ha, core, frontend).
"""

import json
import os
import re
import sys
import urllib.request

RAW = "https://raw.githubusercontent.com"
API = "https://api.github.com"


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "terrasse-card-check"})
    token = os.environ.get("GITHUB_TOKEN")
    if token and url.startswith(API):
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode()


def main() -> int:
    card_src = open("terrasse-card.js", encoding="utf-8").read()
    m = re.search(r"const TC_HLSJS = '([^']+)'", card_src)
    if not m:
        print("TC_HLSJS nicht in terrasse-card.js gefunden", file=sys.stderr)
        return 1
    card = m.group(1)

    core = json.loads(get(f"{API}/repos/home-assistant/core/releases/latest"))["tag_name"]
    manifest = json.loads(get(f"{RAW}/home-assistant/core/{core}/homeassistant/components/frontend/manifest.json"))
    frontend = next(
        r.split("==", 1)[1] for r in manifest["requirements"] if r.startswith("home-assistant-frontend==")
    )
    pkg = json.loads(get(f"{RAW}/home-assistant/frontend/{frontend}/package.json"))
    ha = (pkg.get("dependencies", {}).get("hls.js") or pkg.get("devDependencies", {}).get("hls.js") or "").lstrip("^~")

    print(f"HA {core} -> Frontend {frontend} -> hls.js {ha}; Karte: {card}")
    with open(os.environ.get("GITHUB_OUTPUT", os.devnull), "a", encoding="utf-8") as out:
        out.write(f"match={'true' if ha == card else 'false'}\n")
        out.write(f"card={card}\nha={ha}\ncore={core}\nfrontend={frontend}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
