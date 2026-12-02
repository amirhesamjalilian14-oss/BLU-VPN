#!/usr/bin/env python3
"""BLU VPN — Automated, idempotent patcher for real v2rayNG source tree.

Responsibilities:
  1. Verify required real v2rayNG classes & symbols before modifying anything.
  2. Generate app icon + Android launcher/adaptive/notification icons.
  3. Prepare Iran Geo files (geoip.dat, geosite.dat) without failing if offline.
  4. Build standalone index.html and copy bluvpn.html + Vazirmatn + React to assets.
  5. Install AbinetActivity.kt and register it as MAIN/LAUNCHER in AndroidManifest.xml.
  6. Update applicationId to com.bluvpn.app, app_name to BLU VPN, shortcuts, and isXray().
  7. Apply Iran default settings (WHITE_IRAN routing, Iran Geo source, Default group).
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
import xml.dom.minidom as minidom
from pathlib import Path

ROOT = Path(__file__).resolve().parent

APP_NAME = "BLU VPN"
AUTHOR_NAME = "BLU Team"
PACKAGE_ID = "com.bluvpn.app"
APP_SLUG = "bluvpn"

MANIFEST_BLOCK = """        <!-- BLU-VPN:BEGIN -->
        <activity
            android:name=".ui.AbinetActivity"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|uiMode"
            android:exported="true"
            android:launchMode="singleTask"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.service.quicksettings.action.QS_TILE_PREFERENCES" />
            </intent-filter>
            <meta-data
                android:name="android.app.shortcuts"
                android:resource="@xml/shortcuts" />
        </activity>
        <activity
            android:name=".ui.mobile.main.MainActivity"
            android:exported="false"
            android:launchMode="singleTask" />
        <!-- BLU-VPN:END -->"""

REQUIRED_SYMBOLS: list[tuple[str, list[str]]] = [
    ("handler/AngConfigManager.kt", ["object AngConfigManager", "fun importBatchConfig(", "fun generateDescription("]),
    ("handler/MmkvManager.kt", ["object MmkvManager", "fun decodeAllServerList(", "fun decodeSubscriptions(", "fun encodeSettings(", "fun removeOrphanedServerProfiles("]),
    ("dto/entities/ProfileItem.kt", ["data class ProfileItem", "fun duplicateIdentity("]),
    ("core/LauncherManager.kt", ["object LauncherManager", "fun startService(", "fun stopService(", "fun restartService("]),
    ("core/CoreServiceManager.kt", ["object CoreServiceManager", "fun isRunning("]),
    ("core/CoreConfigManager.kt", ["object CoreConfigManager", "fun getV2rayConfig("]),
    ("service/CoreTestService.kt", ["class CoreTestService"]),
    ("helper/MessageHelper.kt", ["object MessageHelper", "fun sendMsg2Service(", "fun sendMsg2ServiceForResult(", "fun sendMsg2TestService("]),
    ("handler/SettingsManager.kt", ["object SettingsManager", "fun initAssets(", "fun resetRoutingRulesetsFromPresets(", "fun saveRoutingRuleset("]),
    ("handler/SubscriptionInfoParser.kt", ["object SubscriptionInfoParser", "fun parse("]),
    ("ui/mobile/ScannerActivity.kt", ["class ScannerActivity"]),
    ("util/QRCodeDecoder.kt", ["object QRCodeDecoder", "fun createQRCode(", "fun syncDecodeQRCode("]),
    ("util/HttpUtil.kt", ["object HttpUtil", "fun getUrlContentWithUserAgent(", "fun downloadToFile("]),
    ("util/AppManagerUtil.kt", ["object AppManagerUtil", "fun loadNetworkAppList("]),
    ("util/ZipUtil.kt", ["object ZipUtil", "fun zipFromFolder(", "fun unzipToFolder("]),
    ("util/Utils.kt", ["object Utils", "fun userAssetPath(", "fun getClipboard(", "fun isXray("]),
]


def log(msg: str) -> None:
    print(f"[patch] {msg}", flush=True)


def write_if_changed(path: Path, new_text: str) -> bool:
    old_text = path.read_text(encoding="utf-8") if path.exists() else None
    if old_text == new_text:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(new_text, encoding="utf-8")
    return True


def validate_xml_text(xml_text: str, label: str) -> None:
    try:
        minidom.parseString(xml_text.encode("utf-8"))
    except Exception as exc:
        raise RuntimeError(f"Invalid XML in {label}: {exc}") from exc


def verify_real_source(v2ray_dir: Path) -> None:
    java_base = v2ray_dir / "app" / "src" / "main" / "java" / "com" / "v2ray" / "ang"
    if not java_base.is_dir():
        raise FileNotFoundError(f"v2rayNG source tree not found at {java_base}")

    for rel_path, symbols in REQUIRED_SYMBOLS:
        fpath = java_base / rel_path
        if not fpath.is_file():
            raise FileNotFoundError(f"Missing required upstream file: {fpath}")
        content = fpath.read_text(encoding="utf-8")
        for sym in symbols:
            if sym not in content:
                raise RuntimeError(f"Required symbol '{sym}' not found in {fpath}")
    log("Verified all real v2rayNG core/handler/service/UI symbols.")


def copy_activity(root: Path, v2ray_dir: Path) -> None:
    ui_dir = v2ray_dir / "app" / "src" / "main" / "java" / "com" / "v2ray" / "ang" / "ui"
    for kt_name in ("BluCoreBridgeHelper.kt", "AbinetActivity.kt"):
        src = root / "android" / kt_name
        dst = ui_dir / kt_name
        write_if_changed(dst, src.read_text(encoding="utf-8"))
        log(f"Synced {dst.relative_to(v2ray_dir)}")


def patch_manifest(v2ray_dir: Path) -> None:
    manifest_path = v2ray_dir / "app" / "src" / "main" / "AndroidManifest.xml"
    text = manifest_path.read_text(encoding="utf-8")
    validate_xml_text(text, str(manifest_path))

    if "<!-- BLU-VPN:BEGIN -->" in text and "<!-- BLU-VPN:END -->" in text:
        new_text = re.sub(
            r"[ \t]*<!-- BLU-VPN:BEGIN -->.*?<!-- BLU-VPN:END -->",
            MANIFEST_BLOCK,
            text,
            count=1,
            flags=re.DOTALL,
        )
    else:
        pattern = re.compile(
            r'[ \t]*<activity\s+android:name="\.ui\.mobile\.main\.MainActivity".*?</activity>',
            re.DOTALL,
        )
        if not pattern.search(text):
            raise RuntimeError("Could not locate .ui.mobile.main.MainActivity in AndroidManifest.xml")
        new_text = pattern.sub(MANIFEST_BLOCK, text, count=1)

    validate_xml_text(new_text, str(manifest_path))
    write_if_changed(manifest_path, new_text)
    log("Patched AndroidManifest.xml (AbinetActivity set as MAIN/LAUNCHER).")


def patch_gradle_and_package(v2ray_dir: Path) -> None:
    gradle_path = v2ray_dir / "app" / "build.gradle.kts"
    gtext = gradle_path.read_text(encoding="utf-8")
    gtext_new = re.sub(
        r'applicationId\s*=\s*"[^"]+"',
        f'applicationId = "{PACKAGE_ID}"',
        gtext,
        count=1,
    )
    gtext_new = gtext_new.replace('"v2rayNG_${variant.versionName}', '"BLUVPN_${variant.versionName}')
    write_if_changed(gradle_path, gtext_new)

    # Keep Utils.isXray() true for com.bluvpn.app so Xray inbound config matches v2rayNG
    utils_path = v2ray_dir / "app" / "src" / "main" / "java" / "com" / "v2ray" / "ang" / "util" / "Utils.kt"
    utext = utils_path.read_text(encoding="utf-8")
    target_expr = (
        f'fun isXray(): Boolean = BuildConfig.APPLICATION_ID.startsWith("com.v2ray.ang") || '
        f'BuildConfig.APPLICATION_ID.startsWith("{PACKAGE_ID}")'
    )
    if target_expr not in utext:
        utext_new = re.sub(
            r'fun isXray\(\):\s*Boolean\s*=\s*BuildConfig\.APPLICATION_ID\.startsWith\("com\.v2ray\.ang"\)',
            target_expr,
            utext,
            count=1,
        )
        write_if_changed(utils_path, utext_new)

    utils_test_path = v2ray_dir / "app" / "src" / "test" / "java" / "com" / "v2ray" / "ang" / "UtilsTest.kt"
    if utils_test_path.is_file():
        ttext = utils_test_path.read_text(encoding="utf-8")
        if "fun test_isXray()" not in ttext:
            idx = ttext.rfind("}")
            if idx != -1:
                addition = (
                    "\n    @Test\n"
                    "    fun test_isXray() {\n"
                    "        assertTrue(Utils.isXray())\n"
                    "    }\n"
                )
                ttext = ttext[:idx] + addition + ttext[idx:]
                write_if_changed(utils_test_path, ttext)

    # Update shortcuts targetPackage
    for rel, pkg in [
        ("app/src/main/res/xml/shortcuts.xml", PACKAGE_ID),
        ("app/src/fdroid/res/xml/shortcuts.xml", f"{PACKAGE_ID}.fdroid"),
    ]:
        spath = v2ray_dir / rel
        if spath.is_file():
            stext = spath.read_text(encoding="utf-8")
            stext_new = re.sub(
                r'android:targetPackage="[^"]+"',
                f'android:targetPackage="{pkg}"',
                stext,
            )
            validate_xml_text(stext_new, str(spath))
            write_if_changed(spath, stext_new)

    log(f"Updated applicationId to {PACKAGE_ID}, shortcuts.xml, and Utils.isXray().")


def patch_entry_intents(v2ray_dir: Path) -> None:
    java_base = v2ray_dir / "app" / "src" / "main" / "java" / "com" / "v2ray" / "ang"

    # NotificationManager.kt & ScScannerActivity.kt (different subpackages from com.v2ray.ang.ui)
    for rel in ["handler/NotificationManager.kt", "ui/shortcut/ScScannerActivity.kt"]:
        fpath = java_base / rel
        if fpath.is_file():
            txt = fpath.read_text(encoding="utf-8")
            txt = txt.replace(
                "import com.v2ray.ang.ui.mobile.main.MainActivity",
                "import com.v2ray.ang.ui.AbinetActivity",
            )
            txt = txt.replace("MainActivity::class.java", "AbinetActivity::class.java")
            write_if_changed(fpath, txt)

    # UrlSchemeActivity.kt (already in package com.v2ray.ang.ui)
    url_act = java_base / "ui" / "UrlSchemeActivity.kt"
    if url_act.is_file():
        txt = url_act.read_text(encoding="utf-8")
        txt = txt.replace("import com.v2ray.ang.ui.mobile.main.MainActivity\n", "")
        txt = txt.replace("MainActivity::class.java", "AbinetActivity::class.java")
        write_if_changed(url_act, txt)

    log("Routed notification, URL-scheme, and shortcut intents to AbinetActivity.")


def patch_app_name_strings(root: Path, v2ray_dir: Path) -> None:
    src_root = v2ray_dir / "app" / "src"
    updated_count = 0
    for strings_file in sorted(src_root.glob("**/res/values*/strings.xml")):
        rel_parts = strings_file.relative_to(src_root).parts
        flavor = rel_parts[0]
        label = APP_NAME
        if flavor == "fdroid":
            label = f"{APP_NAME} (F-Droid)"
        elif flavor == "dev":
            label = f"{APP_NAME} (DEV)"
        elif flavor == "pre_release":
            label = f"{APP_NAME} (PR)"

        txt = strings_file.read_text(encoding="utf-8")
        new_txt = re.sub(
            r'(<string\s+name="app_name"[^>]*>)[^<]*(</string>)',
            rf"\g<1>{label}\g<2>",
            txt,
        )
        new_txt = re.sub(
            r'(<item\s+name="app_name"\s+type="string"[^>]*>)[^<]*(</item>)',
            rf"\g<1>{label}\g<2>",
            new_txt,
        )
        new_txt = new_txt.replace(
            '<string name="app_tile_name">v2rayNG</string>',
            f'<string name="app_tile_name">{APP_NAME}</string>',
        )
        validate_xml_text(new_txt, str(strings_file))
        if write_if_changed(strings_file, new_txt):
            updated_count += 1

    title_txt = root / "fastlane" / "metadata" / "android" / "en-US" / "title.txt"
    if title_txt.parent.exists():
        write_if_changed(title_txt, f"{APP_NAME}\n")

    log(f"Ensured app_name='{APP_NAME}' across all locale/flavor strings.xml ({updated_count} updated).")


def patch_iran_defaults(v2ray_dir: Path) -> None:
    sm_path = v2ray_dir / "app" / "src" / "main" / "java" / "com" / "v2ray" / "ang" / "handler" / "SettingsManager.kt"
    txt = sm_path.read_text(encoding="utf-8")

    # 1. Default routing preset -> RoutingType.WHITE_IRAN
    txt = txt.replace(
        "type: RoutingType = RoutingType.WHITE)",
        "type: RoutingType = RoutingType.WHITE_IRAN)",
    )

    # 2. Ensure Default subscription group on startup
    txt = txt.replace("        //ensureDefaultSubscription()", "        ensureDefaultSubscription()")

    # 3. Default Geo source -> Chocolate4U/Iran-v2ray-rules
    geo_line = '        ensureDefaultValue(AppConfig.PREF_GEO_FILES_SOURCES, "Chocolate4U/Iran-v2ray-rules")'
    if geo_line not in txt:
        anchor = "        ensureDefaultValue(AppConfig.PREF_MODE, VPN)"
        if anchor not in txt:
            raise RuntimeError("Could not locate ensureDefaultSettings() anchor in SettingsManager.kt")
        txt = txt.replace(anchor, f"{anchor}\n{geo_line}", 1)

    write_if_changed(sm_path, txt)
    log("Applied Iran default settings (WHITE_IRAN routing, Chocolate4U Geo source, Default group).")


def apply_all(root: Path = ROOT, src_override: Path | None = None, skip_geo: bool = False) -> None:
    sys.path.insert(0, str(root / "scripts"))
    from build_ui import build_ui
    from generate_icons import generate_all as generate_icons
    from prepare_geo import prepare_geo

    v2ray_dir = src_override if src_override is not None else (root / "V2rayNG")
    verify_real_source(v2ray_dir)

    if src_override is None:
        generate_icons(root)
        build_ui(root)
        if not skip_geo:
            prepare_geo(root)
    else:
        # When patching an external clean tree (e.g., --src test), sync assets & icons there too
        build_ui(root)
        generate_icons(root)
        src_assets = root / "V2rayNG" / "app" / "src" / "main" / "assets"
        dst_assets = v2ray_dir / "app" / "src" / "main" / "assets"
        dst_assets.mkdir(parents=True, exist_ok=True)
        for name in ("bluvpn.html", "icon.png"):
            if (src_assets / name).is_file():
                shutil.copy2(src_assets / name, dst_assets / name)
        for sub in ("fonts", "vendor"):
            if (src_assets / sub).is_dir():
                shutil.copytree(src_assets / sub, dst_assets / sub, dirs_exist_ok=True)

    copy_activity(root, v2ray_dir)
    patch_manifest(v2ray_dir)
    patch_gradle_and_package(v2ray_dir)
    patch_entry_intents(v2ray_dir)
    patch_app_name_strings(root, v2ray_dir)
    patch_iran_defaults(v2ray_dir)
    log("Patch completed successfully (idempotent).")


def main() -> int:
    parser = argparse.ArgumentParser(description="BLU VPN automated patcher")
    parser.add_argument("--src", type=Path, default=None, help="Optional path to V2rayNG directory")
    parser.add_argument("--apply", action="store_true", help="Apply patch (default action)")
    parser.add_argument("--skip-geo", action="store_true", help="Skip Geo download step")
    args = parser.parse_args()

    apply_all(ROOT, src_override=args.src, skip_geo=args.skip_geo)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
