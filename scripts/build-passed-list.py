"""Builds src/data/passed-products.json from the product hunt (rows.json, verdict = shortlist).

Usage: python3 scripts/build-passed-list.py /path/to/rows.json
Each product gets one of the store's categories, and a "hold" reason when its name looks like a copy of a
brand / cartoon character or makes a health claim. Held products are imported hidden so you can check them first.
"""
import json, re, sys

DIRECT = {
    "Beauty": "beauty", "Personal care": "beauty", "Beauty & Personal Care": "beauty",
    "Home": "home-kitchen", "Kitchen": "home-kitchen", "Home & Kitchen": "home-kitchen", "Garden": "home-kitchen", "Islamic": "home-kitchen",
    "Fashion": "fashion", "Fashion & Accessories": "fashion", "Winter": "fashion",
    "Electronics": "electronics", "Gadgets & Electronics": "electronics", "Car": "electronics", "Automotive": "electronics", "Tools": "electronics",
    "Kids": "kids-toys", "Kids & Toys": "kids-toys", "Stationery": "kids-toys",
    "Health": "health-fitness", "Fitness": "health-fitness", "Health & Fitness": "health-fitness", "Sports": "health-fitness",
}

# Checked in order, first match wins. Used for "Other", "Gifts", "Travel", "Pets" and to fix obvious misfits.
RULES = [
    ("kids-toys", r"\bkids?\b|\bbaby\b|\btoy|\bgirls?\b|\bboys?\b|\bchildren|\bdoll|puzzle|phonics|flip book|learning|educational|crayon|colou?ring|school|pencil|stationery"),
    ("beauty", r"serum|cream|lotion|face wash|facewash|shampoo|hair|skin|lipstick|lip |nail|makeup|perfume|eau de|fragrance|body spray|soap|scrub|wax|mascara|kajal|eyeliner|foundation|beauty|foot soak|dead skin|whitening|brightening|wipes|razor|shav|trimmer|grooming"),
    ("health-fitness", r"fitness|exercise|gym|yoga|resistance|dumbbell|knee|brace|posture|massag|cupping|hijama|protein|supplement|vitamin|capsule|mass gainer|arginine|weight|tummy|waist|belt for|support|earplug|thermometer|bp monitor"),
    ("fashion", r"shirt|suit|kurta|kurti|dress|co ord|lounge set|2pc|3pc|unstitched|stitched|lawn|cotton|silk|jersey|hoodie|sweater|jacket|shawl|socks|cap\b|hat\b|scarf|gloves|wallet|bag\b|handbag|purse|watch|bracelet|ring\b|necklace|earring|jewel|sunglass|shoe|slipper|sandal|abaya|hijab|dupatta|trouser|jeans|pant"),
    ("electronics", r"usb|charg|power ?bank|bluetooth|wireless|speaker|earbud|headphone|led|lamp|light|projector|camera|cable|adapter|battery|solar|electric|digital|smart|remote|fan\b|car |bike|motorcycle|windshield|tool|drill|screwdriver|plier|stripper|tester|multimeter|scale"),
    ("home-kitchen", r".*"),
]

# Product names that look like copies of famous brands or characters (selling these can get the store and ad account banned).
BRAND = r"\b(avengers?|marvel|spider ?man|batman|superman|hulk|iron ?man|captain america|disney|frozen|elsa|mickey|minnie|hello kitty|kuromi|sanrio|cinnamoroll|pokemon|pikachu|barbie|paw patrol|peppa|cocomelon|naruto|one piece|nike|adidas|puma|gucci|louis vuitton|lv\b|chanel|dior|rolex|apple|iphone|airpods|samsung|xiaomi|jbl|sony|beats|ray ?ban|casio|fossil|tommy hilfiger|calvin klein|zara|versace|prada|armani|philips|braun|dyson|loreal|l oreal|maybelline|garnier|nivea|ponds|dove|vaseline|the ordinary|cerave|olay)\b"
# Health claims and ingestibles that ad platforms and couriers treat as restricted.
CLAIM = r"\b(shilajee?t|salajee?t|mass gainer|weight gain|weight loss|fat burn|slimming|arginine|testosterone|timing|enlarge|viagra|herbal capsule|capsules?|tablets? for|supplement|cures?|treatment for|diabetes|blood pressure|sugar control|joint pain|pain relief oil)\b"

def store_category(row):
    name = (row["name"] + " " + (row.get("keyword") or "")).lower()
    direct = DIRECT.get(row["category"])
    if direct:
        return direct
    for slug, pat in RULES:
        if re.search(pat, name):
            return slug
    return "home-kitchen"

def main(path):
    rows = json.load(open(path))
    out = []
    for r in rows.values():
        if r.get("verdict") != "shortlist":
            continue
        n = r["name"].lower()
        hold = "Looks like a brand or cartoon copy" if re.search(BRAND, n) else "Makes a health claim" if re.search(CLAIM, n) else None
        out.append({
            "slug": r["slug"], "name": r["name"].rstrip("… ").strip(), "category": store_category(r),
            "price": int(r["price"]), "cost": int(round(r["cost"])), "score": int(r["score"]), **({"hold": hold} if hold else {}),
        })
    out.sort(key=lambda x: -x["score"])  # best products are imported first
    json.dump(out, open("src/data/passed-products.json", "w"), separators=(",", ":"), ensure_ascii=False)
    from collections import Counter
    print(len(out), Counter(x["category"] for x in out), Counter(x.get("hold") for x in out))

if __name__ == "__main__":
    main(sys.argv[1])
