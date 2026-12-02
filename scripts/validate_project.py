#!/usr/bin/env python3
"""Comprehensive validator for BLU VPN (JS syntax, CSS/CORS constraints, Python AST, XML DOM, Kotlin symbols, idempotency)."""
from __future__ import annotations

import ast
import hashlib
import re
import subprocess
import sys
import tempfile
import xml.dom.minidom as minidom
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FORBIDDEN_CORS_PROXIES = (
    "allorigins.win",
    "corsproxy.io",
    "cors-anywhere",
    "thingproxy",
    "codetabs.com",
)


def check_python_ast() -> None:
    py_files = [ROOT / "patch.py", *sorted((ROOT / "scripts").glob("*.py"))]
    for pf in py_files:
        source = pf.read_text(encoding="utf-8")
        ast.parse(source, filename=str(pf))
    print(f"[validate] Python AST OK ({len(py_files)} files).")


def check_javascript_and_ui_constraints() -> None:
    js_path = ROOT / "web" / "app.js"
    css_path = ROOT / "web" / "app.css"
    subprocess.run(["node", "--check", str(js_path)], check=True)

    css_text = css_path.read_text(encoding="utf-8")
    css_no_comments = re.sub(r"/\*.*?\*/", "", css_text, flags=re.DOTALL)
    if "backdrop-filter" in css_no_comments or re.search(r"\bblur\s*\(", css_no_comments):
        raise RuntimeError("Forbidden backdrop-filter or blur() detected in web/app.css!")
    if "content-visibility: auto" not in css_no_comments:
        raise RuntimeError("Missing 'content-visibility: auto' optimization in web/app.css!")

    js_text = js_path.read_text(encoding="utf-8")
    for bad in FORBIDDEN_CORS_PROXIES:
        if bad in js_text.lower():
            raise RuntimeError(f"Forbidden public CORS proxy '{bad}' found in web/app.js!")

    # Extract inline script from standalone index.html & bluvpn.html and run node --check
    for html_path in [
        ROOT / "index.html",
        ROOT / "V2rayNG" / "app" / "src" / "main" / "assets" / "bluvpn.html",
    ]:
        text = html_path.read_text(encoding="utf-8")
        inline_blocks = re.findall(r"<script>\s*(.*?)\s*</script>", text, flags=re.DOTALL)
        if not inline_blocks:
            raise RuntimeError(f"No inline <script> found in {html_path}")
        with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=True) as tmp:
            tmp.write(inline_blocks[0])
            tmp.flush()
            subprocess.run(["node", "--check", tmp.name], check=True)
    print("[validate] JavaScript node --check & UI performance/CORS rules OK.")


def check_xml_files() -> None:
    v2ray = ROOT / "V2rayNG" / "app" / "src"
    xml_paths = [
        v2ray / "main" / "AndroidManifest.xml",
        v2ray / "main" / "res" / "xml" / "shortcuts.xml",
        v2ray / "fdroid" / "res" / "xml" / "shortcuts.xml",
        v2ray / "main" / "res" / "values" / "ic_launcher_background.xml",
        *sorted(v2ray.glob("**/res/values*/strings.xml")),
    ]
    for xp in xml_paths:
        minidom.parseString(xp.read_bytes())
    print(f"[validate] XML minidom OK ({len(xml_paths)} files).")


