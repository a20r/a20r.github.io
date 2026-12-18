#!/usr/bin/env python3
"""Build apartments/listings.json from the Notion "Shortlist" database.

Two sources:
  python3 build_listings.py --notion            # Notion API, needs NOTION_TOKEN
  python3 build_listings.py --rows export.json  # rows already exported as JSON

The repo is public, so only listing facts are kept. Notes, Notion page URLs,
scam rows and sentences about the household are dropped on purpose.
Each listing's "photos" (image links from its own listing page) carry over
from the previous snapshot while its listing link is unchanged.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DATA_SOURCE_ID = "4353aa8b-4149-81ef-b9ee-000bef8c644f"
NOTION_VERSION = "2025-09-03"
OUT = Path(__file__).resolve().parent.parent / "listings.json"

TEXT_FIELDS = {
    "Available": "available",
    "Beds/Baths": "layout",
    "Bike storage": "bikes",
    "Dog policy": "dogs",
    "Open house": "openHouse",
    "Parking": "parking",
    "Yard/Outdoor": "outdoor",
}
DROP_STATUSES = {"Scam"}

# Sentences that describe the household rather than the listing.
PERSONAL = re.compile(
    r"\b(22\s*lb|service (dog|animal)|accommodation|van\b|fiona|lily|alex|e-?bike|"
    r"two bikes|email|we|us|our)\b",
    re.I,
)


def clean(text):
    if not text:
        return ""
    text = text.replace("\\$", "$").replace("\\~", "~")
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)  # markdown links
    text = re.sub(r"\s*\(([^)]*)\)", lambda m: "" if PERSONAL.search(m.group(1)) else m.group(0), text)
    parts = re.split(r"(?<=[.;])\s+", text.strip())
    kept = [s.rstrip(";").strip() for s in parts if not PERSONAL.search(s)]
    kept = [s if s.endswith(".") or i == len(kept) - 1 else s + ";" for i, s in enumerate(kept)]
    return " ".join(kept).strip().rstrip(";")


def beds_baths(layout):
    beds = baths = None
    m = re.search(r"(\d+)\s*(?:BR|bed)", layout, re.I)
    if m:
        beds = int(m.group(1))
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:BA|bath)", layout, re.I)
    if m:
        baths = float(m.group(1))
    m = re.search(r"([\d,]{3,6})\+?\s*sq\s*ft", layout, re.I)
    sqft = int(m.group(1).replace(",", "")) if m else None
    return beds, baths, sqft


def dog_class(policy):
    p = policy.lower()
    pos = re.search(
        r"dogs? (ok|allowed|up to|under|welcome)|pets? (ok|welcome|allowed)|pet[- ]friendly|"
        r"dog[- ]friendly|small dogs? (ok|allowed)|dogs and cats allowed|\b(1|one) dog\b",
        p,
    )
    neg = re.search(r"\bno (pets|dogs)\b|only cats", p)
    if neg and not pos:
        return "no"
    if pos and not neg:
        return "yes"
    return "maybe"


def short_id(key):
    # Hash of the Notion page id, so the export and the API give the same id.
    m = re.findall(r"[0-9a-f]{32}", key.replace("-", "").lower())
    return hashlib.sha1((m[-1] if m else key).encode()).hexdigest()[:10]


def normalize(row):
    """row: flat dict with Notion property names plus lat/lng and a page key."""
    status = row.get("Status") or "To contact"
    if status in DROP_STATUSES:
        return None
    out = {
        "id": short_id(row["_key"]),
        "address": clean(row.get("Address") or "").strip() or "Address not given",
        "neighborhood": row.get("Neighborhood") or "",
        "status": status,
        "rank": row.get("Rank"),
        "rent": row.get("Rent"),
        "listing": row.get("Listing") or "",
    }
    for src, dst in TEXT_FIELDS.items():
        out[dst] = clean(row.get(src) or "")
    out["beds"], out["baths"], out["sqft"] = beds_baths(out["layout"])
    out["dogClass"] = dog_class(out["dogs"])
    lat, lng = row.get("lat"), row.get("lng")
    out["lat"] = round(lat, 5) if isinstance(lat, (int, float)) else None
    out["lng"] = round(lng, 5) if isinstance(lng, (int, float)) else None
    return out


def rows_from_export(path):
    data = json.loads(Path(path).read_text())
    for r in data.get("results", data if isinstance(data, list) else []):
        flat = dict(r)
        flat["_key"] = r.get("url", r.get("Address", ""))
        flat["lat"] = r.get("place:Location:latitude")
        flat["lng"] = r.get("place:Location:longitude")
        yield flat


def notion_value(prop):
    t = prop.get("type")
    v = prop.get(t)
    if t in ("title", "rich_text"):
        return "".join(x.get("plain_text", "") for x in v or [])
    if t in ("select", "status"):
        return (v or {}).get("name")
    if t in ("number", "url"):
        return v
    if t == "place":
        v = v or {}
        lat = v.get("lat", v.get("latitude"))
        lng = v.get("lon", v.get("lng", v.get("longitude")))
        return (lat, lng)
    return None


def rows_from_notion(token):
    url = f"https://api.notion.com/v1/data_sources/{DATA_SOURCE_ID}/query"
    cursor = None
    while True:
        body = {"page_size": 100}
        if cursor:
            body["start_cursor"] = cursor
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode(),
            headers={
                "Authorization": f"Bearer {token}",
                "Notion-Version": NOTION_VERSION,
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            page = json.load(resp)
        for result in page.get("results", []):
            flat = {"_key": result.get("id", "")}
            for name, prop in result.get("properties", {}).items():
                val = notion_value(prop)
                if prop.get("type") == "place":
                    flat["lat"], flat["lng"] = val
                else:
                    flat[name] = val
            yield flat
        if not page.get("has_more"):
            break
        cursor = page.get("next_cursor")


def main():
    ap = argparse.ArgumentParser()
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--notion", action="store_true")
    src.add_argument("--rows")
    args = ap.parse_args()

    if args.notion:
        token = os.environ.get("NOTION_TOKEN")
        if not token:
            sys.exit("NOTION_TOKEN is not set")
        rows = rows_from_notion(token)
    else:
        rows = rows_from_export(args.rows)

    previous = {}
    if OUT.exists():
        for l in json.loads(OUT.read_text()).get("listings", []):
            previous[l["id"]] = l

    listings, seen_links = [], {}
    for row in rows:
        item = normalize(row)
        if not item:
            continue
        old = previous.get(item["id"])
        if item["lat"] is None and old and old.get("lat") is not None:
            item["lat"], item["lng"] = old["lat"], old["lng"]
        # Photo links are gathered from each listing page, not Notion; keep them while the link is the same.
        item["photos"] = old.get("photos", []) if old and old.get("listing") == item["listing"] else []
        # The same listing is sometimes saved twice; keep the more active row.
        link = item["listing"]
        if link and link in seen_links:
            other = seen_links[link]
            if other["status"] in ("Not pursuing", "Not available 😤") and item["status"] not in ("Not pursuing", "Not available 😤"):
                listings[listings.index(other)] = item
                seen_links[link] = item
            continue
        if link:
            seen_links[link] = item
        listings.append(item)

    listings.sort(key=lambda l: (l["rank"] is None, l["rank"] or 0, l["rent"] or 0))
    OUT.write_text(
        json.dumps(
            {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "listings": listings},
            indent=1,
            ensure_ascii=False,
        )
        + "\n"
    )
    print(f"wrote {len(listings)} listings to {OUT}")


if __name__ == "__main__":
    main()
