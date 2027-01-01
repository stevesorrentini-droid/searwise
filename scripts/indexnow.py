"""Tell IndexNow which Searwise pages changed: those whose sitemap lastmod is today (UTC).

Usage: python3 scripts/indexnow.py [--dry-run] [sitemap URL]
The key is public by design: IndexNow checks it against https://www.searwise.app/<key>.txt.
"""
import datetime
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET

KEY = "03c15613a7b2b6c727ba8a6771ab7536"
HOST = "www.searwise.app"
NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def changed_today(sitemap_xml: str, today: str) -> list[str]:
    root = ET.fromstring(sitemap_xml)
    urls = []
    for url in root.findall("s:url", NS):
        loc = url.findtext("s:loc", default="", namespaces=NS).strip()
        lastmod = url.findtext("s:lastmod", default="", namespaces=NS).strip()
        if loc and lastmod.startswith(today):
            urls.append(loc)
    return urls


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    dry = "--dry-run" in sys.argv
    sitemap = args[0] if args else f"https://{HOST}/sitemap.xml"
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    with urllib.request.urlopen(sitemap, timeout=30) as r:
        urls = changed_today(r.read().decode(), today)
    if not urls:
        print(f"No pages dated {today} in the sitemap.")
        return
    body = {"host": HOST, "key": KEY, "keyLocation": f"https://{HOST}/{KEY}.txt", "urlList": urls}
    print("Pinging IndexNow:", *urls, sep="\n  ")
    if dry:
        return
    req = urllib.request.Request(
        "https://api.indexnow.org/indexnow",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        print("HTTP", r.status)


if __name__ == "__main__":
    main()