def check_kotlin_symbols() -> None:
    java_root = ROOT / "V2rayNG" / "app" / "src" / "main" / "java"
    ui_dir = java_root / "com" / "v2ray" / "ang" / "ui"
    app_config_src = (java_root / "com" / "v2ray" / "ang" / "AppConfig.kt").read_text(encoding="utf-8")

    kt_targets = [
        ui_dir / "BluCoreBridgeHelper.kt",
        ui_dir / "AbinetActivity.kt",
    ]
    generated_allowed = {"com.v2ray.ang.R", "com.v2ray.ang.BuildConfig"}
    total_imports = 0
    total_consts = 0

    for kt_path in kt_targets:
        if not kt_path.is_file():
            raise FileNotFoundError(f"Missing synced Kotlin file: {kt_path}")
        src = kt_path.read_text(encoding="utf-8")

        for bad in FORBIDDEN_CORS_PROXIES:
            if bad in src.lower():
                raise RuntimeError(f"Forbidden public CORS proxy '{bad}' found in {kt_path.name}!")

        # 1. Verify every com.v2ray.ang.* import resolves to a real source file or extension function
        imports = re.findall(r"^import\s+(com\.v2ray\.ang\.[A-Za-z0-9_.]+)", src, flags=re.MULTILINE)
        total_imports += len(imports)
        for imp in imports:
            if imp in generated_allowed:
                continue
            rel_kt = Path(*imp.split(".")).with_suffix(".kt")
            if (java_root / rel_kt).is_file():
                continue
            pkg_dir = java_root / Path(*imp.split(".")[:-1])
            sym_name = imp.split(".")[-1]
            found = False
            if pkg_dir.is_dir():
                for kt_file in pkg_dir.glob("*.kt"):
                    kt_txt = kt_file.read_text(encoding="utf-8")
                    if f"Intent.{sym_name}" in kt_txt or f" {sym_name}(" in kt_txt or f"class {sym_name}" in kt_txt:
                        found = True
                        break
            if not found:
                raise RuntimeError(f"Unresolved com.v2ray.ang import in {kt_path.name}: {imp}")

        # 2. Verify every AppConfig.XYZ constant exists in real AppConfig.kt
        app_consts = sorted(set(re.findall(r"\bAppConfig\.([A-Z0-9_]+)\b", src)))
        total_consts += len(app_consts)
        for cname in app_consts:
            if f"val {cname}" not in app_config_src:
                raise RuntimeError(f"Missing AppConfig.{cname} in AppConfig.kt (referenced by {kt_path.name})")

    # 3. Verify Gradle applicationId and Manifest launcher
    gradle_txt = (ROOT / "V2rayNG" / "app" / "build.gradle.kts").read_text(encoding="utf-8")
    if 'applicationId = "com.bluvpn.app"' not in gradle_txt:
        raise RuntimeError("applicationId was not updated to com.bluvpn.app in build.gradle.kts")

    manifest_txt = (ROOT / "V2rayNG" / "app" / "src" / "main" / "AndroidManifest.xml").read_text(encoding="utf-8")
    if 'android:name=".ui.AbinetActivity"' not in manifest_txt:
        raise RuntimeError(".ui.AbinetActivity missing in AndroidManifest.xml")

    print(
        f"[validate] Kotlin symbol check OK ({total_imports} project imports, {total_consts} AppConfig constants verified)."
    )


def tree_digest(base: Path) -> dict[str, str]:
    digests: dict[str, str] = {}
    for p in sorted(base.rglob("*")):
        if p.is_file():
            rel = str(p.relative_to(base))
            digests[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
    return digests


def check_clean_patch_idempotency() -> None:
    """Extract clean upstream V2rayNG tree, run patch.py twice, and assert byte-for-byte idempotency."""
    with tempfile.TemporaryDirectory(prefix="bluvpn_clean_") as tmp:
        tmp_path = Path(tmp)
        ref_proc = subprocess.run(
            ["git", "rev-parse", "--verify", "upstream/master"],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        git_ref = "upstream/master" if ref_proc.returncode == 0 else "HEAD"
        archive = subprocess.Popen(
            ["git", "archive", git_ref, "V2rayNG"],
            cwd=ROOT,
            stdout=subprocess.PIPE,
        )
        subprocess.run(["tar", "-x", "-C", str(tmp_path)], stdin=archive.stdout, check=True)
        archive.wait()
        if archive.returncode != 0:
            raise RuntimeError("git archive failed during clean-tree patch test")

        clean_v2ray = tmp_path / "V2rayNG"
        cmd = [sys.executable, str(ROOT / "patch.py"), "--src", str(clean_v2ray), "--skip-geo"]
        subprocess.run(cmd, cwd=ROOT, check=True)
        snap1 = tree_digest(clean_v2ray)

        subprocess.run(cmd, cwd=ROOT, check=True)
        snap2 = tree_digest(clean_v2ray)

        if snap1 != snap2:
            diffs = [k for k in set(snap1) | set(snap2) if snap1.get(k) != snap2.get(k)]
            raise RuntimeError(f"patch.py is NOT idempotent! Differing files: {diffs}")

    print("[validate] Clean-source patch & 2x idempotency test OK.")


def verify_apk_zip(apk_path: Path) -> None:
    import zipfile

    if not apk_path.is_file():
        raise FileNotFoundError(f"APK file not found: {apk_path}")
    with zipfile.ZipFile(apk_path, "r") as zf:
        names = set(zf.namelist())
    required = [
        "assets/bluvpn.html",
        "assets/icon.png",
        "assets/fonts/Vazirmatn-VF.woff2",
        "assets/vendor/react.production.min.js",
        "assets/vendor/react-dom.production.min.js",
        "lib/arm64-v8a/libhev-socks5-tunnel.so",
        "lib/arm64-v8a/libhevsockstun.so",
        "lib/arm64-v8a/libgojni.so",
    ]
    missing = [r for r in required if r not in names]
    if missing:
        raise RuntimeError(f"Missing required entries in APK {apk_path}: {missing}")
    print(f"[validate] APK ZIP verified ({apk_path.name}): all native & UI assets present.")


def main() -> int:
    if len(sys.argv) == 3 and sys.argv[1] == "--verify-apk":
        verify_apk_zip(Path(sys.argv[2]))
        return 0
    check_python_ast()
    check_javascript_and_ui_constraints()
    check_xml_files()
    check_kotlin_symbols()
    check_clean_patch_idempotency()
    print("[validate] ALL VALIDATIONS PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
