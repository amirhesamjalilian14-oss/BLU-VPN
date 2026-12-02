package com.v2ray.ang.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.net.TrafficStats
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.os.SystemClock
import android.provider.OpenableColumns
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import com.v2ray.ang.AppConfig
import com.v2ray.ang.core.LauncherManager
import com.v2ray.ang.dto.ConnectionTestResult
import com.v2ray.ang.dto.RealPingResult
import com.v2ray.ang.dto.TestServiceMessage
import com.v2ray.ang.extension.serializable
import com.v2ray.ang.handler.MmkvManager
import com.v2ray.ang.handler.SettingsManager
import com.v2ray.ang.helper.MessageHelper
import com.v2ray.ang.ui.mobile.ScannerActivity
import com.v2ray.ang.util.LogUtil
import com.v2ray.ang.util.Utils
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * BLU VPN host Activity serving standalone assets/bluvpn.html over https://bluvpn.local/
 * and bridging window.Abinet.call(id, method, argsJson) <-> real v2rayNG / Xray-core services.
 */
class AbinetActivity : AppCompatActivity() {

    companion object {
        private const val APP_ORIGIN_HOST = "bluvpn.local"
        private const val APP_ENTRY_URL = "https://bluvpn.local/"
        private const val ASSET_HTML_NAME = "bluvpn.html"

        private const val KEY_PERSISTED_CONN_SINCE = "blu_persisted_conn_since"
        private const val KEY_PERSISTED_EXIT_IP = "blu_persisted_exit_ip"
        private const val KEY_PERSISTED_EXIT_COUNTRY = "blu_persisted_exit_country"
        private const val KEY_PERSISTED_TUNNEL_PING = "blu_persisted_tunnel_ping"
    }

    private lateinit var webView: WebView

    // Connection state & Generation Counter (guards against stale callbacks & enables instant cancel)
    private val connectGeneration = AtomicLong(0L)
    @Volatile
    private var activeConnectJob: Job? = null
    @Volatile
    private var vpnRunning: Boolean = false
    @Volatile
    private var uiStage: String = "disconnected" // "disconnected" | "probing" | "connecting" | "verifying" | "connected" | "disconnecting"
    @Volatile
    private var probingText: String = ""
    @Volatile
    private var lastError: String = ""
    @Volatile
    private var connectedSinceMs: Long = 0L
    @Volatile
    private var tunnelPingMs: Long = -1L
    @Volatile
    private var exitIp: String = "unknown"
    @Volatile
    private var exitCountry: String = "unknown"

    // Deferred listeners synchronized with serviceReceiver
    private data class BatchPingWaiter(
        val requestId: String,
        val generation: Long,
        val results: ConcurrentHashMap<String, Long> = ConcurrentHashMap(),
        val done: CompletableDeferred<Boolean> = CompletableDeferred(),
    )

    private data class DaemonStartWaiter(
        val generation: Long,
        val result: CompletableDeferred<Pair<Boolean, String>> = CompletableDeferred(),
    )

    private data class TunnelProbeWaiter(
        val requestId: String,
        val generation: Long,
        val result: CompletableDeferred<ConnectionTestResult?> = CompletableDeferred(),
    )

    @Volatile
    private var activeBatchPingWaiter: BatchPingWaiter? = null
    @Volatile
    private var activeDaemonStartWaiter: DaemonStartWaiter? = null
    @Volatile
    private var activeTunnelProbeWaiter: TunnelProbeWaiter? = null
    @Volatile
    private var isManualBatchPinging: Boolean = false

    // Pending ActivityResult continuations
    private data class PendingConnectParams(
        val generation: Long,
        val mode: String,
        val groupId: String,
        val guid: String,
    )

    @Volatile
    private var pendingVpnConnect: PendingConnectParams? = null
    @Volatile
    private var pendingQrBridgeId: Pair<String, String>? = null // bridgeCallId to targetGroupId

    private enum class FilePickPurpose {
        IMPORT_CONFIG_OR_QR,
        IMPORT_GEO,
        RESTORE_BACKUP,
    }

    private data class PendingFilePick(
        val callId: String,
        val purpose: FilePickPurpose,
        val extra: String = "",
    )

    @Volatile
    private var pendingFilePick: PendingFilePick? = null
    @Volatile
    private var pendingBackupExportCallId: String? = null

    // Real UID TrafficStats baseline (only queried when UI requests it while Home is visible)
    private val appUid: Int by lazy { Process.myUid() }
    @Volatile
    private var prevSampleElapsedMs: Long = 0L
    @Volatile
    private var prevUidRxBytes: Long = 0L
    @Volatile
    private var prevUidTxBytes: Long = 0L
    @Volatile
    private var sessionStartRxBytes: Long = 0L
    @Volatile
    private var sessionStartTxBytes: Long = 0L

