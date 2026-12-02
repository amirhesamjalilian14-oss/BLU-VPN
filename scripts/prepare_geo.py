#!/usr/bin/env python3
"""Prepare Iran Geo files (geoip.dat, geosite.dat) for BLU VPN in CI without failing offline builds."""
from __future__ import annotations

import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "V2rayNG" / "app" / "src" / "main" / "assets"

GEO_SOURCES = [
    # Iran-focused ruleset repository (matches AppConfig.GEO_FILES_SOURCES in v2rayNG)
    "https://github.com/Chocolate4U/Iran-v2ray-rules/releases/latest/download",
    # Upstream fallback
    "https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download",
]

GEO_FILES = ["geoip.dat", "geosite.dat"]
MIN_VALID_BYTES = 10_240  # Sanity check: real .dat files are well above 10 KB


def download_one(filename: str, target_dir: Path) -> bool:
    dest = target_dir / filename
    if dest.exists() and dest.stat().st_size >= MIN_VALID_BYTES:
        print(f"[geo] {filename} already present ({dest.stat().st_size} bytes), keeping.")
        return True

    for base_url in GEO_SOURCES:
        url = f"{base_url}/{filename}"
        try:
            print(f"[geo] Fetching {url} ...")
            req = urllib.request.Request(url, headers={"User-Agent": "BLU-VPN-CI/1.0"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
            if len(data) < MIN_VALID_BYTES:
                print(f"[geo] Warning: response too small ({len(data)} bytes) from {url}")
                continue
            tmp = dest.with_suffix(".dat.tmp")
            tmp.write_bytes(data)
            os.replace(tmp, dest)
            print(f"[geo] Saved {dest} ({len(data)} bytes)")
            return True
        except Exception as exc:
            print(f"[geo] Could not fetch {url}: {exc}")

    print(f"[geo] Warning: {filename} could not be downloaded; continuing build without failure.")
    return False


def prepare_geo(root: Path = ROOT) -> None:
    assets_dir = root / "V2rayNG" / "app" / "src" / "main" / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    ok_count = 0
    for name in GEO_FILES:
        if download_one(name, assets_dir):
            ok_count += 1
    print(f"[geo] Completed ({ok_count}/{len(GEO_FILES)} geo files ready).")


if __name__ == "__main__":
    try:
        prepare_geo()
    except Exception as exc:
        print(f"[geo] Non-fatal error preparing geo files: {exc}")
    sys.exit(0)
