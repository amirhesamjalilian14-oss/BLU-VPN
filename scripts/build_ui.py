#!/usr/bin/env python3
"""Build standalone index.html and copy UI + font + React vendor assets into V2rayNG."""
from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def build_ui(root: Path = ROOT) -> Path:
    web_dir = root / "web"
    css = (web_dir / "app.css").read_text(encoding="utf-8")
    # Rewrite font path so standalone root index.html works both in browser and in WebView
    css_bundled = css.replace('url("./fonts/', 'url("./web/fonts/')
    js = (web_dir / "app.js").read_text(encoding="utf-8")

    html = f"""<!DOCTYPE html>
<html lang="fa" dir="rtl" data-theme="dark" data-lite="0">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
  <meta name="color-scheme" content="dark light" />
  <title>BLU VPN</title>
  <style>
{css_bundled}
  </style>
</head>
<body>
  <div id="root"></div>
  <script src="./web/vendor/react.production.min.js"></script>
  <script src="./web/vendor/react-dom.production.min.js"></script>
  <script>
{js}
  </script>
</body>
</html>
"""
    root_index = root / "index.html"
    root_index.write_text(html, encoding="utf-8")

    assets_dir = root / "V2rayNG" / "app" / "src" / "main" / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    target_html = assets_dir / "bluvpn.html"
    target_html.write_text(html, encoding="utf-8")

    # Copy Vazirmatn font + OFL license and React UMD production bundles into APK assets
    for sub in ("fonts", "vendor"):
        src_sub = web_dir / sub
        dst_sub = assets_dir / sub
        if src_sub.exists():
            dst_sub.mkdir(parents=True, exist_ok=True)
            for item in src_sub.iterdir():
                if item.is_file():
                    shutil.copy2(item, dst_sub / item.name)

    print(f"[ui] Built standalone {root_index.name} and {target_html} ({len(html)} chars).")
    return target_html


if __name__ == "__main__":
    build_ui()