    private val vpnPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val pending = pendingVpnConnect
        pendingVpnConnect = null
        if (pending == null || connectGeneration.get() != pending.generation) {
            return@registerForActivityResult
        }
        if (result.resultCode == Activity.RESULT_OK) {
            launchSmartConnectFlow(pending)
        } else {
            uiStage = "disconnected"
            probingText = ""
            lastError = "VPN permission denied"
            emitStatusEvent()
        }
    }

    private val qrScannerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val pending = pendingQrBridgeId
        pendingQrBridgeId = null
        if (pending == null) return@registerForActivityResult
        val (callId, groupId) = pending

        if (result.resultCode != Activity.RESULT_OK) {
            resolveBridge(callId, true, JSONObject().put("cancelled", true).put("added", 0))
            return@registerForActivityResult
        }
        val scanned = result.data?.getStringExtra("SCAN_RESULT")?.trim().orEmpty()
        if (scanned.isEmpty()) {
            resolveBridge(callId, false, JSONObject().put("error", "Empty QR result"))
            return@registerForActivityResult
        }
        lifecycleScope.launch(Dispatchers.IO) {
            try {
                val stats = BluCoreBridgeHelper.importTextDedup(scanned, groupId)
                stats.put("cancelled", false)
                resolveBridge(callId, true, stats)
                emitStatusEvent()
            } catch (t: Throwable) {
                resolveBridge(callId, false, JSONObject().put("error", t.message ?: "QR import failed"))
            }
        }
    }

    private val openDocumentLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        val pending = pendingFilePick
        pendingFilePick = null
        if (pending == null) return@registerForActivityResult

        if (uri == null) {
            resolveBridge(pending.callId, true, JSONObject().put("cancelled", true))
            return@registerForActivityResult
        }

        lifecycleScope.launch(Dispatchers.IO) {
            try {
                val mime = contentResolver.getType(uri).orEmpty().lowercase()
                val fileName = queryDisplayName(uri)
                when (pending.purpose) {
                    FilePickPurpose.IMPORT_CONFIG_OR_QR -> {
                        val isImage = mime.startsWith("image/") ||
                            fileName.endsWith(".png", true) ||
                            fileName.endsWith(".jpg", true) ||
                            fileName.endsWith(".jpeg", true) ||
                            fileName.endsWith(".webp", true)
                        val rawContent = contentResolver.openInputStream(uri)?.use { stream ->
                            if (isImage) {
                                BluCoreBridgeHelper.decodeQrFromStream(stream)
                                    ?: throw IllegalStateException("No valid QR code found in selected image")
                            } else {
                                stream.bufferedReader(StandardCharsets.UTF_8).readText()
                            }
                        } ?: throw IllegalStateException("Cannot read selected file")

                        val stats = BluCoreBridgeHelper.importTextDedup(rawContent, pending.extra)
                        stats.put("cancelled", false)
                        stats.put("sourceType", if (isImage) "qr_image" else "text_file")
                        stats.put("fileName", fileName)
                        resolveBridge(pending.callId, true, stats)
                        emitStatusEvent()
                    }

                    FilePickPurpose.IMPORT_GEO -> {
                        val targetName = pending.extra.ifBlank { fileName }
                        val geoState = contentResolver.openInputStream(uri)?.use { stream ->
                            BluCoreBridgeHelper.importGeoFromStream(applicationContext, targetName, stream)
                        } ?: throw IllegalStateException("Cannot read selected Geo file")
                        geoState.put("cancelled", false)
                        resolveBridge(pending.callId, true, geoState)
                    }

                    FilePickPurpose.RESTORE_BACKUP -> {
                        val res = contentResolver.openInputStream(uri)?.use { stream ->
                            BluCoreBridgeHelper.restoreMmkvBackupZip(applicationContext, stream)
                        } ?: throw IllegalStateException("Cannot read selected backup file")
                        res.put("cancelled", false)
                        resolveBridge(pending.callId, true, res)
                        emitStatusEvent()
                    }
                }
            } catch (t: Throwable) {
                LogUtil.e(AppConfig.TAG, "File import operation failed", t)
                resolveBridge(pending.callId, false, JSONObject().put("error", t.message ?: "File operation failed"))
            }
        }
    }

    private val createBackupDocLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/zip")
    ) { uri: Uri? ->
        val callId = pendingBackupExportCallId
        pendingBackupExportCallId = null
        if (callId == null) return@registerForActivityResult

        if (uri == null) {
            resolveBridge(callId, true, JSONObject().put("cancelled", true))
            return@registerForActivityResult
        }

        lifecycleScope.launch(Dispatchers.IO) {
            try {
                val res = contentResolver.openOutputStream(uri)?.use { out ->
                    BluCoreBridgeHelper.exportMmkvBackupZip(applicationContext, out)
                } ?: throw IllegalStateException("Cannot open output destination")
                res.put("cancelled", false)
                resolveBridge(callId, true, res)
            } catch (t: Throwable) {
                LogUtil.e(AppConfig.TAG, "Backup export failed", t)
                resolveBridge(callId, false, JSONObject().put("error", t.message ?: "Backup export failed"))
            }
        }
    }

    private val serviceReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val safeIntent = intent ?: return
            val key = safeIntent.getIntExtra("key", 0)
            val requestId = safeIntent.getStringExtra(MessageHelper.EXTRA_REQUEST_ID).orEmpty()

            when (key) {
                AppConfig.MSG_STATE_RUNNING -> {
                    vpnRunning = true
                    if (connectedSinceMs <= 0L) {
                        val savedSince = MmkvManager.decodeSettingsString(KEY_PERSISTED_CONN_SINCE)?.toLongOrNull() ?: 0L
                        connectedSinceMs = if (savedSince > 0L) savedSince else System.currentTimeMillis()
                        MmkvManager.encodeSettings(KEY_PERSISTED_CONN_SINCE, connectedSinceMs.toString())
                    }
                    restorePersistedTunnelMeta()
                    if (activeConnectJob?.isActive != true) {
                        uiStage = "connected"
                        probingText = ""
                    }
                    initSessionTrafficBaselineIfNeeded()
                    emitStatusEvent()
                }

                AppConfig.MSG_STATE_NOT_RUNNING -> {
                    if (activeConnectJob?.isActive != true) {
                        markFullyDisconnected()
                        emitStatusEvent()
                    }
                }

                AppConfig.MSG_STATE_START_SUCCESS -> {
                    vpnRunning = true
                    if (connectedSinceMs <= 0L) {
                        connectedSinceMs = System.currentTimeMillis()
                        MmkvManager.encodeSettings(KEY_PERSISTED_CONN_SINCE, connectedSinceMs.toString())
                    }
                    initSessionTrafficBaseline(forceReset = true)
                    activeDaemonStartWaiter?.result?.complete(true to "")
                    if (activeConnectJob?.isActive != true) {
                        uiStage = "connected"
                        probingText = ""
                        emitStatusEvent()
                        triggerBackgroundTunnelCheck()
                    }
                }

                AppConfig.MSG_STATE_START_FAILURE -> {
                    val err = safeIntent.getStringExtra("content").orEmpty().ifBlank { "Tunnel failed to start" }
                    vpnRunning = false
                    activeDaemonStartWaiter?.result?.complete(false to err)
                    if (activeConnectJob?.isActive != true) {
                        markFullyDisconnected(errorMsg = err)
                        emitStatusEvent()
                    }
                }

                AppConfig.MSG_STATE_STOP_SUCCESS -> {
                    if (activeConnectJob?.isActive != true) {
                        markFullyDisconnected()
                        emitStatusEvent()
                    }
                }

                AppConfig.MSG_MEASURE_DELAY_RESULT -> {
                    val res = safeIntent.serializable<ConnectionTestResult>("content")
                    if (res != null) {
                        if (res.delayMillis > 0L) {
                            tunnelPingMs = res.delayMillis
                            MmkvManager.encodeSettings(KEY_PERSISTED_TUNNEL_PING, tunnelPingMs.toString())
                            MmkvManager.getSelectServer()?.let { sel ->
                                MmkvManager.encodeServerTestDelayMillis(sel, res.delayMillis)
                            }
                        }
                        val ip = res.ipAddress?.trim().orEmpty()
                        if (ip.isNotEmpty()) {
                            exitIp = ip
                            MmkvManager.encodeSettings(KEY_PERSISTED_EXIT_IP, exitIp)
                        }
                        val country = res.country?.trim().orEmpty()
                        if (country.isNotEmpty()) {
                            exitCountry = country
                            MmkvManager.encodeSettings(KEY_PERSISTED_EXIT_COUNTRY, exitCountry)
                        }
                        val waiter = activeTunnelProbeWaiter
                        if (waiter != null && (waiter.requestId.isEmpty() || waiter.requestId == requestId)) {
                            waiter.result.complete(res)
                        }
                        emitStatusEvent()
                    }
                }

                AppConfig.MSG_MEASURE_DELAY_CANCEL -> {
                    val waiter = activeTunnelProbeWaiter
                    if (waiter != null && (waiter.requestId.isEmpty() || waiter.requestId == requestId)) {
                        waiter.result.complete(null)
                    }
                }

                AppConfig.MSG_MEASURE_CONFIG_SUCCESS -> {
                    val pingRes = safeIntent.serializable<RealPingResult>("content") ?: return
                    val waiter = activeBatchPingWaiter
                    if (waiter != null && waiter.requestId == requestId && connectGeneration.get() == waiter.generation) {
                        waiter.results[pingRes.guid] = pingRes.delayMillis
                    }
                    emitEvent(
                        "pingResult",
                        JSONObject()
                            .put("guid", pingRes.guid)
                            .put("delayMillis", pingRes.delayMillis)
                            .put("requestId", requestId)
                    )
                }

                AppConfig.MSG_MEASURE_CONFIG_NOTIFY -> {
                    val progress = safeIntent.getStringExtra("content").orEmpty()
                    val waiter = activeBatchPingWaiter
                    if (waiter != null && waiter.requestId == requestId && connectGeneration.get() == waiter.generation) {
                        probingText = progress
                        emitStatusEvent()
                    }
                    emitEvent(
                        "pingProgress",
                        JSONObject()
                            .put("progress", progress)
                            .put("requestId", requestId)
                    )
                }

                AppConfig.MSG_MEASURE_CONFIG_FINISH -> {
                    val waiter = activeBatchPingWaiter
                    if (waiter != null && waiter.requestId == requestId) {
                        waiter.done.complete(true)
                    }
                    isManualBatchPinging = false
                    emitEvent("pingFinish", JSONObject().put("requestId", requestId))
                }

                AppConfig.MSG_MEASURE_CONFIG_CANCEL -> {
                    val waiter = activeBatchPingWaiter
                    if (waiter != null && (waiter.requestId == requestId || requestId.isEmpty())) {
                        waiter.done.complete(false)
                    }
                    isManualBatchPinging = false
                    emitEvent("pingCancelled", JSONObject().put("requestId", requestId))
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        BluCoreBridgeHelper.ensureDefaults(applicationContext)
        applySystemBarsTheme(MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_THEME) ?: "dark")

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(Color.parseColor("#080D1A"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = false
                allowFileAccess = false
                allowContentAccess = false
                mediaPlaybackRequiresUserGesture = true
                cacheMode = WebSettings.LOAD_NO_CACHE
                textZoom = 100
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
            }

            addJavascriptInterface(BluJsBridge(), "Abinet")

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?,
                ): WebResourceResponse? {
                    val url = request?.url ?: return null
                    if (url.scheme == "https" && url.host == APP_ORIGIN_HOST) {
                        val rawPath = url.path.orEmpty().trimStart('/')
                        if (rawPath.contains("..")) {
                            return WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                        }
                        val assetPath = when {
                            rawPath.isEmpty() || rawPath == "index.html" || rawPath == ASSET_HTML_NAME -> ASSET_HTML_NAME
                            rawPath.startsWith("web/") -> rawPath.removePrefix("web/")
                            else -> rawPath
                        }
                        val mimeType = when {
                            assetPath.endsWith(".html", true) -> "text/html"
                            assetPath.endsWith(".js", true) -> "application/javascript"
                            assetPath.endsWith(".css", true) -> "text/css"
                            assetPath.endsWith(".woff2", true) -> "font/woff2"
                            assetPath.endsWith(".png", true) -> "image/png"
                            assetPath.endsWith(".svg", true) -> "image/svg+xml"
                            else -> "application/octet-stream"
                        }
                        return try {
                            val stream = assets.open(assetPath)
                            WebResourceResponse(
                                mimeType,
                                if (mimeType.startsWith("text/") || mimeType == "application/javascript") "UTF-8" else null,
                                200,
                                "OK",
                                mapOf(
                                    "Cache-Control" to "no-store",
                                    "Access-Control-Allow-Origin" to "https://$APP_ORIGIN_HOST",
                                ),
                                stream,
                            )
                        } catch (e: Exception) {
                            LogUtil.e(AppConfig.TAG, "Failed to serve asset '$assetPath'", e)
                            WebResourceResponse(
                                "text/plain",
                                "UTF-8",
                                404,
                                "Not Found",
                                emptyMap(),
                                ByteArrayInputStream("Asset not found".toByteArray(StandardCharsets.UTF_8)),
                            )
                        }
                    }
                    return super.shouldInterceptRequest(view, request)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?,
                ): Boolean {
                    val url = request?.url ?: return false
                    return !(url.scheme == "https" && url.host == APP_ORIGIN_HOST)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    syncDaemonRunningState()
                }
            }
        }

        setContentView(webView)

        ContextCompat.registerReceiver(
            this,
            serviceReceiver,
            IntentFilter(AppConfig.BROADCAST_ACTION_ACTIVITY),
            Utils.receiverFlags(),
        )

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){ return (window.__bluBack && window.__bluBack()) ? '1' : '0'; })()"
                ) { res ->
                    if (res?.trim('"') != "1") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })

        webView.loadUrl(APP_ENTRY_URL)
        syncDaemonRunningState()
    }

    override fun onResume() {
        super.onResume()
        syncDaemonRunningState()
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(serviceReceiver) }
        runCatching {
            webView.stopLoading()
            webView.removeJavascriptInterface("Abinet")
            webView.destroy()
        }
        super.onDestroy()
    }

    /**
     * Queries :daemon deterministically via ordered broadcast so reopening the app immediately
     * reflects the true VPN state, duration, connected server, and exit IP/country.
     */
    private fun syncDaemonRunningState() {
        MessageHelper.sendMsg2ServiceForResult(applicationContext, AppConfig.MSG_REGISTER_CLIENT, "") { handled ->
            runOnUiThread {
                if (!handled && activeConnectJob?.isActive != true) {
                    markFullyDisconnected()
                    emitStatusEvent()
                } else if (handled) {
                    vpnRunning = true
                    restorePersistedTunnelMeta()
                    if (connectedSinceMs <= 0L) {
                        val savedSince = MmkvManager.decodeSettingsString(KEY_PERSISTED_CONN_SINCE)?.toLongOrNull() ?: 0L
                        connectedSinceMs = if (savedSince > 0L) savedSince else System.currentTimeMillis()
                    }
                    if (activeConnectJob?.isActive != true) {
                        uiStage = "connected"
                        emitStatusEvent()
                        if (exitIp == "unknown" || tunnelPingMs <= 0L) {
                            triggerBackgroundTunnelCheck()
                        }
                    }
                }
            }
        }
    }

    private fun restorePersistedTunnelMeta() {
        val savedIp = MmkvManager.decodeSettingsString(KEY_PERSISTED_EXIT_IP).orEmpty()
        if (savedIp.isNotBlank() && savedIp != "unknown") exitIp = savedIp
        val savedCountry = MmkvManager.decodeSettingsString(KEY_PERSISTED_EXIT_COUNTRY).orEmpty()
        if (savedCountry.isNotBlank() && savedCountry != "unknown") exitCountry = savedCountry
        val savedPing = MmkvManager.decodeSettingsString(KEY_PERSISTED_TUNNEL_PING)?.toLongOrNull() ?: -1L
        if (savedPing > 0L) tunnelPingMs = savedPing
    }

    private fun markFullyDisconnected(errorMsg: String = "") {
        vpnRunning = false
        uiStage = "disconnected"
        probingText = ""
        lastError = errorMsg
        connectedSinceMs = 0L
        tunnelPingMs = -1L
        exitIp = "unknown"
        exitCountry = "unknown"
        prevSampleElapsedMs = 0L
        MmkvManager.encodeSettings(KEY_PERSISTED_CONN_SINCE, "")
        MmkvManager.encodeSettings(KEY_PERSISTED_EXIT_IP, "")
        MmkvManager.encodeSettings(KEY_PERSISTED_EXIT_COUNTRY, "")
        MmkvManager.encodeSettings(KEY_PERSISTED_TUNNEL_PING, "")
    }

    private fun initSessionTrafficBaselineIfNeeded() {
        if (sessionStartRxBytes <= 0L && sessionStartTxBytes <= 0L) {
            initSessionTrafficBaseline(forceReset = true)
        }
    }

    private fun initSessionTrafficBaseline(forceReset: Boolean) {
        val rx = TrafficStats.getUidRxBytes(appUid).coerceAtLeast(0L)
        val tx = TrafficStats.getUidTxBytes(appUid).coerceAtLeast(0L)
        if (forceReset || sessionStartRxBytes == 0L) {
            sessionStartRxBytes = rx
            sessionStartTxBytes = tx
        }
        prevUidRxBytes = rx
        prevUidTxBytes = tx
        prevSampleElapsedMs = SystemClock.elapsedRealtime()
    }

    private fun sampleTrafficStats(): JSONObject {
        if (!vpnRunning) {
            return JSONObject().apply {
                put("running", false)
                put("upBps", 0L)
                put("downBps", 0L)
                put("sessionUpBytes", 0L)
                put("sessionDownBytes", 0L)
            }
        }
        val nowElapsed = SystemClock.elapsedRealtime()
        val rx = TrafficStats.getUidRxBytes(appUid).coerceAtLeast(0L)
        val tx = TrafficStats.getUidTxBytes(appUid).coerceAtLeast(0L)
        val dtMs = (nowElapsed - prevSampleElapsedMs).coerceAtLeast(1L)

        var downBps = 0L
        var upBps = 0L
        if (prevSampleElapsedMs > 0L && dtMs >= 250L) {
            downBps = (((rx - prevUidRxBytes).coerceAtLeast(0L)) * 1000L) / dtMs
            upBps = (((tx - prevUidTxBytes).coerceAtLeast(0L)) * 1000L) / dtMs
        }
        prevUidRxBytes = rx
        prevUidTxBytes = tx
        prevSampleElapsedMs = nowElapsed

        return JSONObject().apply {
            put("running", true)
            put("upBps", upBps)
            put("downBps", downBps)
            put("sessionUpBytes", (tx - sessionStartTxBytes).coerceAtLeast(0L))
            put("sessionDownBytes", (rx - sessionStartRxBytes).coerceAtLeast(0L))
        }
    }

    /**
     * Initiates Smart Connect (Auto / Subscription / Manual) with Generation Counter & VPN permission check.
     */
    private fun initiateSmartConnect(modeRaw: String, groupIdRaw: String, guidRaw: String) {
        val mode = when (modeRaw.lowercase()) {
            "subscription" -> "subscription"
            "manual" -> "manual"
            else -> "auto"
        }
        val groupId = groupIdRaw.trim().ifEmpty { AppConfig.DEFAULT_SUBSCRIPTION_ID }
        val guid = guidRaw.trim().ifEmpty { MmkvManager.getSelectServer().orEmpty() }

        MmkvManager.encodeSettings(BluCoreBridgeHelper.KEY_BLU_CONNECT_MODE, mode)
        if (mode == "subscription") {
            MmkvManager.encodeSettings(BluCoreBridgeHelper.KEY_BLU_TARGET_SUB_ID, groupId)
        }
        if (mode == "manual" && guid.isNotEmpty()) {
            MmkvManager.setSelectServer(guid)
        }

        val gen = connectGeneration.incrementAndGet()
        activeConnectJob?.cancel()
        cancelTestServiceSilently()

        lastError = ""
        exitIp = "unknown"
        exitCountry = "unknown"
        tunnelPingMs = -1L

        val params = PendingConnectParams(gen, mode, groupId, guid)

        if (SettingsManager.isVpnMode()) {
            val prepIntent = VpnService.prepare(this)
            if (prepIntent != null) {
                uiStage = "connecting"
                probingText = ""
                pendingVpnConnect = params
                emitStatusEvent()
                vpnPermissionLauncher.launch(prepIntent)
                return
            }
        }
        launchSmartConnectFlow(params)
    }

    private fun launchSmartConnectFlow(params: PendingConnectParams) {
        activeConnectJob = lifecycleScope.launch(Dispatchers.IO) {
            try {
                executeSmartConnectCoroutine(params)
            } catch (t: Throwable) {
                if (connectGeneration.get() == params.generation) {
                    LogUtil.e(AppConfig.TAG, "SmartConnect failed", t)
                    markFullyDisconnected(errorMsg = t.message ?: "Connection failed")
                    emitStatusEvent()
                }
            }
        }
    }

    /**
     * Core smart connection orchestrator:
     * - Manual: connects directly to chosen GUID.
     * - Auto: tests ALL unique valid configs with real Xray-core (CoreTestService), picks best latency + stability.
     * - Subscription: tests ONLY configs in chosen group/subscription with real Xray-core, picks best latency + stability.
     * - Generous timeouts (never fails on short timeout), automatic fallback across top responsive finalists,
     *   and stays locked on the chosen config until explicit user disconnect.
     */
    private suspend fun executeSmartConnectCoroutine(params: PendingConnectParams) {
        fun isCurrentGen(): Boolean = connectGeneration.get() == params.generation

        if (!isCurrentGen()) return

        // Stop any currently running tunnel cleanly before starting new session
        if (vpnRunning) {
            withContext(Dispatchers.Main) {
                LauncherManager.stopService(this@AbinetActivity)
            }
            delay(450L)
        }
        if (!isCurrentGen()) return

        val orderedFinalists: List<String>
        var hadPreProbeHit = false

        if (params.mode == "manual") {
            val targetGuid = params.guid.ifEmpty { MmkvManager.getSelectServer().orEmpty() }
            if (targetGuid.isEmpty() || MmkvManager.decodeServerConfig(targetGuid) == null) {
                markFullyDisconnected(errorMsg = "Please select a valid configuration first")
                emitStatusEvent()
                return
            }
            orderedFinalists = listOf(targetGuid)
        } else {
            val poolGroup = if (params.mode == "subscription") params.groupId else "all"
            val candidates = BluCoreBridgeHelper.listValidUniqueGuidsForGroup(poolGroup)
            if (candidates.isEmpty()) {
                val emptyMsg = if (params.mode == "subscription") {
                    "Selected group/subscription has no configurations"
                } else {
                    "No configurations available — add a config or subscription first"
                }
                markFullyDisconnected(errorMsg = emptyMsg)
                emitStatusEvent()
                return
            }

            uiStage = "probing"
            probingText = "0 / ${candidates.size}"
            emitStatusEvent()

            val probeReqId = "blu-auto-${params.generation}-${System.currentTimeMillis()}"
            val waiter = BatchPingWaiter(requestId = probeReqId, generation = params.generation)
            activeBatchPingWaiter = waiter

            MessageHelper.sendMsg2TestService(
                applicationContext,
                TestServiceMessage(
                    key = AppConfig.MSG_MEASURE_CONFIG_START,
                    subscriptionId = if (params.mode == "subscription") params.groupId else "",
                    serverGuids = candidates,
                    onlyTcp = false,
                ),
                requestId = probeReqId,
            )

            // Generous timeout scaled by candidate count (30s minimum up to 90s)
            val probeTimeoutMs = (20_000L + candidates.size * 1_600L).coerceIn(30_000L, 90_000L)
            withTimeoutOrNull(probeTimeoutMs) {
                waiter.done.await()
            }
            if (activeBatchPingWaiter === waiter) {
                activeBatchPingWaiter = null
            }
            if (!isCurrentGen()) return

            val rankedResponsive = BluCoreBridgeHelper.rankResponsiveCandidates(waiter.results)
            if (rankedResponsive.isNotEmpty()) {
                hadPreProbeHit = true
                // Keep top 3 responsive finalists so if #1 fails tunnel handshake, #2/#3 are tried seamlessly
                orderedFinalists = rankedResponsive.take(3).map { it.first }
            } else {
                // Fallback to historically reliable or previously responsive server for one real tunnel attempt
                val fallbackSorted = candidates.sortedBy { g ->
                    val prevDelay = MmkvManager.decodeServerAffiliationInfo(g)?.testDelayMillis ?: 0L
                    val (ok, fail) = BluCoreBridgeHelper.getStabilityStats(g)
                    val base = if (prevDelay > 0L) prevDelay else 5_000L
                    base + (fail * 250L) - (ok * 50L)
                }
                orderedFinalists = fallbackSorted.take(2)
            }
        }

        var lastAttemptError = "Unable to establish working VPN connection"

        for ((attemptIdx, candidateGuid) in orderedFinalists.withIndex()) {
            if (!isCurrentGen()) return

            MmkvManager.setSelectServer(candidateGuid)
            uiStage = "connecting"
            probingText = ""
            emitStatusEvent()

            val startWaiter = DaemonStartWaiter(params.generation)
            activeDaemonStartWaiter = startWaiter

            withContext(Dispatchers.Main) {
                LauncherManager.startService(this@AbinetActivity, candidateGuid)
            }

            // Generous 35-second startup window so slow mobile networks never fail prematurely
            val startOutcome = withTimeoutOrNull(35_000L) {
                startWaiter.result.await()
            }
            if (activeDaemonStartWaiter === startWaiter) {
                activeDaemonStartWaiter = null
            }
            if (!isCurrentGen()) return

            if (startOutcome == null || !startOutcome.first) {
                BluCoreBridgeHelper.recordConnectOutcome(candidateGuid, false)
                lastAttemptError = startOutcome?.second?.takeIf { it.isNotBlank() } ?: "Tunnel startup timed out"
                withContext(Dispatchers.Main) {
                    LauncherManager.stopService(this@AbinetActivity)
                }
                delay(400L)
                continue
            }

            // Tunnel process is running! Verify real tunnel reachability & exit IP/country
            if (params.mode == "manual") {
                vpnRunning = true
                uiStage = "connected"
                connectedSinceMs = System.currentTimeMillis()
                MmkvManager.encodeSettings(KEY_PERSISTED_CONN_SINCE, connectedSinceMs.toString())
                BluCoreBridgeHelper.recordConnectOutcome(candidateGuid, true)
                emitStatusEvent()
                triggerBackgroundTunnelCheck()
                return
            } else {
                uiStage = "verifying"
                emitStatusEvent()
                val verifyResult = awaitSingleTunnelProbe(params.generation, timeoutMs = 25_000L)
                if (!isCurrentGen()) return

                if (verifyResult != null && verifyResult.delayMillis > 0L) {
                    vpnRunning = true
                    uiStage = "connected"
                    probingText = ""
                    connectedSinceMs = System.currentTimeMillis()
                    MmkvManager.encodeSettings(KEY_PERSISTED_CONN_SINCE, connectedSinceMs.toString())
                    BluCoreBridgeHelper.recordConnectOutcome(candidateGuid, true)
                    emitStatusEvent()
                    return
                }

                // If more responsive finalists remain, try the next one; otherwise if pre-probe succeeded on this server, keep it connected
                val hasMoreFinalists = attemptIdx < orderedFinalists.lastIndex
                if (!hasMoreFinalists && hadPreProbeHit && vpnRunning) {
                    uiStage = "connected"
                    probingText = ""
                    connectedSinceMs = System.currentTimeMillis()
                    MmkvManager.encodeSettings(KEY_PERSISTED_CONN_SINCE, connectedSinceMs.toString())
                    BluCoreBridgeHelper.recordConnectOutcome(candidateGuid, true)
                    emitStatusEvent()
                    triggerBackgroundTunnelCheck()
                    return
                }

                BluCoreBridgeHelper.recordConnectOutcome(candidateGuid, false)
                lastAttemptError = verifyResult?.errorMessage?.takeIf { it.isNotBlank() }
                    ?: "No reachable server responded through tunnel"
                withContext(Dispatchers.Main) {
                    LauncherManager.stopService(this@AbinetActivity)
                }
                delay(450L)
            }
        }

        if (isCurrentGen()) {
            markFullyDisconnected(errorMsg = lastAttemptError)
            emitStatusEvent()
        }
    }

    private suspend fun awaitSingleTunnelProbe(generation: Long, timeoutMs: Long): ConnectionTestResult? {
        val reqId = "blu-verify-$generation-${System.currentTimeMillis()}"
        val waiter = TunnelProbeWaiter(reqId, generation)
        activeTunnelProbeWaiter = waiter
        MessageHelper.sendMsg2ServiceForResult(applicationContext, AppConfig.MSG_MEASURE_DELAY, reqId) { handled ->
            if (!handled) {
                waiter.result.complete(null)
            }
        }
        val res = withTimeoutOrNull(timeoutMs) {
            waiter.result.await()
        }
        if (activeTunnelProbeWaiter === waiter) {
            activeTunnelProbeWaiter = null
        }
        return res
    }

    private fun triggerBackgroundTunnelCheck() {
        val reqId = "blu-ip-${System.currentTimeMillis()}"
        MessageHelper.sendMsg2ServiceForResult(applicationContext, AppConfig.MSG_MEASURE_DELAY, reqId) { _ -> }
    }

    private fun cancelActiveConnectionAttempt() {
        connectGeneration.incrementAndGet()
        pendingVpnConnect = null
        activeConnectJob?.cancel()
        activeConnectJob = null
        activeBatchPingWaiter?.done?.complete(false)
        activeBatchPingWaiter = null
        activeDaemonStartWaiter?.result?.complete(false to "Cancelled")
        activeDaemonStartWaiter = null
        activeTunnelProbeWaiter?.result?.complete(null)
        activeTunnelProbeWaiter = null
        cancelTestServiceSilently()
        LauncherManager.stopService(this)
        markFullyDisconnected()
        emitStatusEvent()
    }

    private fun disconnectActiveVpn() {
        connectGeneration.incrementAndGet()
        activeConnectJob?.cancel()
        activeConnectJob = null
        uiStage = "disconnecting"
        emitStatusEvent()
        LauncherManager.stopService(this)
        lifecycleScope.launch {
            delay(350L)
            if (uiStage == "disconnecting") {
                markFullyDisconnected()
                emitStatusEvent()
            }
        }
    }

    private fun cancelTestServiceSilently() {
        runCatching {
            MessageHelper.sendMsg2TestService(
                applicationContext,
                TestServiceMessage(key = AppConfig.MSG_MEASURE_CONFIG_CANCEL),
            )
        }
    }

    private fun buildStatusPayload(): JSONObject {
        val mode = MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_CONNECT_MODE) ?: "auto"
        val targetGroupId = MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_TARGET_SUB_ID)
            ?: AppConfig.DEFAULT_SUBSCRIPTION_ID
        val selectedGuid = MmkvManager.getSelectServer().orEmpty()
        val selectedProfile = selectedGuid.takeIf { it.isNotEmpty() }?.let { MmkvManager.decodeServerConfig(it) }

        val activeServerJson = if (selectedProfile != null) {
            val aff = MmkvManager.decodeServerAffiliationInfo(selectedGuid)
            val storedDelay = aff?.testDelayMillis ?: 0L
            val effectivePing = when {
                vpnRunning && tunnelPingMs > 0L -> tunnelPingMs
                storedDelay > 0L -> storedDelay
                else -> -1L
            }
            JSONObject().apply {
                put("guid", selectedGuid)
                put("remarks", selectedProfile.remarks.ifBlank { selectedProfile.server ?: selectedProfile.configType.name })
                put("protocol", selectedProfile.configType.name)
                put("server", selectedProfile.server ?: "")
                put("serverPort", selectedProfile.serverPort ?: "")
                put("network", selectedProfile.network ?: "")
                put("security", selectedProfile.security ?: "")
                put("pingMs", if (effectivePing > 0L) effectivePing else JSONObject.NULL)
            }
        } else {
            JSONObject.NULL
        }

        return JSONObject().apply {
            put("state", if (vpnRunning && activeConnectJob?.isActive != true) "connected" else uiStage)
            put("running", vpnRunning)
            put("mode", mode)
            put("targetGroupId", targetGroupId)
            put("selectedGuid", selectedGuid)
            put("connectedSinceMs", if (vpnRunning) connectedSinceMs else 0L)
            put("tunnelPingMs", if (vpnRunning && tunnelPingMs > 0L) tunnelPingMs else JSONObject.NULL)
            put("exitIp", if (vpnRunning) exitIp.ifBlank { "unknown" } else "unknown")
            put("exitCountry", if (vpnRunning) exitCountry.ifBlank { "unknown" } else "unknown")
            put("probingText", probingText)
            put("lastError", lastError)
            put("isBatchPinging", isManualBatchPinging)
            put("activeServer", activeServerJson)
            put("groupsState", BluCoreBridgeHelper.getGroupsState())
            put("uiPrefs", JSONObject().apply {
                put("lang", MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_LANG) ?: "fa")
                put("theme", MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_THEME) ?: "dark")
                put("liteMode", MmkvManager.decodeSettingsBool(BluCoreBridgeHelper.KEY_BLU_LITE_MODE, false))
            })
        }
    }

    private fun applySystemBarsTheme(theme: String) {
        val isLight = theme.equals("light", ignoreCase = true)
        val bgColor = if (isLight) Color.parseColor("#F5F7FC") else Color.parseColor("#080D1A")
        @Suppress("DEPRECATION")
        window.statusBarColor = bgColor
        @Suppress("DEPRECATION")
        window.navigationBarColor = bgColor
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
    }

    private fun queryDisplayName(uri: Uri): String {
        return runCatching {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }
        }.getOrNull()?.takeIf { it.isNotBlank() } ?: (uri.lastPathSegment ?: "file")
    }

    private fun emitStatusEvent() {
        lifecycleScope.launch(Dispatchers.IO) {
            val payload = runCatching { buildStatusPayload() }.getOrNull() ?: return@launch
            emitEvent("status", payload)
        }
    }

    private fun emitEvent(eventName: String, payload: JSONObject) {
        val nameLiteral = JSONObject.quote(eventName)
        val jsonLiteral = payload.toString()
        runOnUiThread {
            if (!isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__abiEvt && window.__abiEvt($nameLiteral, $jsonLiteral);",
                    null,
                )
            }
        }
    }

    private fun resolveBridge(callId: String, ok: Boolean, payload: JSONObject) {
        val idLiteral = JSONObject.quote(callId)
        val okLiteral = if (ok) "true" else "false"
        val jsonLiteral = payload.toString()
        runOnUiThread {
            if (!isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__abiRes && window.__abiRes($idLiteral, $okLiteral, $jsonLiteral);",
                    null,
                )
            }
        }
    }

    private inner class BluJsBridge {
        @JavascriptInterface
        fun call(id: String, method: String, argsJson: String?) {
            val safeArgs = try {
                if (argsJson.isNullOrBlank()) JSONObject() else JSONObject(argsJson)
            } catch (_: Throwable) {
                JSONObject()
            }

            lifecycleScope.launch(Dispatchers.IO) {
                try {
                    when (method) {
                        "getStatus" -> {
                            resolveBridge(id, true, buildStatusPayload())
                        }

                        "getTrafficStats" -> {
                            resolveBridge(id, true, sampleTrafficStats())
                        }

                        "measureActiveTunnel" -> {
                            triggerBackgroundTunnelCheck()
                            resolveBridge(id, true, JSONObject().put("triggered", true))
                        }

                        "setConnectPrefs" -> {
                            if (safeArgs.has("mode")) {
                                val m = safeArgs.optString("mode", "auto").lowercase()
                                if (m in setOf("auto", "subscription", "manual")) {
                                    MmkvManager.encodeSettings(BluCoreBridgeHelper.KEY_BLU_CONNECT_MODE, m)
                                }
                            }
                            if (safeArgs.has("groupId")) {
                                val gid = safeArgs.optString("groupId").trim()
                                if (gid.isNotEmpty()) {
                                    MmkvManager.encodeSettings(BluCoreBridgeHelper.KEY_BLU_TARGET_SUB_ID, gid)
                                }
                            }
                            if (safeArgs.has("guid")) {
                                val g = safeArgs.optString("guid").trim()
                                if (g.isNotEmpty() && MmkvManager.decodeServerConfig(g) != null) {
                                    MmkvManager.setSelectServer(g)
                                }
                            }
                            resolveBridge(id, true, buildStatusPayload())
                        }

                        "connectVpn" -> {
                            val mode = safeArgs.optString("mode", MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_CONNECT_MODE) ?: "auto")
                            val groupId = safeArgs.optString("groupId", MmkvManager.decodeSettingsString(BluCoreBridgeHelper.KEY_BLU_TARGET_SUB_ID) ?: AppConfig.DEFAULT_SUBSCRIPTION_ID)
                            val guid = safeArgs.optString("guid", MmkvManager.getSelectServer().orEmpty())
                            withContext(Dispatchers.Main) {
                                initiateSmartConnect(mode, groupId, guid)
                            }
                            resolveBridge(id, true, JSONObject().put("started", true))
                        }

                        "cancelConnect" -> {
                            withContext(Dispatchers.Main) {
                                cancelActiveConnectionAttempt()
                            }
                            resolveBridge(id, true, JSONObject().put("cancelled", true))
                        }

                        "disconnectVpn" -> {
                            withContext(Dispatchers.Main) {
                                disconnectActiveVpn()
                            }
                            resolveBridge(id, true, JSONObject().put("stopping", true))
                        }

                        "listConfigs" -> {
                            val groupId = safeArgs.optString("groupId", "all")
                            resolveBridge(id, true, BluCoreBridgeHelper.listConfigs(groupId))
                        }

                        "selectConfig" -> {
                            val guid = safeArgs.optString("guid").trim()
                            require(guid.isNotEmpty() && MmkvManager.decodeServerConfig(guid) != null) {
                                "Configuration not found"
                            }
                            MmkvManager.setSelectServer(guid)
                            val st = buildStatusPayload()
                            resolveBridge(id, true, st)
                            emitEvent("status", st)
                        }

                        "importClipboard" -> {
                            val clip = withContext(Dispatchers.Main) {
                                Utils.getClipboard(this@AbinetActivity)
                            }.trim()
                            if (clip.isEmpty()) {
                                resolveBridge(id, false, JSONObject().put("error", "Clipboard is empty"))
                            } else {
                                val res = BluCoreBridgeHelper.importTextDedup(clip, safeArgs.optString("groupId"))
                                resolveBridge(id, true, res)
                                emitStatusEvent()
                            }
                        }

                        "importText" -> {
                            val text = safeArgs.optString("text")
                            val res = BluCoreBridgeHelper.importTextDedup(text, safeArgs.optString("groupId"))
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "scanQr" -> {
                            val groupId = safeArgs.optString("groupId", AppConfig.DEFAULT_SUBSCRIPTION_ID)
                            withContext(Dispatchers.Main) {
                                pendingQrBridgeId = id to groupId
                                qrScannerLauncher.launch(Intent(this@AbinetActivity, ScannerActivity::class.java))
                            }
                        }

                        "importFromFile" -> {
                            val groupId = safeArgs.optString("groupId", AppConfig.DEFAULT_SUBSCRIPTION_ID)
                            withContext(Dispatchers.Main) {
                                pendingFilePick = PendingFilePick(
                                    callId = id,
                                    purpose = FilePickPurpose.IMPORT_CONFIG_OR_QR,
                                    extra = groupId,
                                )
                                openDocumentLauncher.launch(arrayOf("*/*"))
                            }
                        }

                        "getConfigDetail" -> {
                            val guid = safeArgs.optString("guid").trim()
                            val detail = BluCoreBridgeHelper.getConfigDetail(guid)
                                ?: throw IllegalArgumentException("Configuration not found")
                            resolveBridge(id, true, detail)
                        }

                        "saveManualForm" -> {
                            val res = BluCoreBridgeHelper.saveManualFormProfile(safeArgs)
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "generateConfigQr" -> {
                            val guid = safeArgs.optString("guid").trim()
                            val qr = BluCoreBridgeHelper.generateVerifiedQr(applicationContext, guid)
                            resolveBridge(id, true, qr)
                        }

                        "copyConfigs" -> {
                            val guids = jsonArrayToStringList(safeArgs.optJSONArray("guids"))
                            val count = withContext(Dispatchers.Main) {
                                BluCoreBridgeHelper.copyConfigsToClipboard(this@AbinetActivity, guids)
                            }
                            resolveBridge(id, true, JSONObject().put("copied", count))
                        }

                        "deleteConfigs" -> {
                            val guids = jsonArrayToStringList(safeArgs.optJSONArray("guids"))
                            val fromGroup = safeArgs.optString("fromGroupId", "all")
                            val res = BluCoreBridgeHelper.deleteConfigs(guids, fromGroup)
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "transferConfigs" -> {
                            val guids = jsonArrayToStringList(safeArgs.optJSONArray("guids"))
                            val fromGroup = safeArgs.optString("fromGroupId", "all")
                            val toGroup = safeArgs.optString("toGroupId", AppConfig.DEFAULT_SUBSCRIPTION_ID)
                            val keepInSource = safeArgs.optBoolean("keepInSource", false)
                            val res = BluCoreBridgeHelper.transferConfigs(guids, fromGroup, toGroup, keepInSource)
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "sortByPing" -> {
                            val groupId = safeArgs.optString("groupId", "all")
                            val res = BluCoreBridgeHelper.sortByRealPing(groupId)
                            resolveBridge(id, true, res)
                        }

                        "pingConfigs" -> {
                            val explicitGuids = jsonArrayToStringList(safeArgs.optJSONArray("guids"))
                            val groupId = safeArgs.optString("groupId", "all")
                            val guids = if (explicitGuids.isNotEmpty()) {
                                explicitGuids.filter { MmkvManager.decodeServerConfig(it) != null }
                            } else {
                                BluCoreBridgeHelper.listValidUniqueGuidsForGroup(groupId)
                            }
                            if (guids.isEmpty()) {
                                resolveBridge(id, true, JSONObject().put("count", 0))
                            } else {
                                isManualBatchPinging = true
                                val reqId = "blu-ping-${System.currentTimeMillis()}"
                                MessageHelper.sendMsg2TestService(
                                    applicationContext,
                                    TestServiceMessage(
                                        key = AppConfig.MSG_MEASURE_CONFIG_START,
                                        subscriptionId = if (groupId.equals("all", true)) "" else groupId,
                                        serverGuids = guids,
                                        onlyTcp = safeArgs.optBoolean("onlyTcp", false),
                                    ),
                                    requestId = reqId,
                                )
                                resolveBridge(id, true, JSONObject().put("count", guids.size).put("requestId", reqId))
                            }
                        }

                        "cancelPing" -> {
                            isManualBatchPinging = false
                            cancelTestServiceSilently()
                            resolveBridge(id, true, JSONObject().put("cancelled", true))
                        }

                        "getGroupsState" -> {
                            resolveBridge(id, true, BluCoreBridgeHelper.getGroupsState())
                        }

                        "createGroup" -> {
                            val res = BluCoreBridgeHelper.createGroup(safeArgs.optString("name"))
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "renameGroup" -> {
                            val res = BluCoreBridgeHelper.renameGroupOrSub(
                                safeArgs.optString("id"),
                                safeArgs.optString("name"),
                            )
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "deleteGroup" -> {
                            val res = BluCoreBridgeHelper.deleteGroupOrSub(safeArgs.optString("id"))
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "addSubscription" -> {
                            val created = BluCoreBridgeHelper.addSubscription(
                                remarks = safeArgs.optString("remarks"),
                                url = safeArgs.optString("url"),
                                filter = safeArgs.optString("filter"),
                                autoUpdate = safeArgs.optBoolean("autoUpdate", true),
                            )
                            val subId = created.optString("id")
                            if (safeArgs.optBoolean("fetchNow", true) && subId.isNotEmpty()) {
                                runCatching {
                                    val upd = BluCoreBridgeHelper.updateSubscriptionDirect(subId, vpnRunning)
                                    created.put("updateResult", upd)
                                }.onFailure { err ->
                                    created.put("fetchError", err.message ?: "Saved, initial fetch failed")
                                }
                            }
                            resolveBridge(id, true, created)
                            emitStatusEvent()
                        }

                        "renameSubscription" -> {
                            val res = BluCoreBridgeHelper.renameGroupOrSub(
                                safeArgs.optString("id"),
                                safeArgs.optString("remarks"),
                            )
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "deleteSubscription" -> {
                            val res = BluCoreBridgeHelper.deleteGroupOrSub(safeArgs.optString("id"))
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "copySubscriptionUrl" -> {
                            val subId = safeArgs.optString("id")
                            val sub = MmkvManager.decodeSubscription(subId)
                                ?: throw IllegalArgumentException("Subscription not found")
                            require(sub.url.isNotBlank()) { "Subscription has no URL" }
                            withContext(Dispatchers.Main) {
                                Utils.setClipboard(this@AbinetActivity, sub.url)
                            }
                            resolveBridge(id, true, JSONObject().put("copied", true).put("url", sub.url))
                        }

                        "updateSubscription" -> {
                            val subId = safeArgs.optString("id")
                            val res = BluCoreBridgeHelper.updateSubscriptionDirect(subId, vpnRunning)
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "updateAllSubscriptions" -> {
                            val res = BluCoreBridgeHelper.updateAllSubscriptionsDirect(vpnRunning)
                            resolveBridge(id, true, res)
                            emitStatusEvent()
                        }

                        "getSettings" -> {
                            resolveBridge(id, true, BluCoreBridgeHelper.getCoreSettings(applicationContext))
                        }

                        "saveSettings" -> {
                            val updated = BluCoreBridgeHelper.saveCoreSettings(applicationContext, safeArgs)
                            val theme = updated.optString("theme", "dark")
                            withContext(Dispatchers.Main) {
                                applySystemBarsTheme(theme)
                            }
                            resolveBridge(id, true, updated)
                            emitStatusEvent()
                        }

                        "setUiStyle" -> {
                            val updated = BluCoreBridgeHelper.saveCoreSettings(applicationContext, safeArgs)
                            val theme = updated.optString("theme", "dark")
                            withContext(Dispatchers.Main) {
                                applySystemBarsTheme(theme)
                            }
                            resolveBridge(id, true, updated)
                        }

                        "getPerAppProxy" -> {
                            val includeSystem = safeArgs.optBoolean("includeSystem", false)
                            resolveBridge(
                                id,
                                true,
                                BluCoreBridgeHelper.getPerAppProxyState(applicationContext, includeSystem),
                            )
                        }

                        "savePerAppProxy" -> {
                            val enabled = safeArgs.optBoolean("enabled", false)
                            val bypassApps = safeArgs.optBoolean("bypassApps", false)
                            val pkgs = jsonArrayToStringList(safeArgs.optJSONArray("packages"))
                            resolveBridge(
                                id,
                                true,
                                BluCoreBridgeHelper.savePerAppProxyState(enabled, bypassApps, pkgs),
                            )
                        }

                        "getRouting" -> {
                            resolveBridge(id, true, BluCoreBridgeHelper.getRoutingState())
                        }

                        "applyRoutingPreset" -> {
                            val preset = safeArgs.optString("preset", "WHITE_IRAN")
                            resolveBridge(id, true, BluCoreBridgeHelper.applyRoutingPreset(applicationContext, preset))
                        }

                        "saveRoutingRule" -> {
                            resolveBridge(id, true, BluCoreBridgeHelper.saveCustomRoutingRule(safeArgs))
                        }

                        "toggleRoutingRule" -> {
                            val idx = safeArgs.optInt("index", -1)
                            val enabled = safeArgs.optBoolean("enabled", true)
                            resolveBridge(id, true, BluCoreBridgeHelper.toggleRoutingRule(idx, enabled))
                        }

                        "deleteRoutingRule" -> {
                            val idx = safeArgs.optInt("index", -1)
                            resolveBridge(id, true, BluCoreBridgeHelper.deleteRoutingRule(idx))
                        }

                        "getGeoState" -> {
                            resolveBridge(id, true, BluCoreBridgeHelper.getGeoState(applicationContext))
                        }

                        "updateGeoFiles" -> {
                            val src = safeArgs.optString("source", "iran")
                            resolveBridge(
                                id,
                                true,
                                BluCoreBridgeHelper.updateGeoFiles(applicationContext, src, vpnRunning),
                            )
                        }

                        "importGeoFile" -> {
                            val target = safeArgs.optString("target", "geoip.dat")
                            withContext(Dispatchers.Main) {
                                pendingFilePick = PendingFilePick(
                                    callId = id,
                                    purpose = FilePickPurpose.IMPORT_GEO,
                                    extra = target,
                                )
                                openDocumentLauncher.launch(arrayOf("*/*"))
                            }
                        }

                        "getLogs" -> {
                            val maxLines = safeArgs.optInt("maxLines", 220)
                            val text = BluCoreBridgeHelper.readRecentLogs(maxLines)
                            resolveBridge(id, true, JSONObject().put("logs", text))
                        }

                        "clearLogs" -> {
                            BluCoreBridgeHelper.clearLogs()
                            resolveBridge(id, true, JSONObject().put("cleared", true))
                        }

                        "copyLogs" -> {
                            val text = BluCoreBridgeHelper.readRecentLogs(300)
                            withContext(Dispatchers.Main) {
                                Utils.setClipboard(this@AbinetActivity, text)
                            }
                            resolveBridge(id, true, JSONObject().put("copied", true))
                        }

                        "exportBackup" -> {
                            val fileName = "BLUVPN_Backup_${System.currentTimeMillis() / 1000}.zip"
                            withContext(Dispatchers.Main) {
                                pendingBackupExportCallId = id
                                createBackupDocLauncher.launch(fileName)
                            }
                        }

                        "restoreBackup" -> {
                            withContext(Dispatchers.Main) {
                                pendingFilePick = PendingFilePick(
                                    callId = id,
                                    purpose = FilePickPurpose.RESTORE_BACKUP,
                                )
                                openDocumentLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
                            }
                        }

                        else -> {
                            resolveBridge(id, false, JSONObject().put("error", "Unknown bridge method: $method"))
                        }
                    }
                } catch (t: Throwable) {
                    LogUtil.e(AppConfig.TAG, "Bridge method '$method' failed", t)
                    resolveBridge(id, false, JSONObject().put("error", t.message ?: "Operation failed"))
                }
            }
        }

        private fun jsonArrayToStringList(arr: JSONArray?): List<String> {
            if (arr == null) return emptyList()
            val list = ArrayList<String>(arr.length())
            for (i in 0 until arr.length()) {
                val s = arr.optString(i).trim()
                if (s.isNotEmpty()) list.add(s)
            }
            return list
        }
    }
}
