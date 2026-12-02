/* ==========================================================================
   BLU VPN — Complete Production UI (Pure React.createElement, Zero JSX)
   Creator: BLU Team | Package: com.bluvpn.app | Fork: 2dust/v2rayNG + Xray
   ========================================================================== */
(function () {
  "use strict";

  var h = React.createElement;
  var useState = React.useState;
  var useEffect = React.useEffect;
  var useRef = React.useRef;
  var useMemo = React.useMemo;
  var useCallback = React.useCallback;

  /* ------------------------------------------------------------------------
     Native Bridge Client (window.Abinet.call <-> __abiRes / __abiEvt)
     ------------------------------------------------------------------------ */
  var pendingCalls = Object.create(null);
  var eventListeners = Object.create(null);
  var callSeq = 0;

  window.__abiRes = function (id, ok, payload) {
    var entry = pendingCalls[id];
    if (!entry) return;
    delete pendingCalls[id];
    clearTimeout(entry.timer);
    if (ok) {
      entry.resolve(payload || {});
    } else {
      var msg = (payload && payload.error) ? payload.error : "Operation failed";
      entry.reject(new Error(msg));
    }
  };

  window.__abiEvt = function (name, payload) {
    var list = eventListeners[name];
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](payload || {});
      } catch (_e) {}
    }
  };

  function onNativeEvent(name, fn) {
    if (!eventListeners[name]) eventListeners[name] = [];
    eventListeners[name].push(fn);
    return function () {
      var arr = eventListeners[name];
      if (!arr) return;
      var idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    };
  }

  function callBridge(method, args, timeoutMs) {
    var limit = timeoutMs || 120000;
    if (!window.Abinet || typeof window.Abinet.call !== "function") {
      return Promise.resolve(browserFallback(method, args || {}));
    }
    return new Promise(function (resolve, reject) {
      var id = "c" + (++callSeq) + "_" + Date.now();
      var timer = setTimeout(function () {
        if (pendingCalls[id]) {
          delete pendingCalls[id];
          reject(new Error("Bridge request timed out: " + method));
        }
      }, limit);
      pendingCalls[id] = { resolve: resolve, reject: reject, timer: timer };
      try {
        window.Abinet.call(id, method, JSON.stringify(args || {}));
      } catch (err) {
        clearTimeout(timer);
        delete pendingCalls[id];
        reject(err);
      }
    });
  }

  /* Minimal honest non-Android preview fallback (never invents fake metrics) */
  function browserFallback(method) {
    if (method === "getStatus") {
      return {
        state: "disconnected",
        running: false,
        mode: "auto",
        targetGroupId: "default",
        selectedGuid: "",
        connectedSinceMs: 0,
        tunnelPingMs: null,
        exitIp: "unknown",
        exitCountry: "unknown",
        probingText: "",
        lastError: "",
        isBatchPinging: false,
        activeServer: null,
        groupsState: {
          allCount: 0,
          defaultGroupId: "default",
          activeViewGroup: "all",
          groups: [{ id: "default", remarks: "Default", url: "", isDefault: true, isSubscription: false, count: 0 }],
          subscriptions: []
        },
        uiPrefs: { lang: "fa", theme: "dark", liteMode: false }
      };
    }
    if (method === "listConfigs") {
      return {
        viewGroup: "all",
        selectedGuid: "",
        items: [],
        groupsState: browserFallback("getStatus").groupsState
      };
    }
    if (method === "getSettings") {
      return {
        remoteDns: "https://1.1.1.1/dns-query",
        domesticDns: "https://dns.403.online/dns-query",
        vpnDns: "1.1.1.1",
        dnsHosts: "",
        localDnsEnabled: false,
        fakeDnsEnabled: false,
        dnsParallelQuery: true,
        dnsServeStale: false,
        dnsValidateRegion: false,
        vpnMtu: "1500",
        muxEnabled: false,
        muxConcurrency: "8",
        muxXudpConcurrency: "16",
        muxXudpQuic: "reject",
        fragmentEnabled: false,
        fragmentPackets: "tlshello",
        fragmentLength: "50-100",
        fragmentInterval: "10-20",
        fragmentMaxSplit: "",
        delayTestUrl: "https://www.gstatic.com/generate_204",
        obsLeastPingInterval: "",
        obsLeastLoadInterval: "",
        obsLeastLoadMethod: "HEAD",
        obsLeastLoadSampling: "",
        obsLeastLoadTimeout: "",
        socksPort: "10808",
        httpPort: "10809",
        localDnsPort: "10853",
        dynamicSocksPort: false,
        socksEnableUdp: true,
        proxySharing: false,
        appendHttpProxy: false,
        logLevel: "warning",
        hevTunnelLogLevel: "warn",
        vpnMode: "VPN",
        sniffingEnabled: true,
        routeOnlyEnabled: false,
        ipv6Enabled: false,
        preferIpv6: false,
        vpnBypassLan: "1",
        useHevTunnel: true,
        hevTunnelRwTimeout: "300,60",
        outboundDomainResolveMethod: "1",
        realPingConcurrency: "4",
        speedEnabled: true,
        perAppProxyEnabled: false,
        bypassApps: false,
        perAppCount: 0,
        routingDomainStrategy: "IPIfNonMatch",
        routingPreset: "WHITE_IRAN",
        lang: "fa",
        theme: "dark",
        liteMode: false,
        about: {
          appName: "BLU VPN",
          creator: "BLU Team",
          packageId: "com.bluvpn.app",
          versionName: "2.4.4",
          versionCode: 1,
          coreEngine: "Xray-core + HevSocks5Tunnel"
        }
      };
    }
    return {};
  }

  /* ------------------------------------------------------------------------
     Bilingual Dictionary (Persian RTL & English LTR)
     ------------------------------------------------------------------------ */
  var I18N = {
    fa: {
      navHome: "خانه",
      navConfigs: "کانفیگ‌ها",
      navSubs: "اشتراک‌ها",
      navSettings: "تنظیمات",
      modeAuto: "خودکار (Auto)",
      modeSub: "اشتراک / گروه",
      modeManual: "دستی (Manual)",
      btnConnect: "اتصال",
      btnDisconnect: "قطع اتصال",
      btnCancelConnect: "لغو اتصال",
      stDisconnected: "متصل نیست",
      stProbing: "تست هسته واقعی...",
      stConnecting: "در حال اتصال...",
      stVerifying: "بررسی تونل...",
      stConnected: "متصل و پایدار",
      stDisconnecting: "در حال قطع...",
      lblDownSpeed: "سرعت دانلود",
      lblUpSpeed: "سرعت آپلود",
      lblTunnelPing: "پینگ واقعی تونل",
      lblExitNode: "آی‌پی و کشور خروجی",
      lblActiveConfig: "کانفیگ فعال",
      lblNoConfigSelected: "کانفیگی انتخاب نشده",
      lblLockedUntilDisconnect: "قفل روی سرور انتخابی تا قطع اتصال",
      lblSelectGroupForMode: "گروه هدف برای اتصال هوشمند:",
      lblPickConfig: "انتخاب سرور",
      lblRetest: "تست مجدد",
      allGroup: "همه",
      addConfig: "+ افزودن کانفیگ",
      pingAll: "تست پینگ هسته",
      stopPing: "توقف تست",
      sortByPing: "مرتب‌سازی پینگ",
      multiSelect: "انتخاب چندتایی",
      manageGroups: "گروه‌ها",
      searchPlaceholder: "جستجو بر اساس نام، آدرس یا پروتکل...",
      selectAll: "انتخاب همه",
      clearSel: "لغو انتخاب",
      copyLinks: "کپی لینک‌ها",
      transferGroup: "انتقال / افزودن به گروه",
      deleteSelected: "حذف انتخاب‌شده‌ها",
      pingSelected: "تست پینگ",
      emptyConfigs: "هنوز کانفیگی در این بخش وجود ندارد.",
      importClipboard: "افزودن از کلیپ‌بورد",
      importQrScan: "اسکن QR با دوربین",
      importFile: "وارد کردن از فایل / تصویر QR",
      manualPasteTab: "چسباندن لینک / JSON",
      manualFormTab: "ساخت فرم دستی",
      targetGroup: "گروه مقصد",
      pasteHint: "لینک‌های vless / vmess / trojan / ss / hy2 / wireguard یا Base64 چندخطی یا JSON کامل را وارد کنید:",
      saveBtn: "ذخیره",
      cancelBtn: "لغو",
      confirmDelete: "حذف قطعی",
      closeBtn: "بستن",
      editConfig: "ویرایش کانفیگ",
      qrVerifiedBadge: "تأییدشده با رمزگشای واقعی QRCodeDecoder",
      addSubBtn: "+ افزودن اشتراک",
      updateAllSubs: "به‌روزرسانی همه",
      emptySubs: "هنوز اشتراکی ثبت نشده است.",
      subName: "نام اشتراک",
      subUrl: "لینک اشتراک (HTTPS/HTTP)",
      subFilter: "فیلتر نام سرور (اختیاری - Regex)",
      subAutoUpdate: "به‌روزرسانی خودکار",
      subFetchNow: "دریافت کانفیگ‌ها بلافاصله پس از ذخیره",
      viewSubConfigs: "مشاهده کانفیگ‌ها",
      updateSingleSub: "به‌روزرسانی",
      copySubUrl: "کپی لینک",
      renameBtn: "تغییر نام",
      deleteBtn: "حذف",
      moveModeMove: "انتقال (حذف از گروه فعلی و انتقال به گروه مقصد)",
      moveModeCopy: "کپی عضویت (حفظ در گروه فعلی و افزودن به گروه مقصد)",
      newGroupName: "نام گروه جدید",
      createGroupBtn: "+ ساخت گروه",
      secDns: "۱. تنظیمات DNS",
      secDnsDesc: "DNS راه دور، داخلی ایران، FakeDNS و LocalDNS",
      secMtu: "۲. تنظیمات MTU",
      secMtuDesc: "اندازه بسته شبکه تونل VPN",
      secMux: "۳. تنظیمات Mux",
      secMuxDesc: "ادغام نشست‌های TCP و XUDP",
      secFragment: "۴. تنظیمات Fragment",
      secFragmentDesc: "تکه‌تکه‌سازی TLS Hello برای عبور از فیلترینگ",
      secObs: "۵. Observatory و تست تأخیر",
      secObsDesc: "آدرس تست پینگ واقعی و پایش پایداری",
      secPorts: "۶. پورت‌ها",
      secPortsDesc: "پورت SOCKS، پورت DNS محلی و اشتراک شبکه",
      secLogs: "۷. سطح لاگ و مشاهده لاگ‌ها",
      secLogsDesc: "تنظیم Log Level هسته Xray و مشاهده زنده لاگ",
      secNet: "۸. تنظیمات شبکه",
      secNetDesc: "Sniffing، IPv6، HevSocks5Tunnel و دامنه",
      secPerApp: "۹. پراکسی برنامه‌ها (Per-App Proxy)",
      secPerAppDesc: "انتخاب یا استثنا کردن برنامه‌های گوشی",
      secRouting: "۱۰. مسیریابی (Routing)",
      secRoutingDesc: "حالت ایران (WHITE_IRAN)، سراسری و قوانین سفارشی",
      secGeo: "۱۱. مدیریت فایل‌های Geo",
      secGeoDesc: "به‌روزرسانی و وارد کردن geoip.dat و geosite.dat",
      secBackup: "۱۲. پشتیبان‌گیری و بازیابی",
      secBackupDesc: "خروجی ZIP کامل تنظیمات و کانفیگ‌ها و بازیابی",
      secLang: "۱۳. زبان برنامه (Language)",
      secLangDesc: "تغییر زنده فارسی (راست‌چین) و انگلیسی (چپ‌چین)",
      secTheme: "۱۴. تم ظاهری (Theme)",
      secThemeDesc: "تم تاریک (Obsidian) و تم روشن (Royal White)",
      secLite: "۱۵. حالت سبک (Lite Mode)",
      secLiteDesc: "حذف کامل افکت‌ها برای گوشی‌های ضعیف",
      secAbout: "۱۶. درباره برنامه",
      secAboutDesc: "BLU VPN ساخته BLU Team مبتنی بر هسته Xray",
      unknown: "unknown"
    },
    en: {
      navHome: "Home",
      navConfigs: "Configs",
      navSubs: "Subscriptions",
      navSettings: "Settings",
      modeAuto: "Auto",
      modeSub: "Subscription",
      modeManual: "Manual",
      btnConnect: "Connect",
      btnDisconnect: "Disconnect",
      btnCancelConnect: "Cancel Connection",
      stDisconnected: "Disconnected",
      stProbing: "Core Real-Ping Probe...",
      stConnecting: "Connecting...",
      stVerifying: "Verifying Tunnel...",
      stConnected: "Connected & Locked",
      stDisconnecting: "Disconnecting...",
      lblDownSpeed: "Download Speed",
      lblUpSpeed: "Upload Speed",
      lblTunnelPing: "Real Tunnel Ping",
      lblExitNode: "Exit IP & Country",
      lblActiveConfig: "Active Config",
      lblNoConfigSelected: "No config selected",
      lblLockedUntilDisconnect: "Locked onto chosen server until disconnect",
      lblSelectGroupForMode: "Target group for smart connect:",
      lblPickConfig: "Pick Server",
      lblRetest: "Re-test",
      allGroup: "All",
      addConfig: "+ Add Config",
      pingAll: "Core Real Ping",
      stopPing: "Stop Ping",
      sortByPing: "Sort by Ping",
      multiSelect: "Multi-Select",
      manageGroups: "Groups",
      searchPlaceholder: "Search by name, server host, or protocol...",
      selectAll: "Select All",
      clearSel: "Clear",
      copyLinks: "Copy Links",
      transferGroup: "Move / Copy Group",
      deleteSelected: "Delete Selected",
      pingSelected: "Ping Selected",
      emptyConfigs: "No configurations in this view yet.",
      importClipboard: "Import from Clipboard",
      importQrScan: "Scan QR via Camera",
      importFile: "Import File / QR Image",
      manualPasteTab: "Paste URIs / JSON",
      manualFormTab: "Manual Server Form",
      targetGroup: "Target Group",
      pasteHint: "Paste multi-line vless / vmess / trojan / ss / hy2 / wireguard links, Base64, or full JSON:",
      saveBtn: "Save",
      cancelBtn: "Cancel",
      confirmDelete: "Delete Permanently",
      closeBtn: "Close",
      editConfig: "Edit Configuration",
      qrVerifiedBadge: "Verified via real QRCodeDecoder",
      addSubBtn: "+ Add Subscription",
      updateAllSubs: "Update All",
      emptySubs: "No subscriptions added yet.",
      subName: "Subscription Name",
      subUrl: "Subscription URL (HTTPS/HTTP)",
      subFilter: "Remarks Regex Filter (Optional)",
      subAutoUpdate: "Enable Auto Update",
      subFetchNow: "Fetch configs immediately after saving",
      viewSubConfigs: "View Configs",
      updateSingleSub: "Update",
      copySubUrl: "Copy URL",
      renameBtn: "Rename",
      deleteBtn: "Delete",
      moveModeMove: "Move (remove from current group and place in target group)",
      moveModeCopy: "Copy Membership (keep in current group and add to target group)",
      newGroupName: "New group name",
      createGroupBtn: "+ Create Group",
      secDns: "1. DNS Settings",
      secDnsDesc: "Remote DNS, Domestic DNS, FakeDNS & LocalDNS",
      secMtu: "2. MTU Settings",
      secMtuDesc: "VPN interface packet MTU size",
      secMux: "3. Mux Settings",
      secMuxDesc: "TCP & XUDP connection multiplexing",
      secFragment: "4. TLS Fragment",
      secFragmentDesc: "Split TLS Hello packets against DPI censorship",
      secObs: "5. Observatory & Delay Test",
      secObsDesc: "Real-ping probe URL & health intervals",
      secPorts: "6. Local Ports",
      secPortsDesc: "SOCKS port, Local DNS port & LAN sharing",
      secLogs: "7. Log Level & Live Logs",
      secLogsDesc: "Xray-core log verbosity & diagnostic viewer",
      secNet: "8. Network Settings",
      secNetDesc: "Sniffing, IPv6, HevSocks5Tunnel & domain resolve",
      secPerApp: "9. Per-App Proxy",
      secPerAppDesc: "Proxy or bypass selected Android apps",
      secRouting: "10. Routing & Rulesets",
      secRoutingDesc: "Iran (WHITE_IRAN), Global, Blacklist & custom rules",
      secGeo: "11. Geo Asset Management",
      secGeoDesc: "Update or import geoip.dat & geosite.dat",
      secBackup: "12. Backup & Restore",
      secBackupDesc: "Full MMKV ZIP backup export & restore",
      secLang: "13. Language",
      secLangDesc: "Live switch between Persian (RTL) & English (LTR)",
      secTheme: "14. Appearance Theme",
      secThemeDesc: "Dark (Obsidian Navy) & Light (Royal White)",
      secLite: "15. Lite Mode",
      secLiteDesc: "Zero-animation ultra-light rendering for budget phones",
      secAbout: "16. About BLU VPN",
      secAboutDesc: "BLU VPN by BLU Team powered by Xray-core",
      unknown: "unknown"
    }
  };

  /* ------------------------------------------------------------------------
     Formatting Helpers
     ------------------------------------------------------------------------ */
  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n <= 0) return "0 B";
    var units = ["B", "KB", "MB", "GB", "TB"];
    var idx = 0;
    while (n >= 1024 && idx < units.length - 1) {
      n /= 1024;
      idx++;
    }
    return (idx === 0 ? String(Math.round(n)) : n.toFixed(idx >= 3 ? 2 : 1)) + " " + units[idx];
  }

  function formatSpeed(bps) {
    return formatBytes(bps) + "/s";
  }

  function formatDuration(sinceMs, nowMs) {
    if (!sinceMs || sinceMs <= 0 || nowMs < sinceMs) return "00:00:00";
    var totalSec = Math.floor((nowMs - sinceMs) / 1000);
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.floor((totalSec % 3600) / 60);
    var secs = totalSec % 60;
    function pad(v) { return v < 10 ? "0" + v : String(v); }
    return pad(hrs) + ":" + pad(mins) + ":" + pad(secs);
  }

  function formatPingBadge(delayMillis) {
    if (delayMillis === null || delayMillis === undefined || delayMillis === 0) {
      return { text: "—", cls: "ping-badge ping-none" };
    }
    var n = Number(delayMillis);
    if (n < 0) {
      return { text: "timeout", cls: "ping-badge ping-fail" };
    }
    if (n <= 350) {
      return { text: n + " ms", cls: "ping-badge ping-good" };
    }
    return { text: n + " ms", cls: "ping-badge ping-mid" };
  }

  function extractHostLabel(url) {
    try {
      var u = new URL(url);
      return u.host;
    } catch (_e) {
      return url || "";
    }
  }

  function formatDateShort(ts, lang) {
    if (!ts || ts <= 0) return lang === "fa" ? "به‌روزرسانی نشده" : "Never";
    try {
      return new Date(ts).toLocaleString(lang === "fa" ? "fa-IR" : "en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (_e) {
      return new Date(ts).toISOString().slice(0, 16).replace("T", " ");
    }
  }

  /* Simple crisp inline SVG icons (zero external font/icon dependencies) */
  function SvgIcon(props) {
    return h(
      "svg",
      {
        className: props.className || "nav-icon",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: props.strokeWidth || "2",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        width: props.size || 20,
        height: props.size || 20
      },
      props.children
    );
  }

  function IconShield(p) {
    return h(SvgIcon, p, h("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }));
  }
  function IconPower(p) {
    return h(SvgIcon, p, h("path", { d: "M18.36 6.64a9 9 0 1 1-12.73 0" }), h("line", { x1: "12", y1: "2", x2: "12", y2: "12" }));
  }
  function IconList(p) {
    return h(SvgIcon, p, h("line", { x1: "8", y1: "6", x2: "21", y2: "6" }), h("line", { x1: "8", y1: "12", x2: "21", y2: "12" }), h("line", { x1: "8", y1: "18", x2: "21", y2: "18" }), h("circle", { cx: "4", cy: "6", r: "1" }), h("circle", { cx: "4", cy: "12", r: "1" }), h("circle", { cx: "4", cy: "18", r: "1" }));
  }
  function IconRss(p) {
    return h(SvgIcon, p, h("path", { d: "M4 11a9 9 0 0 1 9 9" }), h("path", { d: "M4 4a16 16 0 0 1 16 16" }), h("circle", { cx: "5", cy: "19", r: "1" }));
  }
  function IconGear(p) {
    return h(SvgIcon, p, h("circle", { cx: "12", cy: "12", r: "3" }), h("path", { d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" }));
  }

  function SwitchToggle(props) {
    return h(
      "button",
      {
        type: "button",
        className: "switch-btn" + (props.checked ? " on" : ""),
        onClick: function () { props.onChange(!props.checked); },
        "aria-pressed": !!props.checked
      },
      h("span", { className: "switch-knob" })
    );
  }

  /* ------------------------------------------------------------------------
     Main Application Component
     ------------------------------------------------------------------------ */
  function App() {
    var _tab = useState("home");
    var activeTab = _tab[0], setActiveTab = _tab[1];

    var _lang = useState("fa");
    var lang = _lang[0], setLang = _lang[1];

    var _theme = useState("dark");
    var theme = _theme[0], setTheme = _theme[1];

    var _lite = useState(false);
    var liteMode = _lite[0], setLiteMode = _lite[1];

    var _status = useState(function () { return browserFallback("getStatus"); });
    var status = _status[0], setStatus = _status[1];

    var _traffic = useState({ upBps: 0, downBps: 0, sessionUpBytes: 0, sessionDownBytes: 0 });
    var traffic = _traffic[0], setTraffic = _traffic[1];

    var _nowMs = useState(function () { return Date.now(); });
    var nowMs = _nowMs[0], setNowMs = _nowMs[1];

    var _docHidden = useState(false);
    var docHidden = _docHidden[0], setDocHidden = _docHidden[1];

    // Configs tab state
    var _viewGroup = useState("all");
    var viewGroup = _viewGroup[0], setViewGroup = _viewGroup[1];

    var _configs = useState([]);
    var configs = _configs[0], setConfigs = _configs[1];

    var _search = useState("");
    var searchQuery = _search[0], setSearchQuery = _search[1];

    var _multiMode = useState(false);
    var multiMode = _multiMode[0], setMultiMode = _multiMode[1];

    var _selectedSet = useState({});
    var selectedMap = _selectedSet[0], setSelectedMap = _selectedSet[1];

    var _pingProgress = useState("");
    var pingProgress = _pingProgress[0], setPingProgress = _pingProgress[1];

    var _pinging = useState(false);
    var pinging = _pinging[0], setPinging = _pinging[1];

    // Settings & Modal state
    var _settings = useState(function () { return browserFallback("getSettings"); });
    var settings = _settings[0], setSettings = _settings[1];

    var _modal = useState(null); // { type, data }
    var modal = _modal[0], setModal = _modal[1];

    var _toast = useState("");
    var toast = _toast[0], setToast = _toast[1];
    var toastTimerRef = useRef(null);

    var t = I18N[lang] || I18N.fa;

    var showToast = useCallback(function (msg) {
      if (!msg) return;
      setToast(String(msg));
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(function () {
        setToast("");
      }, 2900);
    }, []);

    /* Apply document direction, theme, and Lite Mode */
    useEffect(function () {
      var docEl = document.documentElement;
      docEl.setAttribute("dir", lang === "fa" ? "rtl" : "ltr");
      docEl.setAttribute("lang", lang);
      docEl.setAttribute("data-theme", theme);
      if (liteMode) {
        docEl.classList.add("lite-mode");
      } else {
        docEl.classList.remove("lite-mode");
      }
    }, [lang, theme, liteMode]);

    /* Hardware Back handler for Android WebView */
    useEffect(function () {
      window.__bluBack = function () {
        if (modal) {
          setModal(null);
          return true;
        }
        if (multiMode) {
          setMultiMode(false);
          setSelectedMap({});
          return true;
        }
        if (activeTab !== "home") {
          setActiveTab("home");
          return true;
        }
        return false;
      };
    }, [modal, multiMode, activeTab]);

    /* Track page visibility so polling stops when screen/app is hidden */
    useEffect(function () {
      function onVis() {
        setDocHidden(!!document.hidden);
      }
      document.addEventListener("visibilitychange", onVis);
      return function () { document.removeEventListener("visibilitychange", onVis); };
    }, []);

    var refreshConfigs = useCallback(function (grp) {
      var target = grp !== undefined ? grp : viewGroup;
      return callBridge("listConfigs", { groupId: target }).then(function (res) {
        if (res && Array.isArray(res.items)) {
          setConfigs(res.items);
        }
        if (res && res.groupsState) {
          setStatus(function (prev) {
            return Object.assign({}, prev, {
              selectedGuid: res.selectedGuid !== undefined ? res.selectedGuid : prev.selectedGuid,
              groupsState: res.groupsState
            });
          });
        }
      }).catch(function () {});
    }, [viewGroup]);

    var refreshAllInitial = useCallback(function () {
      callBridge("getStatus").then(function (st) {
        if (!st) return;
        setStatus(st);
        setPinging(!!st.isBatchPinging);
        if (st.uiPrefs) {
          if (st.uiPrefs.lang) setLang(st.uiPrefs.lang);
          if (st.uiPrefs.theme) setTheme(st.uiPrefs.theme);
          setLiteMode(!!st.uiPrefs.liteMode);
        }
        var initialGrp = (st.groupsState && st.groupsState.activeViewGroup) || "all";
        setViewGroup(initialGrp);
        refreshConfigs(initialGrp);
      }).catch(function () {});

      callBridge("getSettings").then(function (cfg) {
        if (cfg && cfg.remoteDns) setSettings(cfg);
      }).catch(function () {});
    }, [refreshConfigs]);

    useEffect(function () {
      refreshAllInitial();
    }, [refreshAllInitial]);

    /* Subscribe to native broadcast events */
    useEffect(function () {
      var unsubStatus = onNativeEvent("status", function (st) {
        setStatus(st);
        if (typeof st.isBatchPinging === "boolean") {
          setPinging(st.isBatchPinging);
        }
      });

      var unsubPingRes = onNativeEvent("pingResult", function (ev) {
        if (!ev || !ev.guid) return;
        setConfigs(function (prev) {
          var changed = false;
          var next = prev.map(function (item) {
            if (item.guid === ev.guid) {
              changed = true;
              return Object.assign({}, item, { delayMillis: ev.delayMillis });
            }
            return item;
          });
          return changed ? next : prev;
        });
      });

      var unsubPingProg = onNativeEvent("pingProgress", function (ev) {
        if (ev && ev.progress) {
          setPinging(true);
          setPingProgress(ev.progress);
        }
      });

      var unsubPingFin = onNativeEvent("pingFinish", function () {
        setPinging(false);
        setPingProgress("");
      });

      var unsubPingCan = onNativeEvent("pingCancelled", function () {
        setPinging(false);
        setPingProgress("");
      });

      return function () {
        unsubStatus();
        unsubPingRes();
        unsubPingProg();
        unsubPingFin();
        unsubPingCan();
      };
    }, []);

    /* Requirement 5: Poll live speed & timer ONLY when VPN is connected AND Home is visible! */
    useEffect(function () {
      if (!status.running || activeTab !== "home" || docHidden) {
        if (!status.running) {
          setTraffic({ upBps: 0, downBps: 0, sessionUpBytes: 0, sessionDownBytes: 0 });
        }
        return;
      }
      setNowMs(Date.now());
      callBridge("getTrafficStats").then(function (tr) {
        if (tr) setTraffic(tr);
      }).catch(function () {});

      var intervalId = setInterval(function () {
        setNowMs(Date.now());
        callBridge("getTrafficStats").then(function (tr) {
          if (tr) setTraffic(tr);
        }).catch(function () {});
      }, 1200);

      return function () { clearInterval(intervalId); };
    }, [status.running, activeTab, docHidden]);

    /* Quick UI preference togglers */
    function updateUiPref(patch) {
      if (patch.lang) setLang(patch.lang);
      if (patch.theme) setTheme(patch.theme);
      if (typeof patch.liteMode === "boolean") setLiteMode(patch.liteMode);
      callBridge("setUiStyle", patch).then(function (updated) {
        if (updated && updated.remoteDns) setSettings(updated);
      }).catch(function () {});
    }

    /* Filtered configs in current group */
    var filteredConfigs = useMemo(function () {
      var q = searchQuery.trim().toLowerCase();
      if (!q) return configs;
      return configs.filter(function (c) {
        return (
          (c.remarks && c.remarks.toLowerCase().indexOf(q) >= 0) ||
          (c.server && c.server.toLowerCase().indexOf(q) >= 0) ||
          (c.protocol && c.protocol.toLowerCase().indexOf(q) >= 0) ||
          (Array.isArray(c.groupNames) && c.groupNames.join(" ").toLowerCase().indexOf(q) >= 0)
        );
      });
    }, [configs, searchQuery]);

    var selectedGuidsList = useMemo(function () {
      return Object.keys(selectedMap).filter(function (k) { return !!selectedMap[k]; });
    }, [selectedMap]);

    var groupsList = (status.groupsState && status.groupsState.groups) || [];
    var subscriptionsList = (status.groupsState && status.groupsState.subscriptions) || [];

    /* Connection actions */
    function handleConnectClick() {
      callBridge("connectVpn", {
        mode: status.mode || "auto",
        groupId: status.targetGroupId || "default",
        guid: status.selectedGuid || ""
      }).catch(function (err) {
        showToast(err.message);
      });
    }

    function handleCancelConnect() {
      callBridge("cancelConnect").then(function () {
        showToast(lang === "fa" ? "تلاش اتصال لغو شد" : "Connection cancelled");
      }).catch(function () {});
    }

    function handleDisconnect() {
      callBridge("disconnectVpn").catch(function () {});
    }

    function handleModeChange(nextMode) {
      setStatus(function (prev) { return Object.assign({}, prev, { mode: nextMode }); });
      callBridge("setConnectPrefs", { mode: nextMode }).catch(function () {});
    }

    function handleTargetGroupForMode(gid) {
      setStatus(function (prev) { return Object.assign({}, prev, { targetGroupId: gid }); });
      callBridge("setConnectPrefs", { groupId: gid }).catch(function () {});
    }

    function switchViewGroup(gid) {
      setViewGroup(gid);
      setSelectedMap({});
      refreshConfigs(gid);
    }

    /* ----------------------------------------------------------------------
       Render Home Tab (Section 8 & 9)
       ---------------------------------------------------------------------- */
    function renderHomeTab() {
      var st = status.state || "disconnected";
      var isConnected = st === "connected" || !!status.running;
      var isBusy = !isConnected && (st === "probing" || st === "connecting" || st === "verifying" || st === "disconnecting");

      var statusText = t.stDisconnected;
      if (isConnected) statusText = t.stConnected;
      else if (st === "probing") statusText = t.stProbing + (status.probingText ? " (" + status.probingText + ")" : "");
      else if (st === "connecting") statusText = t.stConnecting;
      else if (st === "verifying") statusText = t.stVerifying;
      else if (st === "disconnecting") statusText = t.stDisconnecting;

      var activeSrv = status.activeServer;
      var realPingText = status.tunnelPingMs && status.tunnelPingMs > 0
        ? (status.tunnelPingMs + " ms")
        : (activeSrv && activeSrv.pingMs > 0 ? activeSrv.pingMs + " ms" : t.unknown);

      var exitIpVal = isConnected ? (status.exitIp || t.unknown) : t.unknown;
      var exitCountryVal = isConnected ? (status.exitCountry || t.unknown) : t.unknown;

      return h(
        "div",
        { className: "tab-container" },

        /* 3-Mode Smart Connection Selector */
        h(
          "div",
          { className: "mode-switcher" },
          ["auto", "subscription", "manual"].map(function (m) {
            var label = m === "auto" ? t.modeAuto : (m === "subscription" ? t.modeSub : t.modeManual);
            return h(
              "button",
              {
                key: m,
                type: "button",
                className: "mode-btn" + (status.mode === m ? " active" : ""),
                onClick: function () { handleModeChange(m); }
              },
              label
            );
          })
        ),

        /* Group chooser when in Subscription mode */
        status.mode === "subscription" && h(
          "div",
          { className: "stat-card" },
          h("div", { className: "stat-label" }, t.lblSelectGroupForMode),
          h(
            "div",
            { className: "group-strip", style: { marginTop: "4px" } },
            groupsList.map(function (g) {
              var active = (status.targetGroupId || "default") === g.id;
              return h(
                "button",
                {
                  key: g.id,
                  type: "button",
                  className: "btn-group-chip" + (active ? " active" : ""),
                  onClick: function () { handleTargetGroupForMode(g.id); }
                },
                h("span", null, g.remarks),
                h("span", { className: "chip-count" }, g.count)
              );
            })
          )
        ),

        /* Hero Connect / Cancel / Disconnect Card */
        h(
          "div",
          { className: "hero-connect-wrap" },
          h(
            "div",
            { className: "status-pill" + (isConnected ? " connected" : (isBusy ? " busy" : "")) },
            h("span", { className: "status-dot" }),
            h("span", null, statusText)
          ),

          h(
            "div",
            { className: "hero-orb-ring" + (isConnected ? " is-connected" : (isBusy ? " is-busy" : "")) },
            isConnected
              ? h(
                  "button",
                  { type: "button", className: "btn-disconnect-orb", onClick: handleDisconnect },
                  h(IconShield, { size: 36, strokeWidth: "2.2" }),
                  h("span", null, t.btnDisconnect)
                )
              : isBusy
              ? h(
                  "button",
                  { type: "button", className: "hero-busy-orb", onClick: handleCancelConnect },
                  h(IconPower, { size: 32, strokeWidth: "2.2" }),
                  h("span", null, status.probingText || "...")
                )
              : h(
                  "button",
                  { type: "button", className: "btn-connect-orb", onClick: handleConnectClick },
                  h(IconPower, { size: 36, strokeWidth: "2.3" }),
                  h("span", null, t.btnConnect)
                )
          ),

          isConnected && h(
            "div",
            { className: "timer-readout ltr-mono" },
            formatDuration(status.connectedSinceMs, nowMs)
          ),

          /* Distinct Action Bar beneath Orb for unmistakable Disconnect vs Cancel */
          isBusy && h(
            "button",
            { type: "button", className: "btn-cancel-connect", onClick: handleCancelConnect },
            "✕ ",
            t.btnCancelConnect
          ),

          isConnected && h(
            "button",
            { type: "button", className: "btn-disconnect-bar", onClick: handleDisconnect },
            t.btnDisconnect
          )
        ),

        /* Real Error Banner */
        status.lastError ? h("div", { className: "error-banner" }, status.lastError) : null,

        /* Active / Selected Config Card */
        h(
          "div",
          { className: "active-server-banner" },
          h(
            "div",
            { style: { minWidth: 0, flex: 1 } },
            h("div", { className: "stat-label" }, t.lblActiveConfig),
            activeSrv
              ? h(
                  React.Fragment,
                  null,
                  h("div", { className: "config-title", style: { marginTop: "2px" } }, activeSrv.remarks),
                  h(
                    "div",
                    { className: "config-meta" },
                    h("span", { className: "badge proto" }, activeSrv.protocol),
                    activeSrv.network ? h("span", { className: "badge" }, activeSrv.network) : null,
                    activeSrv.security ? h("span", { className: "badge" }, activeSrv.security) : null,
                    isConnected ? h("span", { className: "badge", style: { color: "var(--connected-green)" } }, "● " + t.lblLockedUntilDisconnect) : null
                  )
                )
              : h("div", { className: "stat-sub", style: { marginTop: "4px" } }, t.lblNoConfigSelected)
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn-tool",
              onClick: function () { setActiveTab("configs"); }
            },
            t.lblPickConfig
          )
        ),

        /* Real Telemetry 2x2 Grid (Strictly real data or "unknown") */
        h(
          "div",
          { className: "telemetry-grid" },
          h(
            "div",
            { className: "stat-card" },
            h("div", { className: "stat-label" }, t.lblDownSpeed),
            h("div", { className: "stat-value ltr-mono" }, isConnected ? formatSpeed(traffic.downBps) : "0 B/s"),
            h("div", { className: "stat-sub ltr-mono" }, isConnected ? ("Σ " + formatBytes(traffic.sessionDownBytes)) : "—")
          ),
          h(
            "div",
            { className: "stat-card" },
            h("div", { className: "stat-label" }, t.lblUpSpeed),
            h("div", { className: "stat-value ltr-mono" }, isConnected ? formatSpeed(traffic.upBps) : "0 B/s"),
            h("div", { className: "stat-sub ltr-mono" }, isConnected ? ("Σ " + formatBytes(traffic.sessionUpBytes)) : "—")
          ),
          h(
            "div",
            { className: "stat-card" },
            h(
              "div",
              { className: "stat-label" },
              h("span", null, t.lblTunnelPing),
              isConnected && h(
                "button",
                {
                  type: "button",
                  className: "btn-tool",
                  style: { padding: "2px 7px", fontSize: "10.5px" },
                  onClick: function () {
                    callBridge("measureActiveTunnel").then(function () {
                      showToast(lang === "fa" ? "در حال اندازه‌گیری پینگ تونل..." : "Measuring tunnel ping...");
                    }).catch(function () {});
                  }
                },
                t.lblRetest
              )
            ),
            h("div", { className: "stat-value ltr-mono" }, realPingText),
            h("div", { className: "stat-sub" }, isConnected ? "Xray-core" : t.unknown)
          ),
          h(
            "div",
            { className: "stat-card" },
            h("div", { className: "stat-label" }, t.lblExitNode),
            h("div", { className: "stat-value ltr-mono" }, exitIpVal),
            h("div", { className: "stat-sub" }, exitCountryVal)
          )
        )
      );
    }

    /* ----------------------------------------------------------------------
       Render Configs Tab (Section 6 & 10)
       ---------------------------------------------------------------------- */
    function toggleSelectGuid(guid) {
      setSelectedMap(function (prev) {
        var next = Object.assign({}, prev);
        if (next[guid]) delete next[guid];
        else next[guid] = true;
        return next;
      });
    }

    function handleSingleSelectServer(guid) {
      callBridge("selectConfig", { guid: guid }).then(function () {
        setConfigs(function (prev) {
          return prev.map(function (c) {
            return Object.assign({}, c, { selected: c.guid === guid });
          });
        });
      }).catch(function (err) { showToast(err.message); });
    }

    function handleQuickManualConnect(guid) {
      callBridge("connectVpn", {
        mode: "manual",
        groupId: viewGroup === "all" ? "default" : viewGroup,
        guid: guid
      }).then(function () {
        setActiveTab("home");
      }).catch(function (err) { showToast(err.message); });
    }

    function renderConfigsTab() {
      var allCount = (status.groupsState && status.groupsState.allCount) || 0;

      return h(
        "div",
        { className: "tab-container" },

        /* Top Action Buttons */
        h(
          "div",
          { className: "toolbar-wrap" },
          h(
            "button",
            {
              type: "button",
              className: "btn-add",
              onClick: function () {
                setModal({
                  type: "addConfig",
                  data: { groupId: viewGroup === "all" ? "default" : viewGroup }
                });
              }
            },
            t.addConfig
          ),
          pinging
            ? h(
                "button",
                {
                  type: "button",
                  className: "btn-cancel-connect",
                  style: { width: "auto", padding: "7px 12px" },
                  onClick: function () { callBridge("cancelPing").catch(function () {}); }
                },
                t.stopPing + (pingProgress ? " (" + pingProgress + ")" : "")
              )
            : h(
                "button",
                {
                  type: "button",
                  className: "btn-refresh",
                  onClick: function () {
                    callBridge("pingConfigs", { groupId: viewGroup }).then(function (r) {
                      if (!r || !r.count) {
                        showToast(lang === "fa" ? "کانفیگی برای تست وجود ندارد" : "No configs to ping");
                      }
                    }).catch(function (err) { showToast(err.message); });
                  }
                },
                "⚡ " + t.pingAll
              ),
          h(
            "button",
            {
              type: "button",
              className: "btn-tool",
              onClick: function () {
                callBridge("sortByPing", { groupId: viewGroup }).then(function () {
                  refreshConfigs(viewGroup);
                  showToast(lang === "fa" ? "بر اساس پینگ واقعی مرتب شد" : "Sorted by real ping");
                }).catch(function () {});
              }
            },
            "⇅ " + t.sortByPing
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn-tool" + (multiMode ? " active" : ""),
              onClick: function () {
                setMultiMode(!multiMode);
                setSelectedMap({});
              }
            },
            "☑ " + t.multiSelect
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn-tool",
              onClick: function () { setModal({ type: "manageGroups" }); }
            },
            "📁 " + t.manageGroups
          )
        ),

        /* Group Selection Strip ("All" + "Default" + Custom Groups + Subscriptions) */
        h(
          "div",
          { className: "group-strip" },
          h(
            "button",
            {
              type: "button",
              className: "btn-group-chip" + (viewGroup === "all" ? " active" : ""),
              onClick: function () { switchViewGroup("all"); }
            },
            h("span", null, t.allGroup),
            h("span", { className: "chip-count" }, allCount)
          ),
          groupsList.map(function (g) {
            return h(
              "button",
              {
                key: g.id,
                type: "button",
                className: "btn-group-chip" + (viewGroup === g.id ? " active" : ""),
                onClick: function () { switchViewGroup(g.id); }
              },
              h("span", null, g.remarks),
              h("span", { className: "chip-count" }, g.count)
            );
          })
        ),

        /* Instant Search Input */
        h("input", {
          type: "search",
          className: "search-box",
          placeholder: t.searchPlaceholder,
          value: searchQuery,
          onChange: function (e) { setSearchQuery(e.target.value); }
        }),

        /* Multi-Select Batch Toolbar */
        multiMode && h(
          "div",
          { className: "batch-bar" },
          h(
            "div",
            { className: "toolbar-wrap" },
            h(
              "span",
              { style: { fontWeight: 800, fontSize: "12.5px" } },
              selectedGuidsList.length + " / " + filteredConfigs.length
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn-tool",
                onClick: function () {
                  var next = {};
                  filteredConfigs.forEach(function (c) { next[c.guid] = true; });
                  setSelectedMap(next);
                }
              },
              t.selectAll
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn-tool",
                onClick: function () { setSelectedMap({}); }
              },
              t.clearSel
            )
          ),
          h(
            "div",
            { className: "toolbar-wrap" },
            h(
              "button",
              {
                type: "button",
                className: "btn-refresh",
                disabled: selectedGuidsList.length === 0,
                onClick: function () {
                  callBridge("pingConfigs", { guids: selectedGuidsList, groupId: viewGroup }).catch(function () {});
                }
              },
              t.pingSelected
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn-tool",
                disabled: selectedGuidsList.length === 0,
                onClick: function () {
                  callBridge("copyConfigs", { guids: selectedGuidsList }).then(function (r) {
                    showToast((lang === "fa" ? "تعداد لینک کپی‌شده: " : "Copied links: ") + (r.copied || 0));
                  }).catch(function (err) { showToast(err.message); });
                }
              },
              t.copyLinks
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn-tool",
                disabled: selectedGuidsList.length === 0,
                onClick: function () {
                  setModal({
                    type: "transferConfigs",
                    data: { guids: selectedGuidsList, fromGroupId: viewGroup }
                  });
                }
              },
              t.transferGroup
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn-delete",
                disabled: selectedGuidsList.length === 0,
                onClick: function () {
                  setModal({
                    type: "confirmDeleteConfigs",
                    data: { guids: selectedGuidsList, fromGroupId: viewGroup }
                  });
                }
              },
              t.deleteSelected
            )
          )
        ),

        /* Config Cards List */
        filteredConfigs.length === 0
          ? h(
              "div",
              { className: "empty-state" },
              h("div", null, t.emptyConfigs),
              h(
                "button",
                {
                  type: "button",
                  className: "btn-add",
                  onClick: function () {
                    setModal({ type: "addConfig", data: { groupId: viewGroup === "all" ? "default" : viewGroup } });
                  }
                },
                t.addConfig
              )
            )
          : h(
              "div",
              { className: "config-list" },
              filteredConfigs.map(function (c) {
                var pb = formatPingBadge(c.delayMillis);
                var checked = !!selectedMap[c.guid];
                var gnames = Array.isArray(c.groupNames) ? c.groupNames : [];

                return h(
                  "div",
                  {
                    key: c.guid,
                    className: "config-card" + (c.selected ? " selected" : "")
                  },
                  h(
                    "div",
                    { className: "config-top" },
                    h(
                      "div",
                      {
                        className: "config-main",
                        onClick: function () {
                          if (multiMode) toggleSelectGuid(c.guid);
                          else handleSingleSelectServer(c.guid);
                        }
                      },
                      multiMode && h(
                        "span",
                        { className: "check-box" + (checked ? " checked" : "") },
                        checked ? "✓" : ""
                      ),
                      h(
                        "div",
                        { style: { minWidth: 0, flex: 1 } },
                        h("div", { className: "config-title" }, c.remarks),
                        h(
                          "div",
                          { className: "config-meta" },
                          h("span", { className: "badge proto" }, c.protocol),
                          c.server ? h("span", { className: "badge ltr-mono" }, c.server + (c.serverPort ? ":" + c.serverPort : "")) : null,
                          c.network ? h("span", { className: "badge" }, c.network) : null,
                          c.security ? h("span", { className: "badge" }, c.security) : null,
                          gnames.map(function (gn, idx) {
                            return h("span", { key: idx, className: "badge group-tag" }, gn);
                          })
                        )
                      )
                    ),
                    h("span", { className: pb.cls + " ltr-mono" }, pb.text)
                  ),

                  h(
                    "div",
                    { className: "config-actions" },
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn-tool",
                        title: t.btnConnect,
                        onClick: function () { handleQuickManualConnect(c.guid); }
                      },
                      "▶ " + t.btnConnect
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn-refresh",
                        style: { padding: "5px 9px", fontSize: "11.5px" },
                        onClick: function () {
                          callBridge("pingConfigs", { guids: [c.guid], groupId: viewGroup }).catch(function () {});
                        }
                      },
                      "⚡"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn-tool",
                        onClick: function () {
                          callBridge("generateConfigQr", { guid: c.guid }).then(function (qr) {
                            setModal({ type: "qrDisplay", data: Object.assign({ remarks: c.remarks }, qr) });
                          }).catch(function (err) { showToast(err.message); });
                        }
                      },
                      "QR"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn-tool",
                        onClick: function () {
                          callBridge("copyConfigs", { guids: [c.guid] }).then(function () {
                            showToast(lang === "fa" ? "لینک کانفیگ کپی شد" : "Config link copied");
                          }).catch(function (err) { showToast(err.message); });
                        }
                      },
                      lang === "fa" ? "کپی" : "Copy"
                    ),
                    c.protocol !== "CUSTOM" && h(
                      "button",
                      {
                        type: "button",
                        className: "btn-tool",
                        onClick: function () {
                          callBridge("getConfigDetail", { guid: c.guid }).then(function (detail) {
                            setModal({ type: "editConfigForm", data: detail });
                          }).catch(function (err) { showToast(err.message); });
                        }
                      },
                      lang === "fa" ? "ویرایش" : "Edit"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn-tool",
                        onClick: function () {
                          setModal({
                            type: "transferConfigs",
                            data: { guids: [c.guid], fromGroupId: viewGroup }
                          });
                        }
                      },
                      "⇄"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn-delete",
                        onClick: function () {
                          setModal({
                            type: "confirmDeleteConfigs",
                            data: { guids: [c.guid], fromGroupId: viewGroup }
                          });
                        }
                      },
                      t.deleteBtn
                    )
                  )
                );
              })
            )
      );
    }

    /* ----------------------------------------------------------------------
       Render Subscriptions Tab (Section 7 — Direct Kotlin HTTP, Zero CORS)
       ---------------------------------------------------------------------- */
    var _subBusyId = useState("");
    var subBusyId = _subBusyId[0], setSubBusyId = _subBusyId[1];

    function handleUpdateSub(subId) {
      setSubBusyId(subId);
      callBridge("updateSubscription", { id: subId }).then(function (res) {
        setSubBusyId("");
        refreshConfigs(viewGroup);
        showToast(
          (lang === "fa" ? "به‌روزرسانی انجام شد: " : "Updated configs: ") +
          (res && res.count !== undefined ? res.count : 0)
        );
      }).catch(function (err) {
        setSubBusyId("");
        showToast(err.message);
      });
    }

    function handleUpdateAllSubs() {
      setSubBusyId("__all__");
      callBridge("updateAllSubscriptions").then(function (res) {
        setSubBusyId("");
        refreshConfigs(viewGroup);
        showToast(
          (lang === "fa" ? "اشتراک‌های به‌روزشده: " : "Updated subscriptions: ") +
          (res.updatedSubscriptions || 0)
        );
      }).catch(function (err) {
        setSubBusyId("");
        showToast(err.message);
      });
    }

    function renderSubscriptionsTab() {
      return h(
        "div",
        { className: "tab-container" },
        h(
          "div",
          { className: "toolbar-wrap", style: { justifyContent: "space-between" } },
          h(
            "button",
            {
              type: "button",
              className: "btn-add",
              onClick: function () { setModal({ type: "addSubscription" }); }
            },
            t.addSubBtn
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn-refresh",
              disabled: subscriptionsList.length === 0 || subBusyId !== "",
              onClick: handleUpdateAllSubs
            },
            subBusyId === "__all__" ? "..." : ("↻ " + t.updateAllSubs)
          )
        ),

        subscriptionsList.length === 0
          ? h(
              "div",
              { className: "empty-state" },
              h("div", null, t.emptySubs),
              h(
                "button",
                {
                  type: "button",
                  className: "btn-add",
                  onClick: function () { setModal({ type: "addSubscription" }); }
                },
                t.addSubBtn
              )
            )
          : subscriptionsList.map(function (sub) {
              var usage = sub.usage;
              var usedBytes = usage ? ((Number(usage.upload) || 0) + (Number(usage.download) || 0)) : 0;
              var totalBytes = usage ? (Number(usage.total) || 0) : 0;
              var pct = totalBytes > 0 ? Math.min(100, Math.round((usedBytes / totalBytes) * 100)) : 0;

              return h(
                "div",
                { key: sub.id, className: "sub-card" },
                h(
                  "div",
                  { className: "config-top" },
                  h(
                    "div",
                    { style: { minWidth: 0, flex: 1 } },
                    h("div", { className: "config-title" }, sub.remarks),
                    h("div", { className: "stat-sub ltr-mono" }, extractHostLabel(sub.url)),
                    h(
                      "div",
                      { className: "config-meta", style: { marginTop: "6px" } },
                      h("span", { className: "badge proto" }, sub.count + (lang === "fa" ? " کانفیگ" : " configs")),
                      h("span", { className: "badge" }, formatDateShort(sub.lastUpdated, lang))
                    )
                  )
                ),

                usage && totalBytes > 0 && h(
                  "div",
                  { style: { display: "flex", flexDirection: "column", gap: "4px" } },
                  h(
                    "div",
                    { className: "stat-label ltr-mono" },
                    h("span", null, formatBytes(usedBytes) + " / " + formatBytes(totalBytes)),
                    h("span", null, pct + "%")
                  ),
                  h(
                    "div",
                    { className: "usage-bar-track" },
                    h("div", { className: "usage-bar-fill", style: { width: pct + "%" } })
                  )
                ),

                h(
                  "div",
                  { className: "config-actions" },
                  h(
                    "button",
                    {
                      type: "button",
                      className: "btn-refresh",
                      disabled: subBusyId !== "",
                      onClick: function () { handleUpdateSub(sub.id); }
                    },
                    subBusyId === sub.id ? "..." : ("↻ " + t.updateSingleSub)
                  ),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "btn-tool",
                      onClick: function () {
                        switchViewGroup(sub.id);
                        setActiveTab("configs");
                      }
                    },
                    t.viewSubConfigs
                  ),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "btn-tool",
                      onClick: function () {
                        callBridge("copySubscriptionUrl", { id: sub.id }).then(function () {
                          showToast(lang === "fa" ? "لینک اشتراک کپی شد" : "Subscription URL copied");
                        }).catch(function (err) { showToast(err.message); });
                      }
                    },
                    t.copySubUrl
                  ),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "btn-tool",
                      onClick: function () {
                        setModal({
                          type: "renameEntity",
                          data: { id: sub.id, currentName: sub.remarks, isSub: true }
                        });
                      }
                    },
                    t.renameBtn
                  ),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "btn-delete",
                      onClick: function () {
                        setModal({
                          type: "confirmDeleteSub",
                          data: { id: sub.id, remarks: sub.remarks }
                        });
                      }
                    },
                    t.deleteBtn
                  )
                )
              );
            })
      );
    }

    /* ----------------------------------------------------------------------
       Render Settings Tab — All 16 Complete Sections (Section 11 & 12)
       ---------------------------------------------------------------------- */
    function renderSettingsRow(numBadge, title, desc, valText, onClick) {
      return h(
        "button",
        {
          key: numBadge,
          type: "button",
          className: "btn-settings-row",
          onClick: onClick
        },
        h(
          "div",
          { className: "settings-row-left" },
          h("span", { className: "settings-icon-box ltr-mono" }, numBadge),
          h(
            "div",
            { style: { minWidth: 0 } },
            h("div", { className: "settings-row-title" }, title),
            h("div", { className: "settings-row-desc" }, desc)
          )
        ),
        h("span", { className: "settings-row-val ltr-mono" }, valText)
      );
    }

    function renderSettingsTab() {
      var s = settings || {};
      return h(
        "div",
        { className: "tab-container" },
        h(
          "div",
          { className: "settings-grid" },
          renderSettingsRow("01", t.secDns, t.secDnsDesc, s.remoteDns || "1.1.1.1", function () {
            setModal({ type: "settingsSec", data: { sec: "dns" } });
          }),
          renderSettingsRow("02", t.secMtu, t.secMtuDesc, (s.vpnMtu || "1500") + " B", function () {
            setModal({ type: "settingsSec", data: { sec: "mtu" } });
          }),
          renderSettingsRow("03", t.secMux, t.secMuxDesc, s.muxEnabled ? ("ON (" + s.muxConcurrency + ")") : "OFF", function () {
            setModal({ type: "settingsSec", data: { sec: "mux" } });
          }),
          renderSettingsRow("04", t.secFragment, t.secFragmentDesc, s.fragmentEnabled ? (s.fragmentPackets || "ON") : "OFF", function () {
            setModal({ type: "settingsSec", data: { sec: "fragment" } });
          }),
          renderSettingsRow("05", t.secObs, t.secObsDesc, "204 Probe", function () {
            setModal({ type: "settingsSec", data: { sec: "observatory" } });
          }),
          renderSettingsRow("06", t.secPorts, t.secPortsDesc, "SOCKS " + (s.socksPort || "10808"), function () {
            setModal({ type: "settingsSec", data: { sec: "ports" } });
          }),
          renderSettingsRow("07", t.secLogs, t.secLogsDesc, s.logLevel || "warning", function () {
            setModal({ type: "logsModal" });
          }),
          renderSettingsRow("08", t.secNet, t.secNetDesc, s.vpnMode || "VPN", function () {
            setModal({ type: "settingsSec", data: { sec: "network" } });
          }),
          renderSettingsRow("09", t.secPerApp, t.secPerAppDesc, s.perAppProxyEnabled ? ("ON (" + (s.perAppCount || 0) + ")") : "OFF", function () {
            setModal({ type: "perAppModal" });
          }),
          renderSettingsRow("10", t.secRouting, t.secRoutingDesc, s.routingPreset || "WHITE_IRAN", function () {
            setModal({ type: "routingModal" });
          }),
          renderSettingsRow("11", t.secGeo, t.secGeoDesc, "geoip / geosite", function () {
            setModal({ type: "geoModal" });
          }),
          renderSettingsRow("12", t.secBackup, t.secBackupDesc, "MMKV ZIP", function () {
            setModal({ type: "backupModal" });
          }),
          renderSettingsRow("13", t.secLang, t.secLangDesc, lang === "fa" ? "فارسی (RTL)" : "English (LTR)", function () {
            updateUiPref({ lang: lang === "fa" ? "en" : "fa" });
          }),
          renderSettingsRow("14", t.secTheme, t.secThemeDesc, theme === "dark" ? "Dark" : "Light", function () {
            updateUiPref({ theme: theme === "dark" ? "light" : "dark" });
          }),
          renderSettingsRow("15", t.secLite, t.secLiteDesc, liteMode ? "ON" : "OFF", function () {
            updateUiPref({ liteMode: !liteMode });
          }),
          renderSettingsRow("16", t.secAbout, t.secAboutDesc, "BLU Team", function () {
            setModal({ type: "aboutModal" });
          })
        )
      );
    }

    /* ----------------------------------------------------------------------
       Modals Renderer
       ---------------------------------------------------------------------- */
    function renderActiveModal() {
      if (!modal) return null;
      var type = modal.type;

      if (type === "addConfig") {
        return h(AddConfigModal, {
          lang: lang,
          t: t,
          groups: groupsList,
          defaultGroupId: (modal.data && modal.data.groupId) || "default",
          onClose: function () { setModal(null); },
          onImported: function (targetGid, msg) {
            setModal(null);
            refreshConfigs(viewGroup);
            if (msg) showToast(msg);
          },
          onOpenManualForm: function (gid) {
            setModal({
              type: "editConfigForm",
              data: {
                guid: "",
                groupId: gid || "default",
                configType: "VLESS",
                remarks: "",
                server: "",
                serverPort: "443",
                password: "",
                method: "auto",
                flow: "",
                network: "tcp",
                headerType: "none",
                host: "",
                path: "",
                serviceName: "",
                security: "tls",
                sni: "",
                alpn: "",
                fingerPrint: "chrome",
                insecure: false,
                publicKey: "",
                shortId: "",
                spiderX: ""
              }
            });
          },
          showToast: showToast
        });
      }

      if (type === "editConfigForm") {
        return h(ManualConfigFormModal, {
          lang: lang,
          t: t,
          groups: groupsList,
          initial: modal.data || {},
          onClose: function () { setModal(null); },
          onSaved: function (msg) {
            setModal(null);
            refreshConfigs(viewGroup);
            showToast(msg);
          },
          showToast: showToast
        });
      }

      if (type === "qrDisplay") {
        var qd = modal.data || {};
        return h(
          ModalShell,
          { title: qd.remarks || "QR Code", onClose: function () { setModal(null); } },
          h(
            "div",
            { className: "qr-preview-box" },
            qd.dataUrl ? h("img", { src: qd.dataUrl, alt: "Config QR" }) : null
          ),
          qd.verified && h(
            "div",
            { className: "badge", style: { alignSelf: "center", color: "var(--connected-green)" } },
            "✓ " + t.qrVerifiedBadge
          ),
          h("textarea", { className: "field-textarea ltr-mono", readOnly: true, value: qd.uri || "" }),
          h(
            "div",
            { className: "modal-actions" },
            h(
              "button",
              {
                type: "button",
                className: "btn-form-cancel",
                onClick: function () { setModal(null); }
              },
              t.closeBtn
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn-form-confirm",
                onClick: function () {
                  callBridge("copyConfigs", { guids: [qd.guid] }).then(function () {
                    showToast(lang === "fa" ? "لینک کپی شد" : "Link copied");
                  }).catch(function () {});
                }
              },
              lang === "fa" ? "کپی لینک" : "Copy Link"
            )
          )
        );
      }

      if (type === "confirmDeleteConfigs") {
        var delGuids = (modal.data && modal.data.guids) || [];
        var fromGrp = (modal.data && modal.data.fromGroupId) || "all";
        return h(
          ModalShell,
          { title: t.deleteBtn, onClose: function () { setModal(null); } },
          h(
            "div",
            null,
            lang === "fa"
              ? ("آیا از حذف " + delGuids.length + " کانفیگ مطمئن هستید؟ (اگر کانفیگی در گروه دیگری هم عضو باشد، عضویت سایر گروه‌ها حفظ می‌شود)")
              : ("Delete " + delGuids.length + " configuration(s)? (Membership in other groups is preserved unless deleting from All)")
          ),
          h(
            "div",
            { className: "modal-actions" },
            h("button", { type: "button", className: "btn-form-cancel", onClick: function () { setModal(null); } }, t.cancelBtn),
            h(
              "button",
              {
                type: "button",
                className: "btn-delete-solid",
                onClick: function () {
                  callBridge("deleteConfigs", { guids: delGuids, fromGroupId: fromGrp }).then(function () {
                    setModal(null);
                    setSelectedMap({});
                    setMultiMode(false);
                    refreshConfigs(viewGroup);
                    showToast(lang === "fa" ? "حذف انجام شد" : "Deleted");
                  }).catch(function (err) { showToast(err.message); });
                }
              },
              t.confirmDelete
            )
          )
        );
      }

      if (type === "transferConfigs") {
        return h(TransferGroupModal, {
          lang: lang,
          t: t,
          groups: groupsList,
          guids: (modal.data && modal.data.guids) || [],
          fromGroupId: (modal.data && modal.data.fromGroupId) || "all",
          onClose: function () { setModal(null); },
          onDone: function () {
            setModal(null);
            setSelectedMap({});
            setMultiMode(false);
            refreshConfigs(viewGroup);
            showToast(lang === "fa" ? "انتقال/عضویت گروه انجام شد" : "Group membership updated");
          },
          showToast: showToast
        });
      }

      if (type === "manageGroups") {
        return h(ManageGroupsModal, {
          lang: lang,
          t: t,
          groups: groupsList,
          onClose: function () { setModal(null); },
          onChanged: function () { refreshConfigs(viewGroup); },
          showToast: showToast
        });
      }

      if (type === "addSubscription") {
        return h(AddSubscriptionModal, {
          lang: lang,
          t: t,
          onClose: function () { setModal(null); },
          onSaved: function (msg) {
            setModal(null);
            refreshConfigs(viewGroup);
            showToast(msg);
          },
          showToast: showToast
        });
      }

      if (type === "renameEntity") {
        return h(RenameModal, {
          lang: lang,
          t: t,
          data: modal.data || {},
          onClose: function () { setModal(null); },
          onSaved: function () {
            setModal(null);
            refreshConfigs(viewGroup);
            showToast(lang === "fa" ? "نام جدید ذخیره شد" : "Renamed");
          },
          showToast: showToast
        });
      }

      if (type === "confirmDeleteSub") {
        var sd = modal.data || {};
        return h(
          ModalShell,
          { title: t.deleteBtn + " — " + (sd.remarks || ""), onClose: function () { setModal(null); } },
          h(
            "div",
            null,
            lang === "fa"
              ? "آیا این اشتراک حذف شود؟ کانفیگ‌های دستی گروه Default و کانفیگ‌های مشترک با سایر گروه‌ها حذف نخواهند شد."
              : "Delete this subscription? Manual configs in Default and configs shared with other groups will remain intact."
          ),
          h(
            "div",
            { className: "modal-actions" },
            h("button", { type: "button", className: "btn-form-cancel", onClick: function () { setModal(null); } }, t.cancelBtn),
            h(
              "button",
              {
                type: "button",
                className: "btn-delete-solid",
                onClick: function () {
                  callBridge("deleteSubscription", { id: sd.id }).then(function () {
                    setModal(null);
                    refreshConfigs(viewGroup);
                    showToast(lang === "fa" ? "اشتراک حذف شد" : "Subscription deleted");
                  }).catch(function (err) { showToast(err.message); });
                }
              },
              t.confirmDelete
            )
          )
        );
      }

      if (type === "settingsSec") {
        return h(CoreSettingsSectionModal, {
          lang: lang,
          t: t,
          sec: (modal.data && modal.data.sec) || "dns",
          settings: settings,
          onClose: function () { setModal(null); },
          onSaved: function (updated) {
            setSettings(updated);
            setModal(null);
            showToast(lang === "fa" ? "تنظیمات هسته ذخیره شد" : "Core settings saved");
          },
          showToast: showToast
        });
      }

      if (type === "perAppModal") {
        return h(PerAppProxyModal, {
          lang: lang,
          t: t,
          onClose: function () { setModal(null); },
          onSaved: function () {
            callBridge("getSettings").then(function (cfg) { if (cfg) setSettings(cfg); });
            setModal(null);
            showToast(lang === "fa" ? "پراکسی برنامه‌ها ذخیره شد" : "Per-App Proxy saved");
          },
          showToast: showToast
        });
      }

      if (type === "routingModal") {
        return h(RoutingModal, {
          lang: lang,
          t: t,
          settings: settings,
          onClose: function () { setModal(null); },
          onSettingsUpdated: function () {
            callBridge("getSettings").then(function (cfg) { if (cfg) setSettings(cfg); });
          },
          showToast: showToast
        });
      }

      if (type === "geoModal") {
        return h(GeoAssetsModal, {
          lang: lang,
          t: t,
          onClose: function () { setModal(null); },
          showToast: showToast
        });
      }

      if (type === "logsModal") {
        return h(LogsModal, {
          lang: lang,
          t: t,
          settings: settings,
          onSettingsSaved: function (u) { setSettings(u); },
          onClose: function () { setModal(null); },
          showToast: showToast
        });
      }

      if (type === "backupModal") {
        return h(BackupRestoreModal, {
          lang: lang,
          t: t,
          onClose: function () { setModal(null); },
          onRestored: function () {
            setModal(null);
            refreshAllInitial();
            showToast(lang === "fa" ? "بازیابی با موفقیت انجام شد" : "Backup restored successfully");
          },
          showToast: showToast
        });
      }

      if (type === "aboutModal") {
        var ab = (settings && settings.about) || {};
        return h(
          ModalShell,
          { title: t.secAbout, onClose: function () { setModal(null); } },
          h(
            "div",
            { className: "stat-card", style: { gap: "8px" } },
            h("div", { className: "brand-row" },
              h("span", { className: "brand-mark" }, "B"),
              h("div", { className: "brand-titles" },
                h("span", { className: "brand-name" }, ab.appName || "BLU VPN"),
                h("span", { className: "brand-sub" }, (lang === "fa" ? "سازنده: " : "Creator: ") + (ab.creator || "BLU Team"))
              )
            ),
            h("div", { className: "stat-sub ltr-mono" }, "Package: " + (ab.packageId || "com.bluvpn.app")),
            h("div", { className: "stat-sub ltr-mono" }, "Version: " + (ab.versionName || "2.4.4") + " (" + (ab.versionCode || 1) + ")"),
            h("div", { className: "stat-sub ltr-mono" }, "Engine: " + (ab.coreEngine || "Xray-core + HevSocks5Tunnel")),
            h(
              "div",
              { style: { fontSize: "12px", color: "var(--text-secondary)", lineHeight: "1.6", marginTop: "4px" } },
              lang === "fa"
                ? "مبتنی بر پروژه متن‌باز 2dust/v2rayNG و هسته XTLS/Xray-core تحت مجوز GPL-3.0 با حفظ کامل حقوق و مجوزهای توسعه‌دهندگان اصلی."
                : "Built upon the official open-source 2dust/v2rayNG project and XTLS/Xray-core under GPL-3.0, preserving all upstream licenses and attributions."
            )
          ),
          h(
            "div",
            { className: "modal-actions" },
            h("button", { type: "button", className: "btn-form-confirm", onClick: function () { setModal(null); } }, t.closeBtn)
          )
        );
      }

      return null;
    }

    /* ----------------------------------------------------------------------
       Main App Shell Render
       ---------------------------------------------------------------------- */
    return h(
      "div",
      { className: "app-shell" },

      /* Top Brand Header */
      h(
        "header",
        { className: "top-bar" },
        h(
          "div",
          { className: "brand-row" },
          h("span", { className: "brand-mark" }, "B"),
          h(
            "div",
            { className: "brand-titles" },
            h("span", { className: "brand-name" }, "BLU VPN"),
            h("span", { className: "brand-sub" }, "BLU Team")
          )
        ),
        h(
          "div",
          { className: "header-quick-actions" },
          h(
            "button",
            {
              type: "button",
              className: "btn-tool" + (liteMode ? " active" : ""),
              onClick: function () { updateUiPref({ liteMode: !liteMode }); }
            },
            "Lite"
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn-tool",
              onClick: function () { updateUiPref({ theme: theme === "dark" ? "light" : "dark" }); }
            },
            theme === "dark" ? "☀" : "☾"
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn-tool",
              onClick: function () { updateUiPref({ lang: lang === "fa" ? "en" : "fa" }); }
            },
            lang === "fa" ? "EN" : "فا"
          )
        )
      ),

      /* Scrollable Screen Body */
      h(
        "main",
        { className: "main-scroll" },
        activeTab === "home" && renderHomeTab(),
        activeTab === "configs" && renderConfigsTab(),
        activeTab === "subs" && renderSubscriptionsTab(),
        activeTab === "settings" && renderSettingsTab()
      ),

      /* Bottom Tab Bar */
      h(
        "nav",
        { className: "bottom-nav" },
        h(
          "button",
          {
            type: "button",
            className: "nav-item" + (activeTab === "home" ? " active" : ""),
            onClick: function () { setActiveTab("home"); }
          },
          h(IconShield, null),
          h("span", null, t.navHome)
        ),
        h(
          "button",
          {
            type: "button",
            className: "nav-item" + (activeTab === "configs" ? " active" : ""),
            onClick: function () {
              setActiveTab("configs");
              refreshConfigs(viewGroup);
            }
          },
          h(IconList, null),
          h("span", null, t.navConfigs)
        ),
        h(
          "button",
          {
            type: "button",
            className: "nav-item" + (activeTab === "subs" ? " active" : ""),
            onClick: function () { setActiveTab("subs"); }
          },
          h(IconRss, null),
          h("span", null, t.navSubs)
        ),
        h(
          "button",
          {
            type: "button",
            className: "nav-item" + (activeTab === "settings" ? " active" : ""),
            onClick: function () {
              setActiveTab("settings");
              callBridge("getSettings").then(function (cfg) { if (cfg) setSettings(cfg); }).catch(function () {});
            }
          },
          h(IconGear, null),
          h("span", null, t.navSettings)
        )
      ),

      /* Active Modal Sheet */
      renderActiveModal(),

      /* Toast Banner */
      toast ? h("div", { className: "toast-banner" }, toast) : null
    );
  }

  /* ========================================================================
     REUSABLE MODAL SHELL & FEATURE MODALS
     ======================================================================== */
  function ModalShell(props) {
    return h(
      "div",
      {
        className: "modal-backdrop",
        onClick: function (e) {
          if (e.target === e.currentTarget && props.onClose) props.onClose();
        }
      },
      h(
        "div",
        { className: "modal-sheet" },
        h(
          "div",
          { className: "modal-header" },
          h("span", { className: "modal-title" }, props.title),
          h("button", { type: "button", className: "btn-icon-mini", onClick: props.onClose }, "✕")
        ),
        h("div", { className: "modal-body" }, props.children)
      )
    );
  }

  /* 1. Add Config Modal (4 Methods: Clipboard, Manual Paste / Form, QR Camera, File / QR Image) */
  function AddConfigModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _gid = useState(props.defaultGroupId || "default");
    var groupId = _gid[0], setGroupId = _gid[1];
    var _text = useState("");
    var rawText = _text[0], setRawText = _text[1];
    var _busy = useState(false);
    var busy = _busy[0], setBusy = _busy[1];

    function formatResultMsg(res) {
      var a = (res && res.added) || 0;
      var dup = (res && res.duplicatesSkipped) || 0;
      var subs = (res && res.subscriptionsAdded) || 0;
      if (lang === "fa") {
        return "افزوده شد: " + a + (dup > 0 ? " | تکراری ردشده: " + dup : "") + (subs > 0 ? " | اشتراک: " + subs : "");
      }
      return "Added: " + a + (dup > 0 ? " | Duplicates skipped: " + dup : "") + (subs > 0 ? " | Subs: " + subs : "");
    }

    return h(
      ModalShell,
      { title: t.addConfig, onClose: props.onClose },

      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.targetGroup),
        h(
          "select",
          {
            className: "field-select",
            value: groupId,
            onChange: function (e) { setGroupId(e.target.value); }
          },
          props.groups.map(function (g) {
            return h("option", { key: g.id, value: g.id }, g.remarks);
          })
        )
      ),

      /* 3 Quick Action Methods + Structured Form Launcher */
      h(
        "div",
        { className: "field-row-2" },
        h(
          "button",
          {
            type: "button",
            className: "btn-add",
            disabled: busy,
            onClick: function () {
              setBusy(true);
              callBridge("importClipboard", { groupId: groupId }).then(function (res) {
                setBusy(false);
                props.onImported(groupId, formatResultMsg(res));
              }).catch(function (err) {
                setBusy(false);
                props.showToast(err.message);
              });
            }
          },
          "📋 " + t.importClipboard
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-refresh",
            disabled: busy,
            onClick: function () {
              setBusy(true);
              callBridge("scanQr", { groupId: groupId }).then(function (res) {
                setBusy(false);
                if (res && res.cancelled) return;
                props.onImported(groupId, formatResultMsg(res));
              }).catch(function (err) {
                setBusy(false);
                props.showToast(err.message);
              });
            }
          },
          "📷 " + t.importQrScan
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-tool",
            disabled: busy,
            onClick: function () {
              setBusy(true);
              callBridge("importFromFile", { groupId: groupId }).then(function (res) {
                setBusy(false);
                if (res && res.cancelled) return;
                props.onImported(groupId, formatResultMsg(res));
              }).catch(function (err) {
                setBusy(false);
                props.showToast(err.message);
              });
            }
          },
          "📄 " + t.importFile
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-tool",
            onClick: function () { props.onOpenManualForm(groupId); }
          },
          "⚙ " + t.manualFormTab
        )
      ),

      /* Manual Multi-line URI / Base64 / JSON Paste */
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.pasteHint),
        h("textarea", {
          className: "field-textarea ltr-mono",
          placeholder: "vless://...\nvmess://...\ntrojan://...\nss://...",
          value: rawText,
          onChange: function (e) { setRawText(e.target.value); }
        })
      ),

      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            disabled: busy || !rawText.trim(),
            onClick: function () {
              setBusy(true);
              callBridge("importText", { text: rawText, groupId: groupId }).then(function (res) {
                setBusy(false);
                props.onImported(groupId, formatResultMsg(res));
              }).catch(function (err) {
                setBusy(false);
                props.showToast(err.message);
              });
            }
          },
          t.saveBtn
        )
      )
    );
  }

  /* 2. Manual Structured Server Form Modal (Create & Edit) */
  function ManualConfigFormModal(props) {
    var t = props.t;
    var lang = props.lang;
    var init = props.initial || {};
    var _f = useState(function () {
      return {
        guid: init.guid || "",
        groupId: init.groupId || "default",
        configType: init.configType || "VLESS",
        remarks: init.remarks || "",
        server: init.server || "",
        serverPort: init.serverPort || "443",
        password: init.password || "",
        username: init.username || "",
        method: init.method || "",
        flow: init.flow || "",
        network: init.network || "tcp",
        headerType: init.headerType || "none",
        host: init.host || "",
        path: init.path || "",
        serviceName: init.serviceName || "",
        security: init.security || "",
        sni: init.sni || "",
        alpn: init.alpn || "",
        fingerPrint: init.fingerPrint || "chrome",
        insecure: !!init.insecure,
        publicKey: init.publicKey || "",
        shortId: init.shortId || "",
        spiderX: init.spiderX || "",
        secretKey: init.secretKey || "",
        localAddress: init.localAddress || "172.16.0.2/32",
        reserved: init.reserved || "",
        obfsPassword: init.obfsPassword || ""
      };
    });
    var form = _f[0], setForm = _f[1];

    function upd(k, v) {
      setForm(function (p) {
        var n = Object.assign({}, p);
        n[k] = v;
        return n;
      });
    }

    var isEdit = !!form.guid;
    var proto = form.configType;

    return h(
      ModalShell,
      { title: isEdit ? t.editConfig : t.manualFormTab, onClose: props.onClose },

      !isEdit && h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.targetGroup),
        h(
          "select",
          {
            className: "field-select",
            value: form.groupId,
            onChange: function (e) { upd("groupId", e.target.value); }
          },
          props.groups.map(function (g) {
            return h("option", { key: g.id, value: g.id }, g.remarks);
          })
        )
      ),

      h(
        "div",
        { className: "field-row-2" },
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Protocol"),
          h(
            "select",
            {
              className: "field-select ltr-mono",
              value: form.configType,
              onChange: function (e) { upd("configType", e.target.value); }
            },
            ["VLESS", "VMESS", "TROJAN", "SHADOWSOCKS", "SOCKS", "HYSTERIA2", "WIREGUARD"].map(function (p) {
              return h("option", { key: p, value: p }, p);
            })
          )
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, lang === "fa" ? "نام نمایشی" : "Remarks"),
          h("input", {
            className: "field-input",
            value: form.remarks,
            onChange: function (e) { upd("remarks", e.target.value); }
          })
        )
      ),

      h(
        "div",
        { className: "field-row-2" },
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Server Host / IP"),
          h("input", {
            className: "field-input ltr-mono",
            placeholder: "example.com",
            value: form.server,
            onChange: function (e) { upd("server", e.target.value); }
          })
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Port"),
          h("input", {
            className: "field-input ltr-mono",
            type: "number",
            value: form.serverPort,
            onChange: function (e) { upd("serverPort", e.target.value); }
          })
        )
      ),

      proto !== "WIREGUARD" && h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, (proto === "VLESS" || proto === "VMESS") ? "UUID" : "Password"),
        h("input", {
          className: "field-input ltr-mono",
          value: form.password,
          onChange: function (e) { upd("password", e.target.value); }
        })
      ),

      proto === "SOCKS" && h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, "Username"),
        h("input", {
          className: "field-input ltr-mono",
          value: form.username,
          onChange: function (e) { upd("username", e.target.value); }
        })
      ),

      (proto === "SHADOWSOCKS" || proto === "VMESS" || proto === "VLESS") && h(
        "div",
        { className: "field-row-2" },
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Encryption / Method"),
          h("input", {
            className: "field-input ltr-mono",
            placeholder: proto === "SHADOWSOCKS" ? "2022-blake3-aes-128-gcm" : (proto === "VLESS" ? "none" : "auto"),
            value: form.method,
            onChange: function (e) { upd("method", e.target.value); }
          })
        ),
        proto === "VLESS" && h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Flow"),
          h(
            "select",
            {
              className: "field-select ltr-mono",
              value: form.flow,
              onChange: function (e) { upd("flow", e.target.value); }
            },
            h("option", { value: "" }, "none"),
            h("option", { value: "xtls-rprx-vision" }, "xtls-rprx-vision"),
            h("option", { value: "xtls-rprx-vision-udp443" }, "xtls-rprx-vision-udp443")
          )
        )
      ),

      proto === "WIREGUARD" && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Private Key (Secret Key)"),
          h("input", { className: "field-input ltr-mono", value: form.secretKey, onChange: function (e) { upd("secretKey", e.target.value); } })
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Peer Public Key"),
          h("input", { className: "field-input ltr-mono", value: form.publicKey, onChange: function (e) { upd("publicKey", e.target.value); } })
        ),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Local Tunnel Address"),
            h("input", { className: "field-input ltr-mono", value: form.localAddress, onChange: function (e) { upd("localAddress", e.target.value); } })
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Reserved"),
            h("input", { className: "field-input ltr-mono", placeholder: "0,0,0", value: form.reserved, onChange: function (e) { upd("reserved", e.target.value); } })
          )
        )
      ),

      (proto === "VLESS" || proto === "VMESS" || proto === "TROJAN") && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Transport"),
            h(
              "select",
              {
                className: "field-select ltr-mono",
                value: form.network,
                onChange: function (e) { upd("network", e.target.value); }
              },
              ["tcp", "ws", "grpc", "xhttp", "httpupgrade", "h2", "kcp"].map(function (n) {
                return h("option", { key: n, value: n }, n);
              })
            )
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Stream Security"),
            h(
              "select",
              {
                className: "field-select ltr-mono",
                value: form.security || "none",
                onChange: function (e) { upd("security", e.target.value === "none" ? "" : e.target.value); }
              },
              h("option", { value: "none" }, "none"),
              h("option", { value: "tls" }, "tls"),
              h("option", { value: "reality" }, "reality")
            )
          )
        ),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Host / Authority"),
            h("input", { className: "field-input ltr-mono", value: form.host, onChange: function (e) { upd("host", e.target.value); } })
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, form.network === "grpc" ? "ServiceName" : "Path"),
            h("input", {
              className: "field-input ltr-mono",
              value: form.network === "grpc" ? form.serviceName : form.path,
              onChange: function (e) {
                upd(form.network === "grpc" ? "serviceName" : "path", e.target.value);
              }
            })
          )
        ),
        (form.security === "tls" || form.security === "reality") && h(
          React.Fragment,
          null,
          h(
            "div",
            { className: "field-row-2" },
            h(
              "div",
              { className: "field-group" },
              h("label", { className: "field-label" }, "SNI"),
              h("input", { className: "field-input ltr-mono", value: form.sni, onChange: function (e) { upd("sni", e.target.value); } })
            ),
            h(
              "div",
              { className: "field-group" },
              h("label", { className: "field-label" }, "uTLS Fingerprint"),
              h(
                "select",
                { className: "field-select ltr-mono", value: form.fingerPrint, onChange: function (e) { upd("fingerPrint", e.target.value); } },
                ["", "chrome", "firefox", "safari", "ios", "android", "edge", "random", "randomized"].map(function (fp) {
                  return h("option", { key: fp, value: fp }, fp || "default");
                })
              )
            )
          ),
          form.security === "reality" && h(
            "div",
            { className: "field-row-2" },
            h(
              "div",
              { className: "field-group" },
              h("label", { className: "field-label" }, "Reality PublicKey"),
              h("input", { className: "field-input ltr-mono", value: form.publicKey, onChange: function (e) { upd("publicKey", e.target.value); } })
            ),
            h(
              "div",
              { className: "field-group" },
              h("label", { className: "field-label" }, "Reality ShortId"),
              h("input", { className: "field-input ltr-mono", value: form.shortId, onChange: function (e) { upd("shortId", e.target.value); } })
            )
          ),
          form.security === "tls" && h(
            "div",
            { className: "toggle-row" },
            h("span", null, "Allow Insecure TLS"),
            h(SwitchToggle, { checked: form.insecure, onChange: function (v) { upd("insecure", v); } })
          )
        )
      ),

      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            onClick: function () {
              callBridge("saveManualForm", form).then(function (res) {
                if (res && res.duplicate) {
                  props.onSaved(lang === "fa" ? "کانفیگ مشابه از قبل در این گروه وجود داشت" : "Duplicate already existed in group");
                } else {
                  props.onSaved(lang === "fa" ? "کانفیگ ذخیره شد" : "Configuration saved");
                }
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          t.saveBtn
        )
      )
    );
  }

  /* 3. Transfer / Multi-Group Copy Modal */
  function TransferGroupModal(props) {
    var t = props.t;
    var _to = useState(function () {
      var firstOther = props.groups.find(function (g) { return g.id !== props.fromGroupId; });
      return firstOther ? firstOther.id : "default";
    });
    var toGroup = _to[0], setToGroup = _to[1];
    var _keep = useState(props.fromGroupId === "all");
    var keepInSource = _keep[0], setKeepInSource = _keep[1];

    return h(
      ModalShell,
      { title: t.transferGroup, onClose: props.onClose },
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.targetGroup),
        h(
          "select",
          {
            className: "field-select",
            value: toGroup,
            onChange: function (e) { setToGroup(e.target.value); }
          },
          props.groups.map(function (g) {
            return h("option", { key: g.id, value: g.id }, g.remarks + " (" + g.count + ")");
          })
        )
      ),
      props.fromGroupId !== "all" && h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: "7px" } },
        h(
          "button",
          {
            type: "button",
            className: "btn-tool" + (!keepInSource ? " active" : ""),
            style: { justifyContent: "flex-start", whiteSpace: "normal", textAlign: "inherit" },
            onClick: function () { setKeepInSource(false); }
          },
          t.moveModeMove
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-tool" + (keepInSource ? " active" : ""),
            style: { justifyContent: "flex-start", whiteSpace: "normal", textAlign: "inherit" },
            onClick: function () { setKeepInSource(true); }
          },
          t.moveModeCopy
        )
      ),
      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            onClick: function () {
              callBridge("transferConfigs", {
                guids: props.guids,
                fromGroupId: props.fromGroupId,
                toGroupId: toGroup,
                keepInSource: keepInSource
              }).then(function () { props.onDone(); }).catch(function (err) { props.showToast(err.message); });
            }
          },
          t.saveBtn
        )
      )
    );
  }

  /* 4. Manage Groups Modal */
  function ManageGroupsModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _name = useState("");
    var newName = _name[0], setNewName = _name[1];
    var _editingId = useState("");
    var editingId = _editingId[0], setEditingId = _editingId[1];
    var _editVal = useState("");
    var editVal = _editVal[0], setEditVal = _editVal[1];

    return h(
      ModalShell,
      { title: t.manageGroups, onClose: props.onClose },
      h(
        "div",
        { style: { display: "flex", gap: "8px" } },
        h("input", {
          className: "field-input",
          placeholder: t.newGroupName,
          value: newName,
          onChange: function (e) { setNewName(e.target.value); }
        }),
        h(
          "button",
          {
            type: "button",
            className: "btn-add",
            disabled: !newName.trim(),
            onClick: function () {
              callBridge("createGroup", { name: newName }).then(function () {
                setNewName("");
                props.onChanged();
                props.showToast(lang === "fa" ? "گروه ساخته شد" : "Group created");
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          t.createGroupBtn
        )
      ),
      props.groups.map(function (g) {
        var isEditing = editingId === g.id;
        return h(
          "div",
          { key: g.id, className: "toggle-row" },
          isEditing
            ? h("input", {
                className: "field-input",
                value: editVal,
                onChange: function (e) { setEditVal(e.target.value); }
              })
            : h(
                "div",
                null,
                h("strong", null, g.remarks),
                h("span", { className: "stat-sub", style: { marginInlineStart: "8px" } }, "(" + g.count + ")")
              ),
          h(
            "div",
            { style: { display: "flex", gap: "6px" } },
            !g.isDefault && (
              isEditing
                ? h(
                    "button",
                    {
                      type: "button",
                      className: "btn-add",
                      onClick: function () {
                        callBridge("renameGroup", { id: g.id, name: editVal }).then(function () {
                          setEditingId("");
                          props.onChanged();
                        }).catch(function (err) { props.showToast(err.message); });
                      }
                    },
                    t.saveBtn
                  )
                : h(
                    "button",
                    {
                      type: "button",
                      className: "btn-tool",
                      onClick: function () {
                        setEditingId(g.id);
                        setEditVal(g.remarks);
                      }
                    },
                    t.renameBtn
                  )
            ),
            !g.isDefault && h(
              "button",
              {
                type: "button",
                className: "btn-delete",
                onClick: function () {
                  callBridge("deleteGroup", { id: g.id }).then(function () {
                    props.onChanged();
                  }).catch(function (err) { props.showToast(err.message); });
                }
              },
              t.deleteBtn
            )
          )
        );
      }),
      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-confirm", onClick: props.onClose }, t.closeBtn)
      )
    );
  }

  /* 5. Add Subscription Modal (Name, URL, Save vs Cancel visual priority) */
  function AddSubscriptionModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _remarks = useState("");
    var remarks = _remarks[0], setRemarks = _remarks[1];
    var _url = useState("");
    var url = _url[0], setUrl = _url[1];
    var _filter = useState("");
    var filter = _filter[0], setFilter = _filter[1];
    var _auto = useState(true);
    var autoUpdate = _auto[0], setAutoUpdate = _auto[1];
    var _fetchNow = useState(true);
    var fetchNow = _fetchNow[0], setFetchNow = _fetchNow[1];
    var _busy = useState(false);
    var busy = _busy[0], setBusy = _busy[1];

    return h(
      ModalShell,
      { title: t.addSubBtn, onClose: props.onClose },
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.subName),
        h("input", {
          className: "field-input",
          placeholder: lang === "fa" ? "مثلاً اشتراک اصلی" : "e.g. Main Subscription",
          value: remarks,
          onChange: function (e) { setRemarks(e.target.value); }
        })
      ),
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.subUrl),
        h("input", {
          className: "field-input ltr-mono",
          placeholder: "https://...",
          value: url,
          onChange: function (e) { setUrl(e.target.value); }
        })
      ),
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, t.subFilter),
        h("input", {
          className: "field-input ltr-mono",
          value: filter,
          onChange: function (e) { setFilter(e.target.value); }
        })
      ),
      h(
        "div",
        { className: "toggle-row" },
        h("span", null, t.subAutoUpdate),
        h(SwitchToggle, { checked: autoUpdate, onChange: setAutoUpdate })
      ),
      h(
        "div",
        { className: "toggle-row" },
        h("span", null, t.subFetchNow),
        h(SwitchToggle, { checked: fetchNow, onChange: setFetchNow })
      ),
      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            disabled: busy || !remarks.trim() || !url.trim(),
            onClick: function () {
              setBusy(true);
              callBridge("addSubscription", {
                remarks: remarks,
                url: url,
                filter: filter,
                autoUpdate: autoUpdate,
                fetchNow: fetchNow
              }).then(function (res) {
                setBusy(false);
                if (res && res.fetchError) {
                  props.onSaved((lang === "fa" ? "اشتراک ذخیره شد، خطای دریافت اولیه: " : "Saved, fetch note: ") + res.fetchError);
                } else {
                  var cnt = res && res.updateResult ? res.updateResult.count : 0;
                  props.onSaved(lang === "fa" ? ("اشتراک ذخیره شد (" + cnt + " کانفیگ)") : ("Subscription saved (" + cnt + " configs)"));
                }
              }).catch(function (err) {
                setBusy(false);
                props.showToast(err.message);
              });
            }
          },
          busy ? "..." : t.saveBtn
        )
      )
    );
  }

  /* 6. Rename Subscription / Group Modal */
  function RenameModal(props) {
    var t = props.t;
    var d = props.data || {};
    var _val = useState(d.currentName || "");
    var val = _val[0], setVal = _val[1];

    return h(
      ModalShell,
      { title: t.renameBtn, onClose: props.onClose },
      h("input", {
        className: "field-input",
        value: val,
        onChange: function (e) { setVal(e.target.value); }
      }),
      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            disabled: !val.trim(),
            onClick: function () {
              callBridge("renameSubscription", { id: d.id, remarks: val }).then(function () {
                props.onSaved();
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          t.saveBtn
        )
      )
    );
  }

  /* 7. Core Settings Section Modal (DNS, MTU, Mux, Fragment, Observatory, Ports, Network) */
  function CoreSettingsSectionModal(props) {
    var t = props.t;
    var sec = props.sec;
    var _d = useState(function () { return Object.assign({}, props.settings || {}); });
    var draft = _d[0], setDraft = _d[1];

    function setField(k, v) {
      setDraft(function (p) {
        var n = Object.assign({}, p);
        n[k] = v;
        return n;
      });
    }

    var titleMap = {
      dns: t.secDns,
      mtu: t.secMtu,
      mux: t.secMux,
      fragment: t.secFragment,
      observatory: t.secObs,
      ports: t.secPorts,
      network: t.secNet
    };

    return h(
      ModalShell,
      { title: titleMap[sec] || t.navSettings, onClose: props.onClose },

      sec === "dns" && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Remote DNS"),
          h("input", { className: "field-input ltr-mono", value: draft.remoteDns || "", onChange: function (e) { setField("remoteDns", e.target.value); } })
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Domestic DNS (Iran Direct)"),
          h("input", { className: "field-input ltr-mono", value: draft.domesticDns || "", onChange: function (e) { setField("domesticDns", e.target.value); } }),
          h(
            "div",
            { className: "toolbar-wrap", style: { marginTop: "4px" } },
            [
              ["403.online", "https://dns.403.online/dns-query"],
              ["Shecan", "https://free.shecan.ir/dns-query"],
              ["Electro", "https://electro.ir/dns-query"],
              ["1.1.1.1", "1.1.1.1"]
            ].map(function (pair) {
              return h(
                "button",
                {
                  key: pair[0],
                  type: "button",
                  className: "btn-tool",
                  onClick: function () { setField("domesticDns", pair[1]); }
                },
                pair[0]
              );
            })
          )
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "VPN DNS"),
          h("input", { className: "field-input ltr-mono", value: draft.vpnDns || "", onChange: function (e) { setField("vpnDns", e.target.value); } })
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "DNS Hosts (domain:ip)"),
          h("textarea", { className: "field-textarea ltr-mono", value: draft.dnsHosts || "", onChange: function (e) { setField("dnsHosts", e.target.value); } })
        ),
        h("div", { className: "toggle-row" }, h("span", null, "Local DNS"), h(SwitchToggle, { checked: !!draft.localDnsEnabled, onChange: function (v) { setField("localDnsEnabled", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Fake DNS"), h(SwitchToggle, { checked: !!draft.fakeDnsEnabled, onChange: function (v) { setField("fakeDnsEnabled", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Parallel DNS Query"), h(SwitchToggle, { checked: !!draft.dnsParallelQuery, onChange: function (v) { setField("dnsParallelQuery", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Serve Stale DNS"), h(SwitchToggle, { checked: !!draft.dnsServeStale, onChange: function (v) { setField("dnsServeStale", v); } }))
      ),

      sec === "mtu" && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "VPN MTU (1280 - 9000)"),
          h("input", { className: "field-input ltr-mono", type: "number", value: draft.vpnMtu || "1500", onChange: function (e) { setField("vpnMtu", e.target.value); } })
        ),
        h(
          "div",
          { className: "toolbar-wrap" },
          ["1280", "1380", "1420", "1500"].map(function (m) {
            return h("button", { key: m, type: "button", className: "btn-tool", onClick: function () { setField("vpnMtu", m); } }, m);
          })
        )
      ),

      sec === "mux" && h(
        React.Fragment,
        null,
        h("div", { className: "toggle-row" }, h("span", null, "Enable Mux"), h(SwitchToggle, { checked: !!draft.muxEnabled, onChange: function (v) { setField("muxEnabled", v); } })),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "TCP Concurrency"),
            h("input", { className: "field-input ltr-mono", type: "number", value: draft.muxConcurrency || "8", onChange: function (e) { setField("muxConcurrency", e.target.value); } })
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "XUDP Concurrency"),
            h("input", { className: "field-input ltr-mono", type: "number", value: draft.muxXudpConcurrency || "16", onChange: function (e) { setField("muxXudpConcurrency", e.target.value); } })
          )
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "XUDP QUIC Policy"),
          h(
            "select",
            { className: "field-select ltr-mono", value: draft.muxXudpQuic || "reject", onChange: function (e) { setField("muxXudpQuic", e.target.value); } },
            ["reject", "allow", "skip"].map(function (q) { return h("option", { key: q, value: q }, q); })
          )
        )
      ),

      sec === "fragment" && h(
        React.Fragment,
        null,
        h("div", { className: "toggle-row" }, h("span", null, "Enable TLS Fragment"), h(SwitchToggle, { checked: !!draft.fragmentEnabled, onChange: function (v) { setField("fragmentEnabled", v); } })),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Fragment Packets"),
          h(
            "select",
            { className: "field-select ltr-mono", value: draft.fragmentPackets || "tlshello", onChange: function (e) { setField("fragmentPackets", e.target.value); } },
            ["tlshello", "1-1", "1-2", "1-3", "1-5"].map(function (p) { return h("option", { key: p, value: p }, p); })
          )
        ),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Length (bytes)"),
            h("input", { className: "field-input ltr-mono", value: draft.fragmentLength || "50-100", onChange: function (e) { setField("fragmentLength", e.target.value); } })
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Interval (ms)"),
            h("input", { className: "field-input ltr-mono", value: draft.fragmentInterval || "10-20", onChange: function (e) { setField("fragmentInterval", e.target.value); } })
          )
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "MaxSplit (Optional)"),
          h("input", { className: "field-input ltr-mono", value: draft.fragmentMaxSplit || "", onChange: function (e) { setField("fragmentMaxSplit", e.target.value); } })
        )
      ),

      sec === "observatory" && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Real Delay Test URL"),
          h("input", { className: "field-input ltr-mono", value: draft.delayTestUrl || "", onChange: function (e) { setField("delayTestUrl", e.target.value); } })
        ),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Least Ping Interval (e.g. 3m)"),
            h("input", { className: "field-input ltr-mono", value: draft.obsLeastPingInterval || "", onChange: function (e) { setField("obsLeastPingInterval", e.target.value); } })
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Least Load Interval (e.g. 30s)"),
            h("input", { className: "field-input ltr-mono", value: draft.obsLeastLoadInterval || "", onChange: function (e) { setField("obsLeastLoadInterval", e.target.value); } })
          )
        ),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Probe Method"),
            h(
              "select",
              { className: "field-select ltr-mono", value: draft.obsLeastLoadMethod || "HEAD", onChange: function (e) { setField("obsLeastLoadMethod", e.target.value); } },
              h("option", { value: "HEAD" }, "HEAD"),
              h("option", { value: "GET" }, "GET")
            )
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Probe Timeout (e.g. 5s)"),
            h("input", { className: "field-input ltr-mono", value: draft.obsLeastLoadTimeout || "", onChange: function (e) { setField("obsLeastLoadTimeout", e.target.value); } })
          )
        )
      ),

      sec === "ports" && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "SOCKS5 Port"),
            h("input", { className: "field-input ltr-mono", type: "number", value: draft.socksPort || "10808", onChange: function (e) { setField("socksPort", e.target.value); } })
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Local DNS Port"),
            h("input", { className: "field-input ltr-mono", type: "number", value: draft.localDnsPort || "10853", onChange: function (e) { setField("localDnsPort", e.target.value); } })
          )
        ),
        h("div", { className: "toggle-row" }, h("span", null, "Dynamic Random SOCKS Port"), h(SwitchToggle, { checked: !!draft.dynamicSocksPort, onChange: function (v) { setField("dynamicSocksPort", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Enable SOCKS UDP"), h(SwitchToggle, { checked: !!draft.socksEnableUdp, onChange: function (v) { setField("socksEnableUdp", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Allow LAN Proxy Sharing"), h(SwitchToggle, { checked: !!draft.proxySharing, onChange: function (v) { setField("proxySharing", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Append System HTTP Proxy"), h(SwitchToggle, { checked: !!draft.appendHttpProxy, onChange: function (v) { setField("appendHttpProxy", v); } }))
      ),

      sec === "network" && h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Operation Mode"),
            h(
              "select",
              { className: "field-select ltr-mono", value: draft.vpnMode || "VPN", onChange: function (e) { setField("vpnMode", e.target.value); } },
              h("option", { value: "VPN" }, "VPN"),
              h("option", { value: "Proxy only" }, "Proxy only")
            )
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Ping Concurrency"),
            h("input", { className: "field-input ltr-mono", type: "number", value: draft.realPingConcurrency || "4", onChange: function (e) { setField("realPingConcurrency", e.target.value); } })
          )
        ),
        h("div", { className: "toggle-row" }, h("span", null, "Traffic Sniffing"), h(SwitchToggle, { checked: !!draft.sniffingEnabled, onChange: function (v) { setField("sniffingEnabled", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Sniffing Route Only"), h(SwitchToggle, { checked: !!draft.routeOnlyEnabled, onChange: function (v) { setField("routeOnlyEnabled", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Enable IPv6"), h(SwitchToggle, { checked: !!draft.ipv6Enabled, onChange: function (v) { setField("ipv6Enabled", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Prefer IPv6"), h(SwitchToggle, { checked: !!draft.preferIpv6, onChange: function (v) { setField("preferIpv6", v); } })),
        h("div", { className: "toggle-row" }, h("span", null, "Use HevSocks5Tunnel"), h(SwitchToggle, { checked: !!draft.useHevTunnel, onChange: function (v) { setField("useHevTunnel", v); } })),
        h(
          "div",
          { className: "field-row-2" },
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "VPN Bypass LAN"),
            h(
              "select",
              { className: "field-select", value: draft.vpnBypassLan || "1", onChange: function (e) { setField("vpnBypassLan", e.target.value); } },
              h("option", { value: "0" }, "0 - Follow Routing"),
              h("option", { value: "1" }, "1 - Bypass LAN"),
              h("option", { value: "2" }, "2 - Proxy All")
            )
          ),
          h(
            "div",
            { className: "field-group" },
            h("label", { className: "field-label" }, "Outbound Domain Resolve"),
            h(
              "select",
              { className: "field-select", value: draft.outboundDomainResolveMethod || "1", onChange: function (e) { setField("outboundDomainResolveMethod", e.target.value); } },
              h("option", { value: "0" }, "0 - AsIs"),
              h("option", { value: "1" }, "1 - UseDNS"),
              h("option", { value: "2" }, "2 - HappyEyeballs")
            )
          )
        )
      ),

      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            onClick: function () {
              callBridge("saveSettings", draft).then(function (updated) {
                props.onSaved(updated);
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          t.saveBtn
        )
      )
    );
  }

  /* 8. Per-App Proxy Modal (Section 9 of Settings) */
  function PerAppProxyModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _enabled = useState(false);
    var enabled = _enabled[0], setEnabled = _enabled[1];
    var _bypass = useState(false);
    var bypassApps = _bypass[0], setBypassApps = _bypass[1];
    var _sys = useState(false);
    var includeSys = _sys[0], setIncludeSys = _sys[1];
    var _apps = useState([]);
    var apps = _apps[0], setApps = _apps[1];
    var _sel = useState({});
    var selMap = _sel[0], setSelMap = _sel[1];
    var _q = useState("");
    var q = _q[0], setQ = _q[1];
    var _loading = useState(true);
    var loading = _loading[0], setLoading = _loading[1];

    function loadApps(incSystem) {
      setLoading(true);
      callBridge("getPerAppProxy", { includeSystem: incSystem }).then(function (res) {
        setLoading(false);
        if (!res) return;
        setEnabled(!!res.enabled);
        setBypassApps(!!res.bypassApps);
        var map = {};
        if (Array.isArray(res.selectedPackages)) {
          res.selectedPackages.forEach(function (pkg) { map[pkg] = true; });
        }
        setSelMap(map);
        setApps(Array.isArray(res.apps) ? res.apps : []);
      }).catch(function (err) {
        setLoading(false);
        props.showToast(err.message);
      });
    }

    useEffect(function () { loadApps(false); }, []);

    var visibleApps = useMemo(function () {
      var needle = q.trim().toLowerCase();
      if (!needle) return apps;
      return apps.filter(function (a) {
        return (a.appName && a.appName.toLowerCase().indexOf(needle) >= 0) ||
               (a.packageName && a.packageName.toLowerCase().indexOf(needle) >= 0);
      });
    }, [apps, q]);

    return h(
      ModalShell,
      { title: t.secPerApp, onClose: props.onClose },
      h("div", { className: "toggle-row" }, h("span", null, lang === "fa" ? "فعال‌سازی پراکسی برنامه‌ها" : "Enable Per-App Proxy"), h(SwitchToggle, { checked: enabled, onChange: setEnabled })),
      h(
        "div",
        { className: "toggle-row" },
        h("span", null, bypassApps ? (lang === "fa" ? "حالت: عبور مستقیم برنامه‌های انتخابی (Bypass)" : "Mode: Bypass Selected Apps") : (lang === "fa" ? "حالت: فقط برنامه‌های انتخابی از VPN عبور کنند" : "Mode: Proxy Only Selected Apps")),
        h(SwitchToggle, { checked: bypassApps, onChange: setBypassApps })
      ),
      h(
        "div",
        { className: "toggle-row" },
        h("span", null, lang === "fa" ? "نمایش برنامه‌های سیستمی" : "Show System Apps"),
        h(SwitchToggle, {
          checked: includeSys,
          onChange: function (v) {
            setIncludeSys(v);
            loadApps(v);
          }
        })
      ),
      h("input", {
        type: "search",
        className: "search-box",
        placeholder: lang === "fa" ? "جستجوی نام یا پکیج برنامه..." : "Search app name or package...",
        value: q,
        onChange: function (e) { setQ(e.target.value); }
      }),
      loading
        ? h("div", { className: "empty-state" }, "...")
        : h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: "6px", maxHeight: "260px", overflowY: "auto" } },
            visibleApps.map(function (app) {
              var checked = !!selMap[app.packageName];
              return h(
                "div",
                {
                  key: app.packageName,
                  className: "app-proxy-item",
                  onClick: function () {
                    setSelMap(function (p) {
                      var n = Object.assign({}, p);
                      if (n[app.packageName]) delete n[app.packageName];
                      else n[app.packageName] = true;
                      return n;
                    });
                  }
                },
                h(
                  "div",
                  { style: { minWidth: 0 } },
                  h("div", { className: "config-title" }, app.appName),
                  h("div", { className: "stat-sub ltr-mono" }, app.packageName)
                ),
                h("span", { className: "check-box" + (checked ? " checked" : "") }, checked ? "✓" : "")
              );
            })
          ),
      h(
        "div",
        { className: "modal-actions" },
        h("button", { type: "button", className: "btn-form-cancel", onClick: props.onClose }, t.cancelBtn),
        h(
          "button",
          {
            type: "button",
            className: "btn-form-confirm",
            onClick: function () {
              var pkgs = Object.keys(selMap).filter(function (k) { return !!selMap[k]; });
              callBridge("savePerAppProxy", { enabled: enabled, bypassApps: bypassApps, packages: pkgs })
                .then(function () { props.onSaved(); })
                .catch(function (err) { props.showToast(err.message); });
            }
          },
          t.saveBtn
        )
      )
    );
  }

  /* 9. Routing Presets & Custom Rules Modal (Section 10 of Settings) */
  function RoutingModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _rt = useState({ domainStrategy: "IPIfNonMatch", preset: "WHITE_IRAN", rules: [] });
    var rt = _rt[0], setRt = _rt[1];
    var _newRemarks = useState("");
    var newRemarks = _newRemarks[0], setNewRemarks = _newRemarks[1];
    var _newTag = useState("direct");
    var newTag = _newTag[0], setNewTag = _newTag[1];
    var _newDom = useState("");
    var newDom = _newDom[0], setNewDom = _newDom[1];
    var _newIp = useState("");
    var newIp = _newIp[0], setNewIp = _newIp[1];

    useEffect(function () {
      callBridge("getRouting").then(function (r) { if (r) setRt(r); }).catch(function () {});
    }, []);

    return h(
      ModalShell,
      { title: t.secRouting, onClose: props.onClose },
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, "Domain Strategy"),
        h(
          "select",
          {
            className: "field-select ltr-mono",
            value: rt.domainStrategy || "IPIfNonMatch",
            onChange: function (e) {
              var val = e.target.value;
              setRt(function (p) { return Object.assign({}, p, { domainStrategy: val }); });
              callBridge("saveSettings", { routingDomainStrategy: val }).then(function () {
                props.onSettingsUpdated();
              }).catch(function () {});
            }
          },
          ["AsIs", "IPIfNonMatch", "IPOnDemand"].map(function (ds) { return h("option", { key: ds, value: ds }, ds); })
        )
      ),

      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, lang === "fa" ? "حالت آماده مسیریابی (پیش‌فرض: ایران)" : "Routing Preset"),
        h(
          "div",
          { className: "field-row-2" },
          [
            ["WHITE_IRAN", lang === "fa" ? "ایران (مستقیم داخل + VPN خارج)" : "Iran Bypass (WHITE_IRAN)"],
            ["GLOBAL", lang === "fa" ? "سراسری (تمام ترافیک از VPN)" : "Global Proxy"],
            ["BLACK", lang === "fa" ? "لیست سیاه (فقط فیلترها)" : "Blacklist"],
            ["WHITE", lang === "fa" ? "لیست سفید عمومی" : "Whitelist"]
          ].map(function (p) {
            return h(
              "button",
              {
                key: p[0],
                type: "button",
                className: "btn-tool" + (rt.preset === p[0] ? " active" : ""),
                onClick: function () {
                  callBridge("applyRoutingPreset", { preset: p[0] }).then(function (next) {
                    if (next) setRt(next);
                    props.onSettingsUpdated();
                    props.showToast(lang === "fa" ? "حالت مسیریابی اعمال شد" : "Routing preset applied");
                  }).catch(function (err) { props.showToast(err.message); });
                }
              },
              p[1]
            );
          })
        )
      ),

      /* Custom Rule Builder */
      h(
        "div",
        { className: "stat-card", style: { gap: "8px" } },
        h("div", { className: "field-label" }, lang === "fa" ? "افزودن قانون سفارشی جدید" : "Add Custom Rule"),
        h(
          "div",
          { className: "field-row-2" },
          h("input", { className: "field-input", placeholder: lang === "fa" ? "نام قانون" : "Rule name", value: newRemarks, onChange: function (e) { setNewRemarks(e.target.value); } }),
          h(
            "select",
            { className: "field-select ltr-mono", value: newTag, onChange: function (e) { setNewTag(e.target.value); } },
            h("option", { value: "direct" }, "direct"),
            h("option", { value: "proxy" }, "proxy"),
            h("option", { value: "block" }, "block")
          )
        ),
        h("input", { className: "field-input ltr-mono", placeholder: "Domains (e.g. geosite:ir, domain:digikala.com)", value: newDom, onChange: function (e) { setNewDom(e.target.value); } }),
        h("input", { className: "field-input ltr-mono", placeholder: "IPs / CIDRs (e.g. geoip:ir, 10.0.0.0/8)", value: newIp, onChange: function (e) { setNewIp(e.target.value); } }),
        h(
          "button",
          {
            type: "button",
            className: "btn-add",
            onClick: function () {
              callBridge("saveRoutingRule", {
                index: -1,
                remarks: newRemarks || "Custom Rule",
                outboundTag: newTag,
                domains: newDom,
                ips: newIp,
                enabled: true
              }).then(function (next) {
                if (next) setRt(next);
                setNewRemarks("");
                setNewDom("");
                setNewIp("");
                props.showToast(lang === "fa" ? "قانون سفارشی اضافه شد" : "Custom rule added");
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          "+ " + t.saveBtn
        )
      ),

      /* Existing Rules List */
      (rt.rules || []).map(function (r) {
        return h(
          "div",
          { key: r.index, className: "toggle-row" },
          h(
            "div",
            { style: { minWidth: 0, flex: 1 } },
            h("div", { className: "config-title" }, r.remarks + " [" + r.outboundTag + "]"),
            h("div", { className: "stat-sub ltr-mono" }, [].concat(r.domain || [], r.ip || []).slice(0, 3).join(", "))
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "6px" } },
            h(SwitchToggle, {
              checked: !!r.enabled,
              onChange: function (v) {
                callBridge("toggleRoutingRule", { index: r.index, enabled: v }).then(function (next) {
                  if (next) setRt(next);
                }).catch(function () {});
              }
            }),
            !r.locked && h(
              "button",
              {
                type: "button",
                className: "btn-delete",
                onClick: function () {
                  callBridge("deleteRoutingRule", { index: r.index }).then(function (next) {
                    if (next) setRt(next);
                  }).catch(function () {});
                }
              },
              "✕"
            )
          )
        );
      }),

      h("div", { className: "modal-actions" }, h("button", { type: "button", className: "btn-form-confirm", onClick: props.onClose }, t.closeBtn))
    );
  }

  /* 10. Geo Asset Management Modal (Section 11 of Settings) */
  function GeoAssetsModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _geo = useState({ source: "iran", geoip: {}, geosite: {} });
    var geo = _geo[0], setGeo = _geo[1];
    var _busy = useState(false);
    var busy = _busy[0], setBusy = _busy[1];

    useEffect(function () {
      callBridge("getGeoState").then(function (g) { if (g) setGeo(g); }).catch(function () {});
    }, []);

    return h(
      ModalShell,
      { title: t.secGeo, onClose: props.onClose },
      h(
        "div",
        { className: "field-row-2" },
        h(
          "div",
          { className: "stat-card" },
          h("div", { className: "stat-label" }, "geoip.dat"),
          h("div", { className: "stat-value ltr-mono" }, geo.geoip && geo.geoip.exists ? formatBytes(geo.geoip.sizeBytes) : "Missing"),
          h("div", { className: "stat-sub" }, geo.geoip && geo.geoip.lastModified ? formatDateShort(geo.geoip.lastModified, lang) : "—")
        ),
        h(
          "div",
          { className: "stat-card" },
          h("div", { className: "stat-label" }, "geosite.dat"),
          h("div", { className: "stat-value ltr-mono" }, geo.geosite && geo.geosite.exists ? formatBytes(geo.geosite.sizeBytes) : "Missing"),
          h("div", { className: "stat-sub" }, geo.geosite && geo.geosite.lastModified ? formatDateShort(geo.geosite.lastModified, lang) : "—")
        )
      ),
      h(
        "div",
        { className: "field-group" },
        h("label", { className: "field-label" }, lang === "fa" ? "منبع دانلود قوانین Geo" : "Geo Rules Source"),
        h(
          "select",
          {
            className: "field-select",
            value: geo.source || "iran",
            onChange: function (e) {
              var v = e.target.value;
              setGeo(function (p) { return Object.assign({}, p, { source: v }); });
            }
          },
          h("option", { value: "iran" }, "Chocolate4U / Iran-v2ray-rules (Recommended for Iran)"),
          h("option", { value: "loyalsoldier" }, "Loyalsoldier / v2ray-rules-dat"),
          h("option", { value: "russia" }, "runetfreedom / russia-v2ray-rules-dat")
        )
      ),
      h(
        "button",
        {
          type: "button",
          className: "btn-refresh",
          disabled: busy,
          onClick: function () {
            setBusy(true);
            callBridge("updateGeoFiles", { source: geo.source || "iran" }, 180000).then(function (next) {
              setBusy(false);
              if (next) setGeo(next);
              props.showToast(lang === "fa" ? "فایل‌های Geo با موفقیت به‌روزرسانی شدند" : "Geo files updated");
            }).catch(function (err) {
              setBusy(false);
              props.showToast(err.message);
            });
          }
        },
        busy ? "..." : (lang === "fa" ? "↻ دانلود و به‌روزرسانی آنلاین Geo" : "↻ Download & Update Geo Files")
      ),
      h(
        "div",
        { className: "field-row-2" },
        h(
          "button",
          {
            type: "button",
            className: "btn-tool",
            onClick: function () {
              callBridge("importGeoFile", { target: "geoip.dat" }).then(function (next) {
                if (next && !next.cancelled) {
                  setGeo(next);
                  props.showToast("geoip.dat imported");
                }
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          lang === "fa" ? "وارد کردن geoip.dat" : "Import geoip.dat"
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-tool",
            onClick: function () {
              callBridge("importGeoFile", { target: "geosite.dat" }).then(function (next) {
                if (next && !next.cancelled) {
                  setGeo(next);
                  props.showToast("geosite.dat imported");
                }
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          lang === "fa" ? "وارد کردن geosite.dat" : "Import geosite.dat"
        )
      ),
      h("div", { className: "modal-actions" }, h("button", { type: "button", className: "btn-form-confirm", onClick: props.onClose }, t.closeBtn))
    );
  }

  /* 11. Log Level & Live Logs Viewer Modal (Section 7 of Settings) */
  function LogsModal(props) {
    var t = props.t;
    var lang = props.lang;
    var _lvl = useState((props.settings && props.settings.logLevel) || "warning");
    var logLevel = _lvl[0], setLogLevel = _lvl[1];
    var _hev = useState((props.settings && props.settings.hevTunnelLogLevel) || "warn");
    var hevLvl = _hev[0], setHevLvl = _hev[1];
    var _logs = useState("");
    var logs = _logs[0], setLogs = _logs[1];

    function loadLogs() {
      callBridge("getLogs", { maxLines: 240 }).then(function (r) {
        setLogs((r && r.logs) || "");
      }).catch(function () {});
    }

    useEffect(function () { loadLogs(); }, []);

    return h(
      ModalShell,
      { title: t.secLogs, onClose: props.onClose },
      h(
        "div",
        { className: "field-row-2" },
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "Xray Log Level"),
          h(
            "select",
            {
              className: "field-select ltr-mono",
              value: logLevel,
              onChange: function (e) {
                var v = e.target.value;
                setLogLevel(v);
                callBridge("saveSettings", { logLevel: v }).then(function (u) { props.onSettingsSaved(u); });
              }
            },
            ["debug", "info", "warning", "error", "none"].map(function (l) { return h("option", { key: l, value: l }, l); })
          )
        ),
        h(
          "div",
          { className: "field-group" },
          h("label", { className: "field-label" }, "HevTunnel Log Level"),
          h(
            "select",
            {
              className: "field-select ltr-mono",
              value: hevLvl,
              onChange: function (e) {
                var v = e.target.value;
                setHevLvl(v);
                callBridge("saveSettings", { hevTunnelLogLevel: v }).then(function (u) { props.onSettingsSaved(u); });
              }
            },
            ["error", "warn", "info", "debug"].map(function (l) { return h("option", { key: l, value: l }, l); })
          )
        )
      ),
      h(
        "div",
        { className: "toolbar-wrap" },
        h("button", { type: "button", className: "btn-refresh", onClick: loadLogs }, "↻ Refresh"),
        h(
          "button",
          {
            type: "button",
            className: "btn-tool",
            onClick: function () {
              callBridge("copyLogs").then(function () {
                props.showToast(lang === "fa" ? "لاگ کپی شد" : "Logs copied");
              });
            }
          },
          lang === "fa" ? "کپی لاگ" : "Copy Logs"
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-delete",
            onClick: function () {
              callBridge("clearLogs").then(function () { setLogs(""); });
            }
          },
          lang === "fa" ? "پاک کردن" : "Clear"
        )
      ),
      h("pre", { className: "log-pre" }, logs || "No log entries"),
      h("div", { className: "modal-actions" }, h("button", { type: "button", className: "btn-form-confirm", onClick: props.onClose }, t.closeBtn))
    );
  }

  /* 12. Backup & Restore Modal (Section 12 of Settings) */
  function BackupRestoreModal(props) {
    var t = props.t;
    var lang = props.lang;
    return h(
      ModalShell,
      { title: t.secBackup, onClose: props.onClose },
      h(
        "div",
        { style: { fontSize: "12.5px", color: "var(--text-secondary)" } },
        lang === "fa"
          ? "فایل پشتیبان شامل تمام کانفیگ‌ها، گروه‌ها، اشتراک‌ها، قوانین مسیریابی و تنظیمات هسته در قالب استاندارد ZIP است."
          : "Exports or restores a complete MMKV ZIP archive containing all configs, groups, subscriptions, routing rules, and settings."
      ),
      h(
        "div",
        { className: "field-row-2" },
        h(
          "button",
          {
            type: "button",
            className: "btn-add",
            onClick: function () {
              callBridge("exportBackup").then(function (res) {
                if (res && !res.cancelled) {
                  props.showToast(lang === "fa" ? "فایل پشتیبان با موفقیت ذخیره شد" : "Backup exported");
                }
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          lang === "fa" ? "⬇ ذخیره فایل پشتیبان (ZIP)" : "⬇ Export Backup ZIP"
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn-refresh",
            onClick: function () {
              callBridge("restoreBackup").then(function (res) {
                if (res && !res.cancelled) {
                  props.onRestored();
                }
              }).catch(function (err) { props.showToast(err.message); });
            }
          },
          lang === "fa" ? "⬆ بازیابی از فایل پشتیبان" : "⬆ Restore Backup ZIP"
        )
      ),
      h("div", { className: "modal-actions" }, h("button", { type: "button", className: "btn-form-confirm", onClick: props.onClose }, t.closeBtn))
    );
  }

  /* Mount Application */
  var rootEl = document.getElementById("root");
  if (rootEl) {
    if (ReactDOM.createRoot) {
      ReactDOM.createRoot(rootEl).render(h(App));
    } else {
      ReactDOM.render(h(App), rootEl);
    }
  }
})();
