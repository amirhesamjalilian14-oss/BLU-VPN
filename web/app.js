(function () {
  "use strict";

  var h = React.createElement;
  var useState = React.useState;
  var useEffect = React.useEffect;
  var useRef = React.useRef;
  var useCallback = React.useCallback;

  /* ---------- Native Bridge (window.Abinet / __abiRes / __abiEvt) ---------- */
  var seqCounter = 0;
  var pendingCalls = new Map();
  var eventListeners = new Set();

  function parseBridgePayload(raw) {
    if (raw == null) return {};
    if (typeof raw === "object") return raw;
    try {
      return JSON.parse(String(raw));
    } catch (_e) {
      return { raw: String(raw) };
    }
  }

  window.__abiRes = function (id, ok, json) {
    var key = String(id);
    var entry = pendingCalls.get(key);
    if (!entry) return;
    pendingCalls.delete(key);
    clearTimeout(entry.timer);
    var payload = parseBridgePayload(json);
    if (ok) {
      entry.resolve(payload);
    } else {
      var err = new Error((payload && payload.message) || "Bridge error");
      err.code = payload && payload.error;
      entry.reject(err);
    }
  };

  window.__abiEvt = function (name, json) {
    var payload = parseBridgePayload(json);
    eventListeners.forEach(function (fn) {
      try {
        fn(String(name), payload);
      } catch (_e) {}
    });
  };

  function hasNativeBridge() {
    return typeof window !== "undefined" &&
      window.Abinet &&
      typeof window.Abinet.call === "function";
  }

  function callNative(method, args, timeoutMs) {
    if (!hasNativeBridge()) {
      return Promise.reject(new Error("BRIDGE_UNAVAILABLE"));
    }
    var id = String(++seqCounter);
    var payloadStr = JSON.stringify(args || {});
    var limit = timeoutMs || 60000;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        if (pendingCalls.has(id)) {
          pendingCalls.delete(id);
          reject(new Error("BRIDGE_TIMEOUT"));
        }
      }, limit);
      pendingCalls.set(id, { resolve: resolve, reject: reject, timer: timer });
      try {
        window.Abinet.call(id, method, payloadStr);
      } catch (err) {
        clearTimeout(timer);
        pendingCalls.delete(id);
        reject(err);
      }
    });
  }

  /* ---------- Translations (RTL Persian + LTR English) ---------- */
  var I18N = {
    fa: {
      appSub: "کلاینت اختصاصی Xray",
      tabHome: "خانه",
      tabConfigs: "کانفیگ‌ها",
      tabSubs: "اشتراک‌ها",
      tabSettings: "تنظیمات",
      stConnected: "متصل و پایدار",
      stConnecting: "در حال برقراری اتصال...",
      stDisconnected: "متصل نیست",
      btnConnect: "اتصال به VPN",
      btnDisconnect: "قطع اتصال VPN",
      btnCancelConn: "لغو تلاش اتصال",
      connModeTitle: "حالت اتصال",
      modeAuto: "خودکار (Auto)",
      modeSub: "گروه انتخابی",
      modeManual: "دستی (Manual)",
      groupTitle: "گروه فعال",
      groupAll: "همه",
      connectedConfig: "کانفیگ متصل‌شده",
      selectedConfig: "کانفیگ انتخاب‌شده",
      noneDash: "—",
      unknownVal: "unknown",
      metricPing: "پینگ واقعی تونل",
      metricExitIp: "IP خروجی",
      metricCountry: "کشور IP",
      metricDown: "سرعت دانلود",
      metricUp: "سرعت آپلود",
      btnMeasure: "تست پینگ و IP",
      quickImportTitle: "افزودن سریع کانفیگ",
      btnAddClipboard: "افزودن از کلیپ‌بورد",
      btnScanQr: "اسکن QR",
      cfgSummaryTitle: "وضعیت مخزن کانفیگ‌ها",
      cfgTotalCount: "تعداد کل کانفیگ‌ها (بدون تکرار)",
      subTotalCount: "تعداد اشتراک‌های ثبت‌شده",
      stageNoteConfigs: "پایه هسته و ذخیره‌سازی MMKV فعال است. مدیریت پیشرفته گروهی، انتخاب چندگانه و مرتب‌سازی پینگ در مرحله بعدی تکمیل می‌شود.",
      stageNoteSubs: "دریافت مستقیم اشتراک از طریق هسته Kotlin (بدون پراکسی CORS) در مرحله بعدی به این بخش متصل می‌شود.",
      settingsAppearance: "ظاهر و عملکرد",
      lblLanguage: "زبان برنامه",
      descLanguage: "تغییر آنی فارسی (راست‌چین) و انگلیسی",
      lblTheme: "تم رنگی",
      descTheme: "روشن (سفید و آبی) یا تاریک (سرمه‌ای و مشکی)",
      themeDark: "تاریک",
      themeLight: "روشن",
      lblLiteMode: "حالت سبک (Lite Mode)",
      descLiteMode: "حذف کامل انیمیشن‌ها برای گوشی‌های اقتصادی",
      on: "فعال",
      off: "غیرفعال",
      settingsIran: "مسیریابی و تنظیمات ایران",
      lblRoutingPreset: "حالت مسیریابی هسته",
      descRoutingPreset: "اعمال مستقیم قوانین روی Xray-core واقعی",
      routeIran: "ایران (مستقیم داخل)",
      routeGlobal: "سراسری (Global)",
      routeBlack: "لیست سیاه",
      lblGeoStatus: "وضعیت فایل‌های Geo",
      geoReady: "آماده در حافظه هسته",
      geoPending: "در انتظار دریافت / پیش‌فرض",
      settingsAbout: "درباره برنامه",
      lblAppName: "نام برنامه",
      lblCreator: "سازنده",
      lblPkg: "شناسه بسته",
      lblCore: "موتور هسته",
      msgNoConfig: "هنوز کانفیگ معتبری ثبت نشده است. ابتدا از کلیپ‌بورد یا QR کانفیگ اضافه کنید.",
      msgClipboardEmpty: "کلیپ‌بورد خالی است.",
      msgImported: "تعداد {n} مورد با موفقیت افزوده شد.",
      msgPreviewMode: "حالت پیش‌نمایش مرورگر — پل اندروید در داخل APK فعال می‌شود."
    },
    en: {
      appSub: "Powered by Xray-core",
      tabHome: "Home",
      tabConfigs: "Configs",
      tabSubs: "Subscriptions",
      tabSettings: "Settings",
      stConnected: "Connected",
      stConnecting: "Connecting...",
      stDisconnected: "Disconnected",
      btnConnect: "Connect VPN",
      btnDisconnect: "Disconnect VPN",
      btnCancelConn: "Cancel Connection",
      connModeTitle: "Connection Mode",
      modeAuto: "Auto",
      modeSub: "Subscription",
      modeManual: "Manual",
      groupTitle: "Target Group",
      groupAll: "All",
      connectedConfig: "Connected Config",
      selectedConfig: "Selected Config",
      noneDash: "—",
      unknownVal: "unknown",
      metricPing: "Real Tunnel Ping",
      metricExitIp: "Exit IP",
      metricCountry: "IP Country",
      metricDown: "Download Speed",
      metricUp: "Upload Speed",
      btnMeasure: "Probe Ping & IP",
      quickImportTitle: "Quick Import",
      btnAddClipboard: "Import Clipboard",
      btnScanQr: "Scan QR",
      cfgSummaryTitle: "Profile Store Summary",
      cfgTotalCount: "Unique Configs Stored",
      subTotalCount: "Active Subscriptions",
      stageNoteConfigs: "Native MMKV storage and clipboard/QR import are live. Multi-select, group transfer, and batch real-ping sorting arrive in the next stage.",
      stageNoteSubs: "Direct Kotlin subscription fetching (no CORS proxy) is wired in the next stage.",
      settingsAppearance: "Appearance & Smoothness",
      lblLanguage: "Language",
      descLanguage: "Switch instantly between Persian (RTL) and English",
      lblTheme: "Color Theme",
      descTheme: "Light (White/Blue) or Dark (Obsidian/Navy)",
      themeDark: "Dark",
      themeLight: "Light",
      lblLiteMode: "Lite Mode",
      descLiteMode: "Removes non-essential transitions for low-end phones",
      on: "On",
      off: "Off",
      settingsIran: "Iran & Routing Rules",
      lblRoutingPreset: "Core Routing Mode",
      descRoutingPreset: "Applied directly to native v2rayNG Xray rulesets",
      routeIran: "Iran Bypass",
      routeGlobal: "Global",
      routeBlack: "Blacklist",
      lblGeoStatus: "Geo Assets Status",
      geoReady: "Installed in userAssetPath",
      geoPending: "Pending / Fallback",
      settingsAbout: "About Application",
      lblAppName: "Application",
      lblCreator: "Developer",
      lblPkg: "Package ID",
      lblCore: "Core Engine",
      msgNoConfig: "No valid config found yet. Import from Clipboard or QR first.",
      msgClipboardEmpty: "Clipboard is empty.",
      msgImported: "Imported {n} item(s) successfully.",
      msgPreviewMode: "Browser preview — Native Android bridge activates inside the APK."
    }
  };

  /* ---------- Minimal Functional SVG Icons ---------- */
  function IconShieldBolt() {
    return h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" },
      h("path", { d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" }),
      h("path", { d: "M13 8l-3 4h4l-3 4" })
    );
  }

  function IconStopSquare() {
    return h("svg", { width: 19, height: 19, viewBox: "0 0 24 24", fill: "currentColor" },
      h("rect", { x: 5, y: 5, width: 14, height: 14, rx: 2.5 })
    );
  }

  function IconCloseCircle() {
    return h("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" },
      h("circle", { cx: 12, cy: 12, r: 9 }),
      h("path", { d: "M15 9l-6 6M9 9l6 6" })
    );
  }

  function IconRefresh() {
    return h("svg", { width: 17, height: 17, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.1, strokeLinecap: "round", strokeLinejoin: "round" },
      h("path", { d: "M21 12a9 9 0 0 0-15.5-6.36L3 8" }),
      h("path", { d: "M3 3v5h5" }),
      h("path", { d: "M3 12a9 9 0 0 0 15.5 6.36L21 16" }),
      h("path", { d: "M16 16h5v5" })
    );
  }

  function IconPlus() {
    return h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round" },
      h("path", { d: "M12 5v14M5 12h14" })
    );
  }

  function IconQr() {
    return h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" },
      h("rect", { x: 3, y: 3, width: 7, height: 7 }),
      h("rect", { x: 14, y: 3, width: 7, height: 7 }),
      h("rect", { x: 3, y: 14, width: 7, height: 7 }),
      h("path", { d: "M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z" })
    );
  }

  function IconSettings() {
    return h("svg", { width: 17, height: 17, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" },
      h("circle", { cx: 12, cy: 12, r: 3 }),
      h("path", { d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" })
    );
  }

  function formatRate(bytesPerSec) {
    if (!bytesPerSec || bytesPerSec <= 0) return "0 B/s";
    var units = ["B/s", "KB/s", "MB/s", "GB/s"];
    var val = bytesPerSec;
    var idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx++;
    }
    return (idx === 0 ? Math.round(val) : val.toFixed(1)) + " " + units[idx];
  }

  /* ---------- Main Application Component ---------- */
  function App() {
    var _tab = useState("home");
    var activeTab = _tab[0];
    var setActiveTab = _tab[1];

    var _status = useState({
      appName: "BLU VPN",
      author: "BLU Team",
      packageName: "com.bluvpn.app",
      versionName: "2.4.4",
      coreEngine: "Xray-core (v2rayNG)",
      running: false,
      state: "disconnected",
      selectedGuid: "",
      selectedName: null,
      connectedName: null,
      pingMs: null,
      exitIp: "unknown",
      exitCountry: "unknown",
      serverCount: 0,
      subCount: 0,
      groups: [{ id: "__default_subscription__", name: "Default", isSub: false, count: 0 }],
      geoReady: false,
      userAssetPath: "",
      lang: "fa",
      theme: "dark",
      liteMode: false,
      connMode: "auto",
      selectedGroup: "all",
      routingMode: "iran"
    });
    var status = _status[0];
    var setStatus = _status[1];

    var _rates = useState({ down: 0, up: 0 });
    var rates = _rates[0];
    var setRates = _rates[1];

    var _banner = useState("");
    var banner = _banner[0];
    var setBanner = _banner[1];

    var _pageVisible = useState(
      typeof document !== "undefined" ? document.visibilityState === "visible" : true
    );
    var pageVisible = _pageVisible[0];
    var setPageVisible = _pageVisible[1];

    var connGenRef = useRef(0);
    var prevTrafficRef = useRef(null);

    var lang = status.lang === "en" ? "en" : "fa";
    var t = I18N[lang];

    // Sync HTML attributes for RTL/LTR, Theme, and Lite Mode
    useEffect(function () {
      var rootEl = document.documentElement;
      rootEl.setAttribute("lang", lang);
      rootEl.setAttribute("dir", lang === "fa" ? "rtl" : "ltr");
      rootEl.setAttribute("data-theme", status.theme === "light" ? "light" : "dark");
      rootEl.setAttribute("data-lite", status.liteMode ? "1" : "0");
    }, [lang, status.theme, status.liteMode]);

    var showFeedback = useCallback(function (msg) {
      setBanner(msg);
      setTimeout(function () {
        setBanner(function (cur) {
          return cur === msg ? "" : cur;
        });
      }, 4000);
    }, []);

    var refreshStatus = useCallback(function () {
      if (!hasNativeBridge()) return;
      callNative("getStatus", {}).then(function (snap) {
        if (snap && typeof snap === "object") {
          setStatus(function (prev) {
            return Object.assign({}, prev, snap);
          });
        }
      }).catch(function () {});
    }, []);

    // Initial getStatus + native event subscription + visibility listener
    useEffect(function () {
      refreshStatus();

      function onNativeEvent(name, payload) {
        if (name === "vpnState" && payload) {
          setStatus(function (prev) {
            return Object.assign({}, prev, payload);
          });
          if (!payload.running) {
            prevTrafficRef.current = null;
            setRates({ down: 0, up: 0 });
          }
        } else if (name === "serviceError" && payload && payload.message) {
          showFeedback(payload.message);
        } else if (name === "qrResult" && payload && !payload.cancelled) {
          var total = (payload.addedConfigs || 0) + (payload.addedSubs || 0);
          showFeedback(I18N[lang].msgImported.replace("{n}", String(total)));
        }
      }

      eventListeners.add(onNativeEvent);

      function onVisChange() {
        var vis = document.visibilityState === "visible";
        setPageVisible(vis);
        if (vis) {
          refreshStatus();
        }
      }

      document.addEventListener("visibilitychange", onVisChange);
      return function () {
        eventListeners.delete(onNativeEvent);
        document.removeEventListener("visibilitychange", onVisChange);
      };
    }, [refreshStatus, showFeedback, lang]);

    // Poll UID TrafficStats ONLY when Home screen is active, visible, and VPN is connected
    useEffect(function () {
      if (!hasNativeBridge() || !status.running || activeTab !== "home" || !pageVisible) {
        prevTrafficRef.current = null;
        if (!status.running) {
          setRates({ down: 0, up: 0 });
        }
        return;
      }

      var cancelled = false;
      function sampleTraffic() {
        callNative("getTraffic", {}, 5000).then(function (snap) {
          if (cancelled || !snap) return;
          var prev = prevTrafficRef.current;
          if (prev && snap.ts > prev.ts) {
            var dtSec = (snap.ts - prev.ts) / 1000;
            if (dtSec > 0.2) {
              var dRx = Math.max(0, (snap.rxBytes || 0) - prev.rxBytes);
              var dTx = Math.max(0, (snap.txBytes || 0) - prev.txBytes);
              setRates({ down: dRx / dtSec, up: dTx / dtSec });
            }
          }
          prevTrafficRef.current = {
            rxBytes: snap.rxBytes || 0,
            txBytes: snap.txBytes || 0,
            ts: snap.ts || Date.now()
          };
        }).catch(function () {});
      }

      sampleTraffic();
      var intervalId = setInterval(sampleTraffic, 1500);
      return function () {
        cancelled = true;
        clearInterval(intervalId);
      };
    }, [status.running, activeTab, pageVisible]);

    function updatePref(patch) {
      setStatus(function (prev) {
        return Object.assign({}, prev, patch);
      });
      if (hasNativeBridge()) {
        callNative("setUiPrefs", patch).catch(function () {});
      }
    }

    function handleConnect() {
      var myGen = ++connGenRef.current;
      if (!hasNativeBridge()) {
        showFeedback(t.msgPreviewMode);
        return;
      }
      setStatus(function (prev) {
        return Object.assign({}, prev, { state: "connecting" });
      });
      callNative("connect", {
        gen: myGen,
        mode: status.connMode,
        groupId: status.selectedGroup,
        guid: status.selectedGuid
      }, 90000).then(function (snap) {
        if (connGenRef.current !== myGen) return;
        if (snap && snap.appName) {
          setStatus(function (prev) {
            return Object.assign({}, prev, snap);
          });
        }
      }).catch(function (err) {
        if (connGenRef.current !== myGen) return;
        setStatus(function (prev) {
          return Object.assign({}, prev, { state: prev.running ? "connected" : "disconnected" });
        });
        if (err && String(err.message).indexOf("NO_VALID_CONFIG") >= 0) {
          showFeedback(t.msgNoConfig);
        } else if (err && err.message) {
          showFeedback(err.message);
        }
      });
    }

    function handleCancelOrDisconnect() {
      connGenRef.current += 1;
      if (!hasNativeBridge()) return;
      callNative("disconnect", {}).then(function (snap) {
        if (snap && snap.appName) {
          setStatus(function (prev) {
            return Object.assign({}, prev, snap);
          });
        }
      }).catch(function () {});
    }

    function handleImportClipboard() {
      if (!hasNativeBridge()) {
        showFeedback(t.msgPreviewMode);
        return;
      }
      callNative("importClipboard", { groupId: status.selectedGroup }).then(function (res) {
        if (res && res.empty) {
          showFeedback(t.msgClipboardEmpty);
          return;
        }
        var total = ((res && res.addedConfigs) || 0) + ((res && res.addedSubs) || 0);
        showFeedback(t.msgImported.replace("{n}", String(total)));
        refreshStatus();
      }).catch(function (e) {
        showFeedback(e.message || "Error");
      });
    }

    function handleScanQr() {
      if (!hasNativeBridge()) {
        showFeedback(t.msgPreviewMode);
        return;
      }
      callNative("scanQr", {}).catch(function (e) {
        showFeedback(e.message || "QR error");
      });
    }

    function handleRoutingChange(mode) {
      setStatus(function (prev) {
        return Object.assign({}, prev, { routingMode: mode });
      });
      if (hasNativeBridge()) {
        callNative("setRoutingPreset", { mode: mode }).then(function (snap) {
          if (snap && snap.appName) {
            setStatus(function (prev) {
              return Object.assign({}, prev, snap);
            });
          }
        }).catch(function () {});
      }
    }

    var isConnected = Boolean(status.running);
    var isConnecting = !isConnected && status.state === "connecting";

    /* ---------- Render Home View ---------- */
    function renderHome() {
      var badgeClass = "status-badge" +
        (isConnected ? " is-connected" : isConnecting ? " is-connecting" : "");
      var badgeLabel = isConnected
        ? t.stConnected
        : isConnecting
          ? t.stConnecting
          : t.stDisconnected;

      var primaryBtn;
      if (isConnected) {
        primaryBtn = h(
          "button",
          { type: "button", className: "btn-disconnect", onClick: handleCancelOrDisconnect },
          h(IconStopSquare),
          h("span", null, t.btnDisconnect)
        );
      } else if (isConnecting) {
        primaryBtn = h(
          "button",
          { type: "button", className: "btn-cancel-conn", onClick: handleCancelOrDisconnect },
          h(IconCloseCircle),
          h("span", null, t.btnCancelConn)
        );
      } else {
        primaryBtn = h(
          "button",
          { type: "button", className: "btn-connect", onClick: handleConnect },
          h(IconShieldBolt),
          h("span", null, t.btnConnect)
        );
      }

      var groups = Array.isArray(status.groups) ? status.groups : [];
      var pingDisplay = status.pingMs != null && status.pingMs >= 0
        ? status.pingMs + " ms"
        : t.noneDash;
      var ipDisplay = isConnected ? (status.exitIp || t.unknownVal) : t.noneDash;
      var countryDisplay = isConnected ? (status.exitCountry || t.unknownVal) : t.noneDash;

      return h("div", { className: "stack" },
        !hasNativeBridge() && h("div", { className: "notice-banner" }, t.msgPreviewMode),
        banner && h("div", { className: "notice-banner" }, banner),

        h("section", { className: "card card-hero" },
          h("div", { className: "card-header-row" },
            h("div", { className: badgeClass },
              h("span", { className: "status-dot" }),
              h("span", null, badgeLabel)
            ),
            h("button", {
              type: "button",
              className: "btn-refresh",
              title: t.btnMeasure,
              onClick: function () {
                if (isConnected && hasNativeBridge()) {
                  callNative("measureActiveDelay", {}).catch(function () {});
                } else {
                  refreshStatus();
                }
              }
            }, h(IconRefresh))
          ),

          primaryBtn,

          h("div", { className: "active-server-box" },
            h("div", { className: "active-server-meta" },
              h("span", { className: "meta-caption" }, isConnected ? t.connectedConfig : t.selectedConfig),
              h("span", { className: "meta-value" },
                (isConnected ? status.connectedName : status.selectedName) || t.noneDash
              )
            ),
            status.selectedProtocol && h("span", { className: "ltr-token" }, status.selectedProtocol)
          )
        ),

        /* Connection Mode Selector: Auto | Subscription | Manual */
        h("section", { className: "card" },
          h("div", { className: "card-header-row", style: { marginBottom: "8px" } },
            h("span", { className: "section-label" }, t.connModeTitle)
          ),
          h("div", { className: "seg-group" },
            [
              { id: "auto", label: t.modeAuto },
              { id: "subscription", label: t.modeSub },
              { id: "manual", label: t.modeManual }
            ].map(function (m) {
              var sel = status.connMode === m.id;
              return h("button", {
                key: m.id,
                type: "button",
                className: "seg-btn" + (sel ? " is-selected" : ""),
                onClick: function () { updatePref({ connMode: m.id }); }
              },
                sel && h("span", { className: "seg-check" }),
                h("span", null, m.label)
              );
            })
          ),

          /* Group Selector */
          h("div", { className: "card-header-row", style: { marginTop: "12px", marginBottom: "8px" } },
            h("span", { className: "section-label" }, t.groupTitle)
          ),
          h("div", { className: "group-strip" },
            h("button", {
              type: "button",
              className: "group-chip" + (status.selectedGroup === "all" ? " is-selected" : ""),
              onClick: function () { updatePref({ selectedGroup: "all" }); }
            },
              h("span", null, t.groupAll),
              h("span", { className: "group-count" }, String(status.serverCount || 0))
            ),
            groups.map(function (g) {
              var sel = status.selectedGroup === g.id;
              return h("button", {
                key: g.id,
                type: "button",
                className: "group-chip" + (sel ? " is-selected" : ""),
                onClick: function () { updatePref({ selectedGroup: g.id }); }
              },
                h("span", null, g.name),
                h("span", { className: "group-count" }, String(g.count || 0))
              );
            })
          )
        ),

        /* Real Tunnel Telemetry: Ping, Exit IP, Country, Download & Upload Speed */
        h("section", { className: "card" },
          h("div", { className: "metrics-grid" },
            h("div", { className: "metric-tile" },
              h("span", { className: "metric-title" }, t.metricPing),
              h("span", { className: "metric-num" }, pingDisplay)
            ),
            h("div", { className: "metric-tile" },
              h("span", { className: "metric-title" }, t.metricCountry),
              h("span", { className: "metric-num" }, countryDisplay)
            ),
            h("div", { className: "metric-tile", style: { gridColumn: "1 / -1" } },
              h("span", { className: "metric-title" }, t.metricExitIp),
              h("span", { className: "metric-num" }, ipDisplay)
            ),
            h("div", { className: "metric-tile" },
              h("span", { className: "metric-title" }, t.metricDown),
              h("span", { className: "metric-num" }, isConnected ? formatRate(rates.down) : t.noneDash)
            ),
            h("div", { className: "metric-tile" },
              h("span", { className: "metric-title" }, t.metricUp),
              h("span", { className: "metric-num" }, isConnected ? formatRate(rates.up) : t.noneDash)
            )
          )
        ),

        /* Quick Import Bar */
        h("section", { className: "card" },
          h("div", { className: "card-header-row", style: { marginBottom: "10px" } },
            h("span", { className: "section-label" }, t.quickImportTitle)
          ),
          h("div", { className: "quick-actions-bar" },
            h("button", { type: "button", className: "btn-add", onClick: handleImportClipboard },
              h(IconPlus),
              h("span", null, t.btnAddClipboard)
            ),
            h("button", { type: "button", className: "btn-add", onClick: handleScanQr },
              h(IconQr),
              h("span", null, t.btnScanQr)
            )
          )
        )
      );
    }

    /* ---------- Render Configs Foundation Tab ---------- */
    function renderConfigs() {
      return h("div", { className: "stack" },
        banner && h("div", { className: "notice-banner" }, banner),
        h("section", { className: "card" },
          h("div", { className: "card-header-row", style: { marginBottom: "10px" } },
            h("span", { className: "section-label" }, t.cfgSummaryTitle),
            h("button", { type: "button", className: "btn-refresh", onClick: refreshStatus }, h(IconRefresh))
          ),
          h("div", { className: "cfg-row", style: { marginBottom: "8px" } },
            h("span", null, t.cfgTotalCount),
            h("strong", { className: "ltr-token" }, String(status.serverCount || 0))
          ),
          h("div", { className: "quick-actions-bar", style: { marginTop: "10px" } },
            h("button", { type: "button", className: "btn-add", onClick: handleImportClipboard },
              h(IconPlus),
              h("span", null, t.btnAddClipboard)
            ),
            h("button", { type: "button", className: "btn-add", onClick: handleScanQr },
              h(IconQr),
              h("span", null, t.btnScanQr)
            )
          )
        ),
        h("div", { className: "notice-banner" }, t.stageNoteConfigs)
      );
    }

    /* ---------- Render Subscriptions Foundation Tab ---------- */
    function renderSubs() {
      return h("div", { className: "stack" },
        h("section", { className: "card" },
          h("div", { className: "card-header-row", style: { marginBottom: "10px" } },
            h("span", { className: "section-label" }, t.tabSubs),
            h("button", { type: "button", className: "btn-refresh", onClick: refreshStatus }, h(IconRefresh))
          ),
          h("div", { className: "cfg-row" },
            h("span", null, t.subTotalCount),
            h("strong", { className: "ltr-token" }, String(status.subCount || 0))
          )
        ),
        h("div", { className: "notice-banner" }, t.stageNoteSubs)
      );
    }

    /* ---------- Render Settings Tab ---------- */
    function renderSettings() {
      return h("div", { className: "stack" },
        h("section", { className: "card" },
          h("div", { className: "section-label", style: { marginBottom: "10px" } }, t.settingsAppearance),

          h("div", { className: "setting-row" },
            h("div", { className: "setting-info" },
              h("span", { className: "setting-title" }, t.lblLanguage),
              h("span", { className: "setting-desc" }, t.descLanguage)
            ),
            h("button", {
              type: "button",
              className: "btn-icon-plain",
              onClick: function () { updatePref({ lang: lang === "fa" ? "en" : "fa" }); }
            }, lang === "fa" ? "English" : "فارسی")
          ),

          h("div", { className: "setting-row" },
            h("div", { className: "setting-info" },
              h("span", { className: "setting-title" }, t.lblTheme),
              h("span", { className: "setting-desc" }, t.descTheme)
            ),
            h("button", {
              type: "button",
              className: "btn-icon-plain",
              onClick: function () {
                updatePref({ theme: status.theme === "light" ? "dark" : "light" });
              }
            }, status.theme === "light" ? t.themeLight : t.themeDark)
          ),

          h("div", { className: "setting-row" },
            h("div", { className: "setting-info" },
              h("span", { className: "setting-title" }, t.lblLiteMode),
              h("span", { className: "setting-desc" }, t.descLiteMode)
            ),
            h("button", {
              type: "button",
              className: "btn-icon-plain",
              onClick: function () { updatePref({ liteMode: !status.liteMode }); }
            }, status.liteMode ? t.on : t.off)
          )
        ),

        h("section", { className: "card" },
          h("div", { className: "section-label", style: { marginBottom: "10px" } }, t.settingsIran),
          h("div", { className: "setting-desc", style: { marginBottom: "8px" } }, t.descRoutingPreset),
          h("div", { className: "seg-group" },
            [
              { id: "iran", label: t.routeIran },
              { id: "global", label: t.routeGlobal },
              { id: "black", label: t.routeBlack }
            ].map(function (r) {
              var sel = status.routingMode === r.id;
              return h("button", {
                key: r.id,
                type: "button",
                className: "seg-btn" + (sel ? " is-selected" : ""),
                onClick: function () { handleRoutingChange(r.id); }
              },
                sel && h("span", { className: "seg-check" }),
                h("span", null, r.label)
              );
            })
          ),
          h("div", { className: "setting-row", style: { marginTop: "10px" } },
            h("div", { className: "setting-info" },
              h("span", { className: "setting-title" }, t.lblGeoStatus),
              status.userAssetPath && h("span", { className: "setting-desc ltr-token" }, status.userAssetPath)
            ),
            h("span", { className: "status-badge" + (status.geoReady ? " is-connected" : "") },
              status.geoReady ? t.geoReady : t.geoPending
            )
          )
        ),

        h("section", { className: "card" },
          h("div", { className: "section-label", style: { marginBottom: "10px" } }, t.settingsAbout),
          h("div", { className: "setting-row" },
            h("span", { className: "setting-title" }, t.lblAppName),
            h("span", { className: "ltr-token" }, status.appName + " v" + status.versionName)
          ),
          h("div", { className: "setting-row" },
            h("span", { className: "setting-title" }, t.lblCreator),
            h("span", { className: "ltr-token" }, status.author || "BLU Team")
          ),
          h("div", { className: "setting-row" },
            h("span", { className: "setting-title" }, t.lblPkg),
            h("span", { className: "ltr-token" }, status.packageName)
          ),
          h("div", { className: "setting-row" },
            h("span", { className: "setting-title" }, t.lblCore),
            h("span", { className: "ltr-token" }, status.coreEngine)
          )
        )
      );
    }

    return h("div", { className: "app-shell" },
      h("header", { className: "top-bar" },
        h("div", { className: "brand-mark" },
          h("span", { className: "brand-logo", "aria-hidden": "true" }, "B"),
          h("div", { className: "brand-titles" },
            h("span", { className: "brand-name" }, status.appName || "BLU VPN"),
            h("span", { className: "brand-sub" }, t.appSub)
          )
        ),
        h("div", { className: "top-actions" },
          h("button", {
            type: "button",
            className: "btn-icon-plain",
            onClick: function () { updatePref({ lang: lang === "fa" ? "en" : "fa" }); }
          }, lang === "fa" ? "EN" : "فا"),
          h("button", {
            type: "button",
            className: "btn-icon-plain",
            title: t.tabSettings,
            onClick: function () { setActiveTab("settings"); }
          }, h(IconSettings))
        )
      ),

      h("main", { className: "main-scroll" },
        activeTab === "home"
          ? renderHome()
          : activeTab === "configs"
            ? renderConfigs()
            : activeTab === "subs"
              ? renderSubs()
              : renderSettings()
      ),

      h("nav", { className: "bottom-nav" },
        [
          { id: "home", label: t.tabHome },
          { id: "configs", label: t.tabConfigs },
          { id: "subs", label: t.tabSubs },
          { id: "settings", label: t.tabSettings }
        ].map(function (item) {
          return h("button", {
            key: item.id,
            type: "button",
            className: "nav-item" + (activeTab === item.id ? " is-active" : ""),
            onClick: function () { setActiveTab(item.id); }
          }, h("span", null, item.label));
        })
      )
    );
  }

  var container = document.getElementById("root");
  if (ReactDOM.createRoot) {
    ReactDOM.createRoot(container).render(h(App));
  } else {
    ReactDOM.render(h(App), container);
  }
})();
