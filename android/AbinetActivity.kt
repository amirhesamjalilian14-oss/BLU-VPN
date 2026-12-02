package com.v2ray.ang.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.TrafficStats
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import com.v2ray.ang.AppConfig
import com.v2ray.ang.BuildConfig
import com.v2ray.ang.R
import com.v2ray.ang.core.CoreServiceManager
import com.v2ray.ang.core.LauncherManager
import com.v2ray.ang.dto.ConnectionTestResult
import com.v2ray.ang.dto.entities.SubscriptionItem
import com.v2ray.ang.enums.RoutingType
import com.v2ray.ang.extension.serializable
import com.v2ray.ang.handler.AngConfigManager
import com.v2ray.ang.handler.AppLocaleManager
import com.v2ray.ang.handler.MmkvManager
import com.v2ray.ang.handler.SettingsManager
import com.v2ray.ang.helper.MessageHelper
import com.v2ray.ang.ui.mobile.ScannerActivity
import com.v2ray.ang.util.LogUtil
import com.v2ray.ang.util.Utils
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * BLU VPN WebView host and native bridge activity.
 *
 * Bridge contract:
 *   JS -> window.Abinet.call(id, method, argsJson)
 *   KT -> window.__abiRes(id, ok, json)
 *   KT -> window.__abiEvt(name, json)
 *
 * Daemon liveness is observed strictly via [MessageHelper] broadcasts from `:daemon`
 * rather than querying [CoreServiceManager] in the UI process.
 */
class AbinetActivity : AppCompatActivity() {

    companion object {
        private const val UI_HOST = "bluvpn.local"
        private const val UI_ORIGIN = "https://bluvpn.local"
        private const val UI_ASSET_HTML = "bluvpn.html"

        private const val PREF_BLU_LANG = "blu_pref_lang"
        private const val PREF_BLU_THEME = "blu_pref_theme"
        private const val PREF_BLU_LITE = "blu_pref_lite_mode"
        private const val PREF_BLU_CONN_MODE = "blu_pref_conn_mode"
        private const val PREF_BLU_GROUP = "blu_pref_selected_group"
        private const val PREF_BLU_ROUTING_MODE = "blu_pref_routing_mode"
    }

    private var webView: WebView? = null
    private var receiverRegistered = false
    private var pageReady = false
    private var safeInsetTopPx = 0
    private var safeInsetBottomPx = 0

    @Volatile
    private var isServiceRunning = false

    @Volatile
    private var connectionPhase = "disconnected"

    @Volatile
    private var lastMeasuredPingMs: Long? = null

    @Volatile
    private var lastExitIp: String? = null

    @Volatile
    private var lastExitCountry: String? = null

    private val connectGeneration = AtomicLong(0L)
    private var pendingVpnStartAction: (() -> Unit)? = null

    private val vpnPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val action = pendingVpnStartAction
            pendingVpnStartAction = null
            if (result.resultCode == RESULT_OK && action != null) {
                action.invoke()
            } else {
                connectionPhase = if (isServiceRunning) "connected" else "disconnected"
                emitStatusEvent()
            }
        }

    private val qrScannerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode != RESULT_OK) {
                emit("qrResult", JSONObject().put("cancelled", true))
                return@registerForActivityResult
            }
            val raw = result.data?.getStringExtra("SCAN_RESULT").orEmpty().trim()
            if (raw.isEmpty()) {
                emit("qrResult", JSONObject().put("cancelled", true))
                return@registerForActivityResult
            }
            lifecycleScope.launch(Dispatchers.IO) {
                val targetGroup = resolveImportGroupId(
                    MmkvManager.decodeSettingsString(PREF_BLU_GROUP, AppConfig.DEFAULT_SUBSCRIPTION_ID)
                )
                val (addedConfigs, addedSubs) = AngConfigManager.importBatchConfig(raw, targetGroup, true)
                ensureSelectedServerExists()
                emit(
                    "qrResult",
                    JSONObject()
                        .put("cancelled", false)
                        .put("addedConfigs", addedConfigs)
                        .put("addedSubs", addedSubs)
                )
                emitStatusEvent()
            }
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            // Optional notification permission; VPN continues regardless of grant result.
        }

    private val serviceReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val safeIntent = intent ?: return
            when (safeIntent.getIntExtra("key", 0)) {
                AppConfig.MSG_STATE_RUNNING -> {
                    isServiceRunning = true
                    connectionPhase = "connected"
                    emitStatusEvent()
                }

                AppConfig.MSG_STATE_NOT_RUNNING -> {
                    isServiceRunning = false
                    if (connectionPhase != "connecting") {
                        connectionPhase = "disconnected"
                    }
                    lastMeasuredPingMs = null
                    lastExitIp = null
                    lastExitCountry = null
                    emitStatusEvent()
                }

                AppConfig.MSG_STATE_START_SUCCESS -> {
                    isServiceRunning = true
                    connectionPhase = "connected"
                    emitStatusEvent()
                    // Trigger real tunnel delay + exit IP measurement through daemon
                    MessageHelper.sendMsg2Service(this@AbinetActivity, AppConfig.MSG_MEASURE_DELAY, "")
                }

                AppConfig.MSG_STATE_START_FAILURE -> {
                    isServiceRunning = false
                    connectionPhase = "disconnected"
                    val err = safeIntent.getStringExtra("content").orEmpty()
                    emit(
                        "serviceError",
                        JSONObject().put("message", err.ifBlank { "VPN start failed" })
                    )
                    emitStatusEvent()
                }

                AppConfig.MSG_STATE_STOP_SUCCESS -> {
                    isServiceRunning = false
                    connectionPhase = "disconnected"
                    lastMeasuredPingMs = null
                    lastExitIp = null
                    lastExitCountry = null
                    emitStatusEvent()
                }

                AppConfig.MSG_MEASURE_DELAY_RESULT -> {
                    val res = safeIntent.serializable<ConnectionTestResult>("content") ?: return
                    if (res.delayMillis >= 0L) {
                        lastMeasuredPingMs = res.delayMillis
                        MmkvManager.getSelectServer()?.let { guid ->
                            MmkvManager.encodeServerTestDelayMillis(guid, res.delayMillis)
                        }
                    }
                    if (!res.ipAddress.isNullOrBlank()) {
                        lastExitIp = res.ipAddress
                    }
                    if (!res.country.isNullOrBlank()) {
                        lastExitCountry = res.country
                    }
                    emit(
                        "delayResult",
                        JSONObject()
                            .put("delayMillis", res.delayMillis)
                            .put("errorMessage", res.errorMessage)
                            .put("ipAddress", res.ipAddress ?: "unknown")
                            .put("country", res.country ?: "unknown")
                    )
                    emitStatusEvent()
                }

                AppConfig.MSG_MEASURE_DELAY_CANCEL -> {
                    emitStatusEvent()
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        AppLocaleManager.onActivityCreated(this)
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        applySystemBarAppearance(
            MmkvManager.decodeSettingsString(PREF_BLU_THEME, "dark") != "light"
        )

        val view = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#070B14"))
        }
        webView = view
        setContentView(view)

        ViewCompat.setOnApplyWindowInsetsListener(view) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            safeInsetTopPx = (bars.top / density).toInt()
            safeInsetBottomPx = (bars.bottom / density).toInt()
            pushSafeAreaInsets()
            insets
        }

        setupWebView(view)
        setupBackNavigation(view)
        registerServiceStateReceiver()
        requestNotificationPermissionIfNeeded()

        lifecycleScope.launch(Dispatchers.IO) {
            initializeCoreDefaultsAndGeo()
        }

        view.loadUrl("$UI_ORIGIN/")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.getBooleanExtra(AppConfig.EXTRA_REFRESH_AFTER_IMPORT, false)) {
            emitStatusEvent()
        }
    }

    override fun onResume() {
        super.onResume()
        // Query authoritative daemon state every time the app returns to foreground
        MessageHelper.sendMsg2Service(this, AppConfig.MSG_REGISTER_CLIENT, "")
        emitStatusEvent()
    }

    override fun onDestroy() {
        unregisterServiceStateReceiver()
        webView?.let { wv ->
            wv.removeJavascriptInterface("Abinet")
            wv.stopLoading()
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.destroy()
        }
        webView = null
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView(view: WebView) {
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            textZoom = 100
        }
        view.isVerticalScrollBarEnabled = false
        view.isHorizontalScrollBarEnabled = false
        view.addJavascriptInterface(AbiBridge(), "Abinet")

        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                webView: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val uri = request?.url ?: return blockedResponse()
                if (uri.scheme != "https" || uri.host != UI_HOST) {
                    return blockedResponse()
                }
                val rawPath = uri.path.orEmpty().trimStart('/').removePrefix("web/")
                val assetPath = when {
                    rawPath.isEmpty() || rawPath == "index.html" || rawPath == UI_ASSET_HTML -> UI_ASSET_HTML
                    rawPath.contains("..") -> return blockedResponse()
                    else -> rawPath
                }
                return serveAsset(assetPath)
            }

            override fun shouldOverrideUrlLoading(
                webView: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return true
                return !(uri.scheme == "https" && uri.host == UI_HOST)
            }

            override fun onPageFinished(webView: WebView?, url: String?) {
                super.onPageFinished(webView, url)
                pageReady = true
                pushSafeAreaInsets()
                MessageHelper.sendMsg2Service(this@AbinetActivity, AppConfig.MSG_REGISTER_CLIENT, "")
                emitStatusEvent()
            }
        }
    }

    private fun serveAsset(assetPath: String): WebResourceResponse {
        return try {
            val stream = applicationContext.assets.open(assetPath)
            val (mime, encoding) = when {
                assetPath.endsWith(".html") -> "text/html" to "utf-8"
                assetPath.endsWith(".js") -> "application/javascript" to "utf-8"
                assetPath.endsWith(".css") -> "text/css" to "utf-8"
                assetPath.endsWith(".json") -> "application/json" to "utf-8"
                assetPath.endsWith(".woff2") -> "font/woff2" to null
                assetPath.endsWith(".ttf") -> "font/ttf" to null
                assetPath.endsWith(".png") -> "image/png" to null
                assetPath.endsWith(".svg") -> "image/svg+xml" to "utf-8"
                else -> "application/octet-stream" to null
            }
            val headers = mapOf(
                "Access-Control-Allow-Origin" to UI_ORIGIN,
                "Cache-Control" to "no-cache"
            )
            WebResourceResponse(mime, encoding, 200, "OK", headers, stream)
        } catch (e: Exception) {
            LogUtil.w(AppConfig.TAG, "AbinetActivity: asset not found: $assetPath")
            blockedResponse()
        }
    }

    private fun blockedResponse(): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            mapOf("Access-Control-Allow-Origin" to UI_ORIGIN),
            ByteArrayInputStream(ByteArray(0))
        )
    }

    private fun setupBackNavigation(view: WebView) {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (view.canGoBack()) {
                    view.goBack()
                } else {
                    moveTaskToBack(false)
                }
            }
        })
    }

    private fun registerServiceStateReceiver() {
        if (receiverRegistered) return
        runCatching {
            ContextCompat.registerReceiver(
                this,
                serviceReceiver,
                IntentFilter(AppConfig.BROADCAST_ACTION_ACTIVITY),
                Utils.receiverFlags()
            )
            receiverRegistered = true
            MessageHelper.sendMsg2Service(this, AppConfig.MSG_REGISTER_CLIENT, "")
        }.onFailure { e ->
            LogUtil.e(AppConfig.TAG, "AbinetActivity: failed to register service receiver", e)
        }
    }

    private fun unregisterServiceStateReceiver() {
        if (!receiverRegistered) return
        runCatching {
            MessageHelper.sendMsg2Service(this, AppConfig.MSG_UNREGISTER_CLIENT, "")
        }.onFailure { e ->
            LogUtil.e(AppConfig.TAG, "AbinetActivity: failed to send unregister client", e)
        }
        runCatching {
            unregisterReceiver(serviceReceiver)
        }.onFailure { e ->
            LogUtil.e(AppConfig.TAG, "AbinetActivity: failed to unregister service receiver", e)
        }
        receiverRegistered = false
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun initializeCoreDefaultsAndGeo() {
        try {
            // Ensure Default group exists in MMKV
            if (MmkvManager.decodeSubscription(AppConfig.DEFAULT_SUBSCRIPTION_ID) == null) {
                MmkvManager.encodeSubscription(
                    AppConfig.DEFAULT_SUBSCRIPTION_ID,
                    SubscriptionItem(remarks = "Default")
                )
            }
            // Ensure Iran Geo source & Iran routing preset on clean install
            if (MmkvManager.decodeSettingsString(AppConfig.PREF_GEO_FILES_SOURCES).isNullOrEmpty()) {
                MmkvManager.encodeSettings(
                    AppConfig.PREF_GEO_FILES_SOURCES,
                    "Chocolate4U/Iran-v2ray-rules"
                )
            }
            if (MmkvManager.decodeSettingsString(PREF_BLU_ROUTING_MODE).isNullOrEmpty()) {
                SettingsManager.resetRoutingRulesetsFromPresets(
                    applicationContext,
                    RoutingType.WHITE_IRAN
                )
                MmkvManager.encodeSettings(PREF_BLU_ROUTING_MODE, "iran")
            }
            // Copy bundled geoip.dat / geosite.dat from APK assets into Utils.userAssetPath(context)
            SettingsManager.initAssets(applicationContext, applicationContext.assets)
            ensureSelectedServerExists()
            emitStatusEvent()
        } catch (e: Exception) {
            LogUtil.e(AppConfig.TAG, "AbinetActivity: failed to initialize defaults/geo", e)
        }
    }

    private fun ensureSelectedServerExists(): String? {
        val current = MmkvManager.getSelectServer()
        if (!current.isNullOrBlank() && MmkvManager.decodeServerConfig(current) != null) {
            return current
        }
        val firstValid = MmkvManager.decodeAllServerList().firstOrNull { guid ->
            MmkvManager.decodeServerConfig(guid) != null
        }
        if (!firstValid.isNullOrBlank()) {
            MmkvManager.setSelectServer(firstValid)
        }
        return firstValid
    }

    private fun resolveImportGroupId(groupId: String?): String {
        if (groupId.isNullOrBlank() || groupId == "all") {
            return AppConfig.DEFAULT_SUBSCRIPTION_ID
        }
        return groupId
    }

    private fun pushSafeAreaInsets() {
        val wv = webView ?: return
        if (!pageReady) return
        val top = safeInsetTopPx
        val bottom = safeInsetBottomPx
        wv.post {
            wv.evaluateJavascript(
                "document.documentElement.style.setProperty('--safe-top', '${top}px');" +
                    "document.documentElement.style.setProperty('--safe-bottom', '${bottom}px');",
                null
            )
        }
    }

    private fun applySystemBarAppearance(isDarkTheme: Boolean) {
        runOnUiThread {
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = !isDarkTheme
            controller.isAppearanceLightNavigationBars = !isDarkTheme
            webView?.setBackgroundColor(
                Color.parseColor(if (isDarkTheme) "#070B14" else "#F3F6FB")
            )
        }
    }

    inner class AbiBridge {
        @JavascriptInterface
        fun call(id: String, method: String, argsJson: String?) {
            lifecycleScope.launch(Dispatchers.IO) {
                val args = try {
                    if (argsJson.isNullOrBlank()) JSONObject() else JSONObject(argsJson)
                } catch (_: Exception) {
                    JSONObject()
                }
                try {
                    val response = dispatchBridgeCall(method, args)
                    respond(id, true, response)
                } catch (e: Exception) {
                    LogUtil.e(AppConfig.TAG, "AbinetActivity bridge error on method=$method", e)
                    respond(
                        id,
                        false,
                        JSONObject()
                            .put("error", e.javaClass.simpleName)
                            .put("message", e.message ?: "Operation failed")
                    )
                }
            }
        }
    }

    private suspend fun dispatchBridgeCall(method: String, args: JSONObject): JSONObject {
        return when (method) {
            "getStatus", "app.info" -> buildStatusSnapshot()

            "getTraffic" -> buildTrafficSnapshot()

            "setUiPrefs" -> {
                if (args.has("lang")) {
                    MmkvManager.encodeSettings(PREF_BLU_LANG, args.optString("lang", "fa"))
                }
                if (args.has("theme")) {
                    val theme = args.optString("theme", "dark")
                    MmkvManager.encodeSettings(PREF_BLU_THEME, theme)
                    applySystemBarAppearance(theme != "light")
                }
                if (args.has("liteMode")) {
                    MmkvManager.encodeSettings(PREF_BLU_LITE, args.optBoolean("liteMode", false))
                }
                if (args.has("connMode")) {
                    MmkvManager.encodeSettings(PREF_BLU_CONN_MODE, args.optString("connMode", "auto"))
                }
                if (args.has("selectedGroup")) {
                    MmkvManager.encodeSettings(PREF_BLU_GROUP, args.optString("selectedGroup", "all"))
                }
                buildStatusSnapshot()
            }

            "setRoutingPreset" -> {
                val mode = args.optString("mode", "iran")
                val routingType = when (mode) {
                    "global" -> RoutingType.GLOBAL
                    "black" -> RoutingType.BLACK
                    else -> RoutingType.WHITE_IRAN
                }
                SettingsManager.resetRoutingRulesetsFromPresets(applicationContext, routingType)
                MmkvManager.encodeSettings(PREF_BLU_ROUTING_MODE, mode)
                if (isServiceRunning) {
                    LauncherManager.restartService(applicationContext)
                }
                buildStatusSnapshot()
            }

            "connect" -> {
                val gen = args.optLong("gen", connectGeneration.incrementAndGet())
                connectGeneration.set(gen)
                val requestedMode = args.optString(
                    "mode",
                    MmkvManager.decodeSettingsString(PREF_BLU_CONN_MODE, "auto") ?: "auto"
                )
                val requestedGroup = args.optString(
                    "groupId",
                    MmkvManager.decodeSettingsString(PREF_BLU_GROUP, "all") ?: "all"
                )
                val targetGuid = selectGuidForConnect(
                    mode = requestedMode,
                    groupId = requestedGroup,
                    explicitGuid = args.optString("guid", "")
                ) ?: throw IllegalStateException("NO_VALID_CONFIG")

                if (connectGeneration.get() != gen) {
                    return JSONObject().put("cancelled", true)
                }

                MmkvManager.setSelectServer(targetGuid)
                connectionPhase = "connecting"
                emitStatusEvent()

                withContext(Dispatchers.Main) {
                    if (connectGeneration.get() == gen) {
                        startVpnWithPermissionCheck(targetGuid, gen)
                    }
                }
                buildStatusSnapshot()
            }

            "cancelConnect", "disconnect" -> {
                connectGeneration.incrementAndGet()
                pendingVpnStartAction = null
                connectionPhase = "disconnected"
                LauncherManager.stopService(applicationContext)
                isServiceRunning = false
                lastMeasuredPingMs = null
                lastExitIp = null
                lastExitCountry = null
                emitStatusEvent()
                buildStatusSnapshot()
            }

            "measureActiveDelay" -> {
                if (isServiceRunning) {
                    MessageHelper.sendMsg2Service(applicationContext, AppConfig.MSG_MEASURE_DELAY, "")
                }
                JSONObject().put("Dispatched", isServiceRunning)
            }

            "importClipboard" -> {
                val clipText = withContext(Dispatchers.Main) {
                    Utils.getClipboard(applicationContext)
                }.trim()
                if (clipText.isEmpty()) {
                    return JSONObject().put("addedConfigs", 0).put("addedSubs", 0).put("empty", true)
                }
                val groupId = resolveImportGroupId(args.optString("groupId", AppConfig.DEFAULT_SUBSCRIPTION_ID))
                val (addedConfigs, addedSubs) = AngConfigManager.importBatchConfig(clipText, groupId, true)
                ensureSelectedServerExists()
                emitStatusEvent()
                JSONObject()
                    .put("addedConfigs", addedConfigs)
                    .put("addedSubs", addedSubs)
                    .put("empty", false)
            }

            "scanQr" -> {
                withContext(Dispatchers.Main) {
                    qrScannerLauncher.launch(Intent(this@AbinetActivity, ScannerActivity::class.java))
                }
                JSONObject().put("launched", true)
            }

            else -> throw IllegalArgumentException("Unsupported bridge method: $method")
        }
    }

    private fun selectGuidForConnect(mode: String, groupId: String, explicitGuid: String): String? {
        if (mode == "manual") {
            val chosen = explicitGuid.ifBlank { MmkvManager.getSelectServer().orEmpty() }
            if (chosen.isNotBlank() && MmkvManager.decodeServerConfig(chosen) != null) {
                return chosen
            }
        }
        val candidates: List<String> = when {
            mode == "subscription" && groupId.isNotBlank() && groupId != "all" ->
                MmkvManager.decodeServerList(groupId)
            else ->
                MmkvManager.decodeAllServerList().distinct()
        }.filter { MmkvManager.decodeServerConfig(it) != null }

        if (candidates.isEmpty()) return null

        // Prefer lowest positive real measured ping if available; otherwise current selected or first
        val bestTested = candidates
            .mapNotNull { guid ->
                val delay = MmkvManager.decodeServerAffiliationInfo(guid)?.testDelayMillis ?: 0L
                if (delay > 0L) guid to delay else null
            }
            .minByOrNull { it.second }
            ?.first

        if (bestTested != null) return bestTested

        val current = MmkvManager.getSelectServer()
        return if (current != null && current in candidates) current else candidates.first()
    }

    private fun startVpnWithPermissionCheck(guid: String, expectedGen: Long) {
        if (connectGeneration.get() != expectedGen) return
        val launchAction = {
            if (connectGeneration.get() == expectedGen) {
                LauncherManager.startService(this, guid)
            }
        }
        if (!SettingsManager.isVpnMode()) {
            launchAction()
            return
        }
        val prepareIntent = VpnService.prepare(this)
        if (prepareIntent == null) {
            launchAction()
        } else {
            pendingVpnStartAction = launchAction
            vpnPermissionLauncher.launch(prepareIntent)
        }
    }

    private fun buildTrafficSnapshot(): JSONObject {
        val uid = applicationInfo.uid
        val rawRx = TrafficStats.getUidRxBytes(uid)
        val rawTx = TrafficStats.getUidTxBytes(uid)
        val unsupported = TrafficStats.UNSUPPORTED.toLong()
        return JSONObject()
            .put("rxBytes", if (rawRx == unsupported || rawRx < 0L) 0L else rawRx)
            .put("txBytes", if (rawTx == unsupported || rawTx < 0L) 0L else rawTx)
            .put("ts", System.currentTimeMillis())
    }

    private fun buildStatusSnapshot(): JSONObject {
        val selectedGuid = MmkvManager.getSelectServer().orEmpty()
        val selectedProfile = if (selectedGuid.isNotEmpty()) {
            MmkvManager.decodeServerConfig(selectedGuid)
        } else {
            null
        }
        val storedPing = if (selectedGuid.isNotEmpty()) {
            MmkvManager.decodeServerAffiliationInfo(selectedGuid)?.testDelayMillis?.takeIf { it > 0L }
        } else {
            null
        }
        val activePing = lastMeasuredPingMs ?: storedPing

        val assetDir = File(Utils.userAssetPath(applicationContext))
        val geoipExists = File(assetDir, AppConfig.GEOIP_DAT).exists()
        val geositeExists = File(assetDir, AppConfig.GEOSITE_DAT).exists()

        val groupsJson = JSONArray()
        val subs = MmkvManager.decodeSubscriptions()
        var hasDefault = false
        for (sub in subs) {
            if (sub.guid == AppConfig.DEFAULT_SUBSCRIPTION_ID) hasDefault = true
            groupsJson.put(
                JSONObject()
                    .put("id", sub.guid)
                    .put("name", sub.subscription.remarks.ifBlank { "Default" })
                    .put("isSub", sub.subscription.url.isNotBlank())
                    .put("count", MmkvManager.decodeServerList(sub.guid).size)
            )
        }
        if (!hasDefault) {
            groupsJson.put(
                JSONObject()
                    .put("id", AppConfig.DEFAULT_SUBSCRIPTION_ID)
                    .put("name", "Default")
                    .put("isSub", false)
                    .put("count", MmkvManager.decodeServerList(AppConfig.DEFAULT_SUBSCRIPTION_ID).size)
            )
        }

        val allUniqueCount = MmkvManager.decodeAllServerList().distinct().size
        val traffic = buildTrafficSnapshot()

        return JSONObject()
            .put("appName", getString(R.string.app_name))
            .put("author", "BLU Team")
            .put("packageName", BuildConfig.APPLICATION_ID)
            .put("versionName", BuildConfig.VERSION_NAME)
            .put("versionCode", BuildConfig.VERSION_CODE)
            .put("coreEngine", "Xray-core (v2rayNG)")
            .put("running", isServiceRunning)
            .put("state", if (isServiceRunning) "connected" else connectionPhase)
            .put("selectedGuid", selectedGuid)
            .put("selectedName", selectedProfile?.remarks ?: JSONObject.NULL)
            .put("selectedProtocol", selectedProfile?.configType?.name ?: JSONObject.NULL)
            .put("connectedName", if (isServiceRunning) (selectedProfile?.remarks ?: JSONObject.NULL) else JSONObject.NULL)
            .put("pingMs", activePing ?: JSONObject.NULL)
            .put("exitIp", if (isServiceRunning) (lastExitIp ?: "unknown") else "unknown")
            .put("exitCountry", if (isServiceRunning) (lastExitCountry ?: "unknown") else "unknown")
            .put("rxBytes", traffic.optLong("rxBytes", 0L))
            .put("txBytes", traffic.optLong("txBytes", 0L))
            .put("ts", traffic.optLong("ts", System.currentTimeMillis()))
            .put("serverCount", allUniqueCount)
            .put("subCount", subs.count { it.subscription.url.isNotBlank() })
            .put("groups", groupsJson)
            .put("geoReady", geoipExists && geositeExists)
            .put("geoipExists", geoipExists)
            .put("geositeExists", geositeExists)
            .put("userAssetPath", assetDir.absolutePath)
            .put("lang", MmkvManager.decodeSettingsString(PREF_BLU_LANG, "fa") ?: "fa")
            .put("theme", MmkvManager.decodeSettingsString(PREF_BLU_THEME, "dark") ?: "dark")
            .put("liteMode", MmkvManager.decodeSettingsBool(PREF_BLU_LITE, false))
            .put("connMode", MmkvManager.decodeSettingsString(PREF_BLU_CONN_MODE, "auto") ?: "auto")
            .put("selectedGroup", MmkvManager.decodeSettingsString(PREF_BLU_GROUP, "all") ?: "all")
            .put("routingMode", MmkvManager.decodeSettingsString(PREF_BLU_ROUTING_MODE, "iran") ?: "iran")
    }

    private fun emitStatusEvent() {
        if (!pageReady) return
        lifecycleScope.launch(Dispatchers.IO) {
            runCatching { buildStatusSnapshot() }.onSuccess { snapshot ->
                emit("vpnState", snapshot)
            }
        }
    }

    private fun respond(id: String, ok: Boolean, payload: JSONObject) {
        val wv = webView ?: return
        val safeId = JSONObject.quote(id)
        val safeJson = JSONObject.quote(payload.toString())
        val okLiteral = if (ok) "true" else "false"
        wv.post {
            wv.evaluateJavascript(
                "window.__abiRes && window.__abiRes($safeId, $okLiteral, $safeJson);",
                null
            )
        }
    }

    private fun emit(name: String, payload: JSONObject) {
        val wv = webView ?: return
        if (!pageReady) return
        val safeName = JSONObject.quote(name)
        val safeJson = JSONObject.quote(payload.toString())
        wv.post {
            wv.evaluateJavascript(
                "window.__abiEvt && window.__abiEvt($safeName, $safeJson);",
                null
            )
        }
    }
}
