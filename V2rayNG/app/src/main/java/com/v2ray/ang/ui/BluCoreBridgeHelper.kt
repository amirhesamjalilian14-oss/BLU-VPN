package com.v2ray.ang.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import com.tencent.mmkv.MMKV
import com.v2ray.ang.AppConfig
import com.v2ray.ang.BuildConfig
import com.v2ray.ang.core.CoreConfigManager
import com.v2ray.ang.dto.UrlContentRequest
import com.v2ray.ang.dto.entities.ProfileItem
import com.v2ray.ang.dto.entities.RulesetItem
import com.v2ray.ang.dto.entities.SubscriptionCache
import com.v2ray.ang.dto.entities.SubscriptionItem
import com.v2ray.ang.enums.EConfigType
import com.v2ray.ang.enums.RoutingType
import com.v2ray.ang.fmt.Hysteria2Fmt
import com.v2ray.ang.fmt.MasqueFmt
import com.v2ray.ang.fmt.ShadowsocksFmt
import com.v2ray.ang.fmt.SocksFmt
import com.v2ray.ang.fmt.TrojanFmt
import com.v2ray.ang.fmt.VlessFmt
import com.v2ray.ang.fmt.VmessFmt
import com.v2ray.ang.fmt.WireguardFmt
import com.v2ray.ang.handler.AngConfigManager
import com.v2ray.ang.handler.MmkvManager
import com.v2ray.ang.handler.SettingsManager
import com.v2ray.ang.handler.SubscriptionInfoParser
import com.v2ray.ang.util.AppManagerUtil
import com.v2ray.ang.util.HttpUtil
import com.v2ray.ang.util.JsonUtil
import com.v2ray.ang.util.LogUtil
import com.v2ray.ang.util.QRCodeDecoder
import com.v2ray.ang.util.Utils
import com.v2ray.ang.util.ZipUtil
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream

/**
 * Pure helper bridging BLU VPN's UI actions to real v2rayNG managers, Xray-core config builders,
 * MMKV storage, QR encoder/decoder, Geo asset files, Per-App Proxy, Routing, and Backup/Restore.
 *
 * NOTE: Does NOT load or call JNI CoreNativeManager in the UI process (honoring service/AGENTS.md).
 */
internal object BluCoreBridgeHelper {

    const val KEY_BLU_CONNECT_MODE = "blu_connect_mode"           // "auto" | "subscription" | "manual"
    const val KEY_BLU_TARGET_SUB_ID = "blu_target_sub_id"         // selected group/sub for Subscription mode
    const val KEY_BLU_ACTIVE_VIEW_GROUP = "blu_active_view_group" // "all" or groupId
    const val KEY_BLU_THEME = "blu_ui_theme"                      // "dark" | "light"
    const val KEY_BLU_LANG = "blu_ui_lang"                        // "fa" | "en"
    const val KEY_BLU_LITE_MODE = "blu_ui_lite_mode"              // Boolean
    const val KEY_BLU_ROUTING_PRESET = "blu_routing_preset"       // "WHITE_IRAN" | "GLOBAL" | "BLACK" | "WHITE"
    const val KEY_BLU_GEO_SOURCE = "blu_geo_source"               // "iran" | "loyalsoldier" | "russia"
    private const val KEY_SUB_USAGE_PREFIX = "blu_sub_usage_"     // JSON usage metadata per subId
    private const val KEY_STABILITY_PREFIX = "blu_srv_stab_"      // JSON ok/fail counter per guid

    fun ensureDefaults(context: Context) {
        ensureDefaultGroup()
        val preset = MmkvManager.decodeSettingsString(KEY_BLU_ROUTING_PRESET)
        if (preset.isNullOrBlank()) {
            MmkvManager.encodeSettings(KEY_BLU_ROUTING_PRESET, RoutingType.WHITE_IRAN.name)
        }
        val mode = MmkvManager.decodeSettingsString(KEY_BLU_CONNECT_MODE)
        if (mode.isNullOrBlank()) {
            MmkvManager.encodeSettings(KEY_BLU_CONNECT_MODE, "auto")
        }
        val geoSrc = MmkvManager.decodeSettingsString(KEY_BLU_GEO_SOURCE)
        if (geoSrc.isNullOrBlank()) {
            MmkvManager.encodeSettings(KEY_BLU_GEO_SOURCE, "iran")
        }
        if (MmkvManager.decodeSettingsString(AppConfig.PREF_DOMESTIC_DNS).isNullOrBlank()) {
            MmkvManager.encodeSettings(AppConfig.PREF_DOMESTIC_DNS, "https://dns.403.online/dns-query")
        }
    }

    /**
     * Ensures the built-in "Default" group exists with exact display name "Default".
     */
    fun ensureDefaultGroup(): String {
        val defaultId = AppConfig.DEFAULT_SUBSCRIPTION_ID
        val existing = MmkvManager.decodeSubscription(defaultId)
        if (existing == null) {
            MmkvManager.encodeSubscription(
                defaultId,
                SubscriptionItem(
                    remarks = "Default",
                    url = "",
                    enabled = true,
                )
            )
        } else if (existing.remarks.isBlank() || existing.remarks == "default_group") {
            existing.remarks = "Default"
            MmkvManager.encodeSubscription(defaultId, existing)
        }
        return defaultId
    }

    fun resolveTargetGroupForImport(requestedGroupId: String?): String {
        val defaultId = ensureDefaultGroup()
        val trimmed = requestedGroupId?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.equals("all", ignoreCase = true)) {
            return defaultId
        }
        return if (MmkvManager.decodeSubscription(trimmed) != null) trimmed else defaultId
    }

    private fun computeIdentityKey(guid: String, profile: ProfileItem): Any {
        return if (profile.configType == EConfigType.CUSTOM) {
            val raw = MmkvManager.decodeServerRaw(guid)?.trim().orEmpty()
            if (raw.isNotEmpty()) "CUSTOM::$raw" else profile.duplicateIdentity()
        } else {
            profile.duplicateIdentity()
        }
    }

    private fun buildGroupMembershipMap(): Pair<Map<String, String>, Map<String, MutableList<String>>> {
        ensureDefaultGroup()
        val subs = MmkvManager.decodeSubscriptions()
        val groupNames = LinkedHashMap<String, String>()
        val guidGroups = HashMap<String, MutableList<String>>()
        for (cache in subs) {
            val gid = cache.guid
            val name = if (gid == AppConfig.DEFAULT_SUBSCRIPTION_ID &&
                (cache.subscription.remarks.isBlank() || cache.subscription.remarks == "default_group")
            ) {
                "Default"
            } else {
                cache.subscription.remarks.ifBlank { gid }
            }
            groupNames[gid] = name
            val list = MmkvManager.decodeServerList(gid)
            for (srvGuid in list) {
                val bucket = guidGroups.getOrPut(srvGuid) { mutableListOf() }
                if (!bucket.contains(gid)) {
                    bucket.add(gid)
                }
            }
        }
        return groupNames to guidGroups
    }

    /**
     * Lists groups & subscriptions with counts and optional usage info.
     */
    fun getGroupsState(): JSONObject {
        ensureDefaultGroup()
        val subs = MmkvManager.decodeSubscriptions()
        val groupsArr = JSONArray()
        val subscriptionsArr = JSONArray()
        val allUniqueCount = listValidUniqueGuidsForGroup("all").size

        for (cache in subs) {
            val gid = cache.guid
            val sub = cache.subscription
            val isDefault = gid == AppConfig.DEFAULT_SUBSCRIPTION_ID
            val isRemoteSub = !isDefault && sub.url.isNotBlank()
            val serverGuids = MmkvManager.decodeServerList(gid).distinct().filter {
                MmkvManager.decodeServerConfig(it) != null
            }
            val displayName = if (isDefault && (sub.remarks.isBlank() || sub.remarks == "default_group")) {
                "Default"
            } else {
                sub.remarks.ifBlank { "Group" }
            }
            val usageJson = MmkvManager.decodeSettingsString(KEY_SUB_USAGE_PREFIX + gid)
                ?.let { runCatching { JSONObject(it) }.getOrNull() }

            val item = JSONObject().apply {
                put("id", gid)
                put("remarks", displayName)
                put("url", sub.url)
                put("isDefault", isDefault)
                put("isSubscription", isRemoteSub)
                put("enabled", sub.enabled)
                put("autoUpdate", sub.autoUpdate)
                put("filter", sub.filter ?: "")
                put("lastUpdated", sub.lastUpdated)
                put("count", serverGuids.size)
                if (usageJson != null) {
                    put("usage", usageJson)
                } else {
                    put("usage", JSONObject.NULL)
                }
            }
            groupsArr.put(item)
            if (isRemoteSub) {
                subscriptionsArr.put(item)
            }
        }

        return JSONObject().apply {
            put("allCount", allUniqueCount)
            put("defaultGroupId", AppConfig.DEFAULT_SUBSCRIPTION_ID)
            put("activeViewGroup", MmkvManager.decodeSettingsString(KEY_BLU_ACTIVE_VIEW_GROUP) ?: "all")
            put("groups", groupsArr)
            put("subscriptions", subscriptionsArr)
        }
    }

    /**
     * Returns unique valid GUIDs for either "all" (deduplicated across all groups) or a specific group.
     */
    fun listValidUniqueGuidsForGroup(groupId: String?): List<String> {
        ensureDefaultGroup()
        val target = groupId?.trim().orEmpty()
        val rawGuids = if (target.isEmpty() || target.equals("all", ignoreCase = true)) {
            MmkvManager.decodeAllServerList()
        } else {
            MmkvManager.decodeServerList(target)
        }
        val seenGuids = HashSet<String>()
        val seenIdentities = HashSet<Any>()
        val result = ArrayList<String>()
        val dedupByIdentity = target.isEmpty() || target.equals("all", ignoreCase = true)

        for (guid in rawGuids) {
            if (!seenGuids.add(guid)) continue
            val profile = MmkvManager.decodeServerConfig(guid) ?: continue
            if (dedupByIdentity) {
                val idKey = computeIdentityKey(guid, profile)
                if (!seenIdentities.add(idKey)) continue
            }
            result.add(guid)
        }
        return result
    }

    /**
     * Lists configs for the UI ("all" shows all configs without duplicates while preserving all group memberships).
     */
    fun listConfigs(groupId: String?): JSONObject {
        val viewGroup = groupId?.trim().takeUnless { it.isNullOrEmpty() } ?: "all"
        MmkvManager.encodeSettings(KEY_BLU_ACTIVE_VIEW_GROUP, viewGroup)

        val (groupNames, guidGroups) = buildGroupMembershipMap()
        val selectedGuid = MmkvManager.getSelectServer().orEmpty()
        val rawList = if (viewGroup.equals("all", ignoreCase = true)) {
            MmkvManager.decodeAllServerList()
        } else {
            MmkvManager.decodeServerList(viewGroup)
        }

        val itemsArr = JSONArray()
        val seenGuids = HashSet<String>()
        val identityOwnerIndex = HashMap<Any, JSONObject>()

        for (guid in rawList) {
            if (!seenGuids.add(guid)) continue
            val profile = MmkvManager.decodeServerConfig(guid) ?: continue
            val idKey = computeIdentityKey(guid, profile)

            // In "all" view, if an identical config happens to exist under another legacy GUID,
            // merge its group memberships onto the first card instead of showing duplicates.
            if (viewGroup.equals("all", ignoreCase = true)) {
                val existingCard = identityOwnerIndex[idKey]
                if (existingCard != null) {
                    val existingGids = existingCard.optJSONArray("groupIds") ?: JSONArray()
                    val existingGnames = existingCard.optJSONArray("groupNames") ?: JSONArray()
                    val existingSet = HashSet<String>()
                    for (i in 0 until existingGids.length()) {
                        existingSet.add(existingGids.optString(i))
                    }
                    val extraGroups = guidGroups[guid].orEmpty()
                    for (eg in extraGroups) {
                        if (existingSet.add(eg)) {
                            existingGids.put(eg)
                            existingGnames.put(groupNames[eg] ?: eg)
                        }
                    }
                    if (guid == selectedGuid) {
                        existingCard.put("selected", true)
                    }
                    continue
                }
            }

            val aff = MmkvManager.decodeServerAffiliationInfo(guid)
            val rawDelay = aff?.testDelayMillis ?: 0L
            val memberGroupIds = (guidGroups[guid] ?: mutableListOf(profile.subscriptionId.ifBlank {
                AppConfig.DEFAULT_SUBSCRIPTION_ID
            })).distinct()

            val gidsArr = JSONArray()
            val gnamesArr = JSONArray()
            for (mg in memberGroupIds) {
                gidsArr.put(mg)
                gnamesArr.put(groupNames[mg] ?: mg)
            }

            val stab = getStabilityStats(guid)
            val card = JSONObject().apply {
                put("guid", guid)
                put("remarks", profile.remarks.ifBlank { profile.server ?: profile.configType.name })
                put("protocol", profile.configType.name)
                put("protocolScheme", profile.configType.protocolScheme)
                put("server", profile.server ?: "")
                put("serverPort", profile.serverPort ?: "")
                put("network", profile.network ?: "")
                put("security", profile.security ?: "")
                put("sni", profile.sni ?: "")
                put("description", profile.description ?: AngConfigManager.generateDescription(profile))
                put("selected", guid == selectedGuid)
                put("delayMillis", if (rawDelay == 0L) JSONObject.NULL else rawDelay)
                put("groupIds", gidsArr)
                put("groupNames", gnamesArr)
                put("okCount", stab.first)
                put("failCount", stab.second)
            }
            itemsArr.put(card)
            if (viewGroup.equals("all", ignoreCase = true)) {
                identityOwnerIndex[idKey] = card
            }
        }

        return JSONObject().apply {
            put("viewGroup", viewGroup)
            put("selectedGuid", selectedGuid)
            put("items", itemsArr)
            put("groupsState", getGroupsState())
        }
    }

    /**
     * Imports configs from raw text (multi-line URIs, Base64, Custom JSON, WireGuard .conf)
     * into targetGroupId (defaults to "Default"), preventing duplicates via ProfileItem.duplicateIdentity()
     * while preserving multi-group membership when a config already exists in another group.
     */
    fun importTextDedup(rawText: String?, requestedGroupId: String?): JSONObject {
        val cleaned = rawText?.trim().orEmpty()
        if (cleaned.isEmpty()) {
            return JSONObject().apply {
                put("added", 0)
                put("linkedExisting", 0)
                put("duplicatesSkipped", 0)
                put("subscriptionsAdded", 0)
            }
        }

        val targetGroupId = resolveTargetGroupForImport(requestedGroupId)
        val beforeAllList = MmkvManager.decodeAllServerList()
        val beforeAllSet = beforeAllList.toHashSet()
        val beforeTargetSet = MmkvManager.decodeServerList(targetGroupId).toHashSet()

        // Map existing canonical identity -> existing GUID across ALL groups
        val identityToCanonicalGuid = LinkedHashMap<Any, String>()
        for (existingGuid in beforeAllList) {
            val prof = MmkvManager.decodeServerConfig(existingGuid) ?: continue
            val key = computeIdentityKey(existingGuid, prof)
            identityToCanonicalGuid.putIfAbsent(key, existingGuid)
        }

        val (rawCount, subCount) = AngConfigManager.importBatchConfig(cleaned, targetGroupId, true)

        val currentTargetList = MmkvManager.decodeServerList(targetGroupId)
        val finalTargetList = ArrayList<String>(currentTargetList.size)
        val finalTargetSeen = HashSet<String>()

        var addedNew = 0
        var linkedExisting = 0
        var duplicatesSkipped = 0

        for (guid in currentTargetList) {
            if (beforeAllSet.contains(guid)) {
                if (finalTargetSeen.add(guid)) {
                    finalTargetList.add(guid)
                }
                continue
            }

            val newProf = MmkvManager.decodeServerConfig(guid)
            if (newProf == null) {
                continue
            }
            val key = computeIdentityKey(guid, newProf)
            val canonicalGuid = identityToCanonicalGuid[key]

            if (canonicalGuid != null && canonicalGuid != guid) {
                // Remove redundant newly-created payload and link/keep canonicalGuid instead
                MmkvManager.removeServer(guid)
                if (beforeTargetSet.contains(canonicalGuid) || !finalTargetSeen.add(canonicalGuid)) {
                    duplicatesSkipped++
                } else {
                    finalTargetList.add(canonicalGuid)
                    linkedExisting++
                }
            } else {
                identityToCanonicalGuid[key] = guid
                if (finalTargetSeen.add(guid)) {
                    finalTargetList.add(guid)
                    addedNew++
                }
            }
        }

        MmkvManager.encodeServerList(finalTargetList, targetGroupId)
        if (MmkvManager.getSelectServer().isNullOrBlank()) {
            finalTargetList.firstOrNull()?.let { MmkvManager.setSelectServer(it) }
        }

        return JSONObject().apply {
            put("targetGroupId", targetGroupId)
            put("rawParsed", rawCount)
            put("added", addedNew + linkedExisting)
            put("addedBrandNew", addedNew)
            put("linkedExisting", linkedExisting)
            put("duplicatesSkipped", duplicatesSkipped)
            put("subscriptionsAdded", subCount)
        }
    }

    /**
     * Reads full editable fields of a ProfileItem for the Manual Config Editor modal.
     */
    fun getConfigDetail(guid: String): JSONObject? {
        val p = MmkvManager.decodeServerConfig(guid) ?: return null
        val (_, guidGroups) = buildGroupMembershipMap()
        val memberGroupIds = guidGroups[guid] ?: mutableListOf(
            p.subscriptionId.ifBlank { AppConfig.DEFAULT_SUBSCRIPTION_ID }
        )
        return JSONObject().apply {
            put("guid", guid)
            put("configType", p.configType.name)
            put("remarks", p.remarks)
            put("server", p.server ?: "")
            put("serverPort", p.serverPort ?: "")
            put("password", p.password ?: "")
            put("method", p.method ?: "")
            put("flow", p.flow ?: "")
            put("username", p.username ?: "")
            put("network", p.network ?: "tcp")
            put("headerType", p.headerType ?: "none")
            put("host", p.host ?: "")
            put("path", p.path ?: "")
            put("serviceName", p.serviceName ?: "")
            put("authority", p.authority ?: "")
            put("mode", p.mode ?: "")
            put("xhttpMode", p.xhttpMode ?: "")
            put("xhttpExtra", p.xhttpExtra ?: "")
            put("security", p.security ?: "")
            put("sni", p.sni ?: "")
            put("alpn", p.alpn ?: "")
            put("fingerPrint", p.fingerPrint ?: "")
            put("insecure", p.insecure == true)
            put("publicKey", p.publicKey ?: "")
            put("shortId", p.shortId ?: "")
            put("spiderX", p.spiderX ?: "")
            put("secretKey", p.secretKey ?: "")
            put("preSharedKey", p.preSharedKey ?: "")
            put("localAddress", p.localAddress ?: "")
            put("reserved", p.reserved ?: "")
            put("mtu", p.mtu ?: 1420)
            put("obfsPassword", p.obfsPassword ?: "")
            put("pinSHA256", p.pinnedCA256 ?: "")
            put("portHopping", p.portHopping ?: "")
            put("portHoppingInterval", p.portHoppingInterval ?: "")
            put("rawJson", if (p.configType == EConfigType.CUSTOM) (MmkvManager.decodeServerRaw(guid) ?: "") else "")
            put("groupIds", JSONArray(memberGroupIds))
        }
    }

    /**
     * Creates or updates a structured manual server profile in MMKV.
     */
    fun saveManualFormProfile(args: JSONObject): JSONObject {
        val editingGuid = args.optString("guid").trim()
        val isEdit = editingGuid.isNotEmpty() && MmkvManager.decodeServerConfig(editingGuid) != null
        val targetGroupId = resolveTargetGroupForImport(args.optString("groupId"))

        val typeStr = args.optString("configType", "VLESS").uppercase()
        val configType = runCatching { EConfigType.valueOf(typeStr) }.getOrDefault(EConfigType.VLESS)

        val base = if (isEdit) {
            MmkvManager.decodeServerConfig(editingGuid)?.copy(configType = configType)
                ?: ProfileItem.create(configType)
        } else {
            ProfileItem.create(configType)
        }

        val serverHost = args.optString("server").trim()
        val serverPort = args.optString("serverPort").trim()
        require(serverHost.isNotEmpty()) { "Server address is required" }
        val portNum = serverPort.toIntOrNull()
        require(portNum != null && portNum in 1..65535) { "Valid port (1-65535) is required" }

        base.remarks = args.optString("remarks").trim().ifEmpty { "$serverHost:$serverPort" }
        base.server = serverHost
        base.serverPort = serverPort
        base.password = args.optString("password").trim().takeIf { it.isNotEmpty() }
        base.method = args.optString("method").trim().takeIf { it.isNotEmpty() }
        base.flow = args.optString("flow").trim().takeIf { it.isNotEmpty() }
        base.username = args.optString("username").trim().takeIf { it.isNotEmpty() }
        base.network = args.optString("network", "tcp").trim().ifEmpty { "tcp" }
        base.headerType = args.optString("headerType").trim().takeIf { it.isNotEmpty() }
        base.host = args.optString("host").trim().takeIf { it.isNotEmpty() }
        base.path = args.optString("path").trim().takeIf { it.isNotEmpty() }
        base.serviceName = args.optString("serviceName").trim().takeIf { it.isNotEmpty() }
        base.authority = args.optString("authority").trim().takeIf { it.isNotEmpty() }
        base.mode = args.optString("mode").trim().takeIf { it.isNotEmpty() }
        base.xhttpMode = args.optString("xhttpMode").trim().takeIf { it.isNotEmpty() }
        base.xhttpExtra = args.optString("xhttpExtra").trim().takeIf { it.isNotEmpty() }
        base.security = args.optString("security").trim().takeIf { it.isNotEmpty() && it != "none" }
        base.sni = args.optString("sni").trim().takeIf { it.isNotEmpty() }
        base.alpn = args.optString("alpn").trim().takeIf { it.isNotEmpty() }
        base.fingerPrint = args.optString("fingerPrint").trim().takeIf { it.isNotEmpty() }
        base.insecure = args.optBoolean("insecure", false)
        base.publicKey = args.optString("publicKey").trim().takeIf { it.isNotEmpty() }
        base.shortId = args.optString("shortId").trim().takeIf { it.isNotEmpty() }
        base.spiderX = args.optString("spiderX").trim().takeIf { it.isNotEmpty() }
        base.secretKey = args.optString("secretKey").trim().takeIf { it.isNotEmpty() }
        base.preSharedKey = args.optString("preSharedKey").trim().takeIf { it.isNotEmpty() }
        base.localAddress = args.optString("localAddress").trim().takeIf { it.isNotEmpty() }
        base.reserved = args.optString("reserved").trim().takeIf { it.isNotEmpty() }
        if (args.has("mtu")) {
            base.mtu = args.optInt("mtu", 1420).coerceIn(1280, 9000)
        }
        base.obfsPassword = args.optString("obfsPassword").trim().takeIf { it.isNotEmpty() }
        base.pinnedCA256 = args.optString("pinSHA256").trim().takeIf { it.isNotEmpty() }
        base.portHopping = args.optString("portHopping").trim().takeIf { it.isNotEmpty() }
        base.portHoppingInterval = args.optString("portHoppingInterval").trim().takeIf { it.isNotEmpty() }
        if (!isEdit) {
            base.subscriptionId = targetGroupId
        }
        base.description = AngConfigManager.generateDescription(base)

        if (!isEdit) {
            // Check duplicate identity across all groups before creating a brand-new GUID
            val candidateId = base.duplicateIdentity()
            for (existingGuid in MmkvManager.decodeAllServerList()) {
                val existingProf = MmkvManager.decodeServerConfig(existingGuid) ?: continue
                if (existingProf.duplicateIdentity() == candidateId) {
                    val targetList = MmkvManager.decodeServerList(targetGroupId)
                    val alreadyInTarget = targetList.contains(existingGuid)
                    if (!alreadyInTarget) {
                        targetList.add(0, existingGuid)
                        MmkvManager.encodeServerList(targetList, targetGroupId)
                    }
                    return JSONObject().apply {
                        put("guid", existingGuid)
                        put("created", false)
                        put("duplicate", alreadyInTarget)
                        put("linkedExisting", !alreadyInTarget)
                    }
                }
            }
        }

        val savedGuid = MmkvManager.encodeServerConfig(if (isEdit) editingGuid else "", base)
        val groupList = MmkvManager.decodeServerList(targetGroupId)
        if (!groupList.contains(savedGuid)) {
            groupList.add(0, savedGuid)
            MmkvManager.encodeServerList(groupList, targetGroupId)
        }
        if (MmkvManager.getSelectServer().isNullOrBlank()) {
            MmkvManager.setSelectServer(savedGuid)
        }

        return JSONObject().apply {
            put("guid", savedGuid)
            put("created", !isEdit)
            put("duplicate", false)
            put("linkedExisting", false)
        }
    }

    /**
     * Formats a config into its standard share URI (or full Xray JSON for CUSTOM configs).
     */
    fun buildShareString(context: Context, guid: String): String {
        val config = MmkvManager.decodeServerConfig(guid) ?: return ""
        return try {
            when (config.configType) {
                EConfigType.VMESS -> config.configType.protocolScheme + VmessFmt.toUri(config)
                EConfigType.SHADOWSOCKS -> config.configType.protocolScheme + ShadowsocksFmt.toUri(config)
                EConfigType.SOCKS -> config.configType.protocolScheme + SocksFmt.toUri(config)
                EConfigType.VLESS -> config.configType.protocolScheme + VlessFmt.toUri(config)
                EConfigType.TROJAN -> config.configType.protocolScheme + TrojanFmt.toUri(config)
                EConfigType.WIREGUARD -> config.configType.protocolScheme + WireguardFmt.toUri(config)
                EConfigType.HYSTERIA2 -> config.configType.protocolScheme + Hysteria2Fmt.toUri(config)
                EConfigType.MASQUE -> config.configType.protocolScheme + MasqueFmt.toUri(config)
                EConfigType.CUSTOM -> {
                    MmkvManager.decodeServerRaw(guid)?.takeIf { it.isNotBlank() }
                        ?: CoreConfigManager.getV2rayConfig(context, guid).let { if (it.status) it.content else "" }
                }
                else -> {
                    CoreConfigManager.getV2rayConfig(context, guid).let { if (it.status) it.content else "" }
                }
            }
        } catch (e: Exception) {
            LogUtil.e(AppConfig.TAG, "Failed to build share URI for $guid", e)
            ""
        }
    }

    fun copyConfigsToClipboard(context: Context, guids: List<String>): Int {
        val lines = ArrayList<String>()
        for (guid in guids.distinct()) {
            val s = buildShareString(context, guid).trim()
            if (s.isNotEmpty()) {
                lines.add(s)
            }
        }
        if (lines.isNotEmpty()) {
            Utils.setClipboard(context, lines.joinToString("\n"))
        }
        return lines.size
    }

    /**
     * Generates a QR PNG for the config AND verifies it immediately with real QRCodeDecoder.syncDecodeQRCode!
     */
    fun generateVerifiedQr(context: Context, guid: String): JSONObject {
        val content = buildShareString(context, guid).trim()
        require(content.isNotEmpty()) { "Unable to serialize config link" }
        require(content.length <= 2900) { "Config payload is too large for a single QR code" }

        val bitmap = QRCodeDecoder.createQRCode(content, 640)
            ?: throw IllegalStateException("QR encoder returned null bitmap")

        // Requirement 10: Verify generated QR bitmap using the real QRCodeDecoder
        val decodedBack = QRCodeDecoder.syncDecodeQRCode(bitmap)
        val verified = decodedBack == content
        if (!verified) {
            bitmap.recycle()
            throw IllegalStateException("QR verification failed via QRCodeDecoder")
        }

        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        bitmap.recycle()
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)

        return JSONObject().apply {
            put("guid", guid)
            put("uri", content)
            put("verified", true)
            put("dataUrl", "data:image/png;base64,$b64")
        }
    }

    fun decodeQrFromStream(inputStream: InputStream): String? {
        val bytes = inputStream.readBytes()
        if (bytes.isEmpty()) return null
        val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
        return try {
            QRCodeDecoder.syncDecodeQRCode(bmp)
        } finally {
            bmp.recycle()
        }
    }

    /**
     * Multi-group-aware config deletion:
     * - If fromGroupId == "all", removes from ALL groups and deletes profile payload.
     * - If fromGroupId is a specific group, removes from that group and ONLY deletes the profile payload
     *   if no other group still contains that GUID!
     */
    fun deleteConfigs(guids: List<String>, fromGroupId: String?): JSONObject {
        val targetSet = guids.map { it.trim() }.filter { it.isNotEmpty() }.toHashSet()
        if (targetSet.isEmpty()) {
            return JSONObject().put("deleted", 0)
        }

        val subs = MmkvManager.decodeSubscriptions()
        val fromAll = fromGroupId.isNullOrBlank() || fromGroupId.equals("all", ignoreCase = true)

        if (fromAll) {
            for (cache in subs) {
                val list = MmkvManager.decodeServerList(cache.guid)
                if (list.removeAll(targetSet)) {
                    MmkvManager.encodeServerList(list, cache.guid)
                }
            }
            for (g in targetSet) {
                MmkvManager.removeServer(g)
            }
        } else {
            val gid = fromGroupId!!.trim()
            val list = MmkvManager.decodeServerList(gid)
            if (list.removeAll(targetSet)) {
                MmkvManager.encodeServerList(list, gid)
            }

            // Check which GUIDs are still referenced by any remaining group
            val stillReferenced = HashMap<String, String>()
            for (cache in subs) {
                if (cache.guid == gid) continue
                for (srv in MmkvManager.decodeServerList(cache.guid)) {
                    if (targetSet.contains(srv)) {
                        stillReferenced.putIfAbsent(srv, cache.guid)
                    }
                }
            }
            for (g in targetSet) {
                val otherGroup = stillReferenced[g]
                if (otherGroup == null) {
                    MmkvManager.removeServer(g)
                } else {
                    val prof = MmkvManager.decodeServerConfig(g)
                    if (prof != null && prof.subscriptionId == gid) {
                        prof.subscriptionId = otherGroup
                        MmkvManager.encodeServerConfig(g, prof)
                    }
                }
            }
        }

        // Ensure selected server points to an existing config if the selected one was deleted
        val currentSel = MmkvManager.getSelectServer()
        if (currentSel != null && MmkvManager.decodeServerConfig(currentSel) == null) {
            val fallback = listValidUniqueGuidsForGroup("all").firstOrNull()
            if (fallback != null) {
                MmkvManager.setSelectServer(fallback)
            }
        }

        return JSONObject().apply {
            put("deleted", targetSet.size)
        }
    }

    /**
     * Transfers configs to another group:
     * - keepInSource = false -> Move from source group to destination group
     * - keepInSource = true  -> Add membership to destination group while keeping source group membership
     */
    fun transferConfigs(
        guids: List<String>,
        fromGroupId: String?,
        toGroupId: String,
        keepInSource: Boolean,
    ): JSONObject {
        val destId = resolveTargetGroupForImport(toGroupId)
        val cleanGuids = guids.map { it.trim() }.filter {
            it.isNotEmpty() && MmkvManager.decodeServerConfig(it) != null
        }.distinct()

        val destList = MmkvManager.decodeServerList(destId)
        val destExistingIdentities = HashMap<Any, String>()
        for (dg in destList) {
            val dp = MmkvManager.decodeServerConfig(dg) ?: continue
            destExistingIdentities[computeIdentityKey(dg, dp)] = dg
        }

        var transferred = 0
        for (g in cleanGuids) {
            if (destList.contains(g)) continue
            val prof = MmkvManager.decodeServerConfig(g) ?: continue
            val idKey = computeIdentityKey(g, prof)
            if (destExistingIdentities.containsKey(idKey)) continue
            destList.add(g)
            destExistingIdentities[idKey] = g
            transferred++
        }
        MmkvManager.encodeServerList(destList, destId)

        if (!keepInSource && !fromGroupId.isNullOrBlank() &&
            !fromGroupId.equals("all", ignoreCase = true) && fromGroupId != destId
        ) {
            val srcList = MmkvManager.decodeServerList(fromGroupId)
            if (srcList.removeAll(cleanGuids.toHashSet())) {
                MmkvManager.encodeServerList(srcList, fromGroupId)
            }
            for (g in cleanGuids) {
                val prof = MmkvManager.decodeServerConfig(g)
                if (prof != null && prof.subscriptionId == fromGroupId) {
                    prof.subscriptionId = destId
                    MmkvManager.encodeServerConfig(g, prof)
                }
            }
        }

        return JSONObject().apply {
            put("transferred", transferred)
            put("toGroupId", destId)
            put("keepInSource", keepInSource)
        }
    }

    /**
     * Sorts configs in a group (or across all groups when "all") by real ping ascending:
     * responsive (> 0 ms) first, untested (0 ms) second, failed (< 0 ms) last.
     */
    fun sortByRealPing(groupId: String?): JSONObject {
        val comparator = Comparator<String> { a, b ->
            val da = MmkvManager.decodeServerAffiliationInfo(a)?.testDelayMillis ?: 0L
            val db = MmkvManager.decodeServerAffiliationInfo(b)?.testDelayMillis ?: 0L
            val rankA = when {
                da > 0L -> 0
                da == 0L -> 1
                else -> 2
            }
            val rankB = when {
                db > 0L -> 0
                db == 0L -> 1
                else -> 2
            }
            if (rankA != rankB) rankA.compareTo(rankB) else da.compareTo(db)
        }

        val target = groupId?.trim().orEmpty()
        if (target.isEmpty() || target.equals("all", ignoreCase = true)) {
            for (cache in MmkvManager.decodeSubscriptions()) {
                val list = MmkvManager.decodeServerList(cache.guid)
                if (list.size > 1) {
                    list.sortWith(comparator)
                    MmkvManager.encodeServerList(list, cache.guid)
                }
            }
        } else {
            val list = MmkvManager.decodeServerList(target)
            if (list.size > 1) {
                list.sortWith(comparator)
                MmkvManager.encodeServerList(list, target)
            }
        }
        return JSONObject().put("sorted", true)
    }

    /**
     * Manual Group CRUD (Default group is protected from deletion).
     */
    fun createGroup(name: String): JSONObject {
        val cleanName = name.trim()
        require(cleanName.isNotEmpty()) { "Group name is required" }
        val id = Utils.getUuid()
        MmkvManager.encodeSubscription(
            id,
            SubscriptionItem(
                remarks = cleanName,
                url = "",
                enabled = true,
            )
        )
        return JSONObject().apply {
            put("id", id)
            put("remarks", cleanName)
        }
    }

    fun renameGroupOrSub(id: String, newName: String): JSONObject {
        val cleanName = newName.trim()
        require(cleanName.isNotEmpty()) { "Name cannot be empty" }
        val item = MmkvManager.decodeSubscription(id)
            ?: throw IllegalArgumentException("Group/Subscription not found")
        item.remarks = if (id == AppConfig.DEFAULT_SUBSCRIPTION_ID) "Default" else cleanName
        MmkvManager.encodeSubscription(id, item)
        return JSONObject().apply {
            put("id", id)
            put("remarks", item.remarks)
        }
    }

    fun deleteGroupOrSub(id: String): JSONObject {
        require(id != AppConfig.DEFAULT_SUBSCRIPTION_ID) { "Default group cannot be deleted" }
        val guidsInGroup = MmkvManager.decodeServerList(id).toList()
        // Safely detach configs from this group first (preserving any config also belonging to Default or other groups!)
        deleteConfigs(guidsInGroup, id)
        MmkvManager.removeSubscription(id)
        MmkvManager.encodeSettings(KEY_SUB_USAGE_PREFIX + id, "")

        if (MmkvManager.decodeSettingsString(KEY_BLU_ACTIVE_VIEW_GROUP) == id) {
            MmkvManager.encodeSettings(KEY_BLU_ACTIVE_VIEW_GROUP, "all")
        }
        if (MmkvManager.decodeSettingsString(KEY_BLU_TARGET_SUB_ID) == id) {
            MmkvManager.encodeSettings(KEY_BLU_TARGET_SUB_ID, AppConfig.DEFAULT_SUBSCRIPTION_ID)
        }
        ensureDefaultGroup()
        return JSONObject().put("deletedId", id)
    }

    /**
     * Subscription Management (Kotlin direct HTTP via HttpUtil — ZERO public CORS proxies!).
     */
    fun addSubscription(remarks: String, url: String, filter: String = "", autoUpdate: Boolean = true): JSONObject {
        val cleanName = remarks.trim()
        val cleanUrl = url.trim()
        require(cleanName.isNotEmpty()) { "Subscription name is required" }
        require(Utils.isValidUrl(cleanUrl) && (cleanUrl.startsWith("http://") || cleanUrl.startsWith("https://"))) {
            "Valid http:// or https:// subscription URL is required"
        }

        val id = Utils.getUuid()
        val item = SubscriptionItem(
            remarks = cleanName,
            url = cleanUrl,
            enabled = true,
            autoUpdate = autoUpdate,
            filter = filter.trim().takeIf { it.isNotEmpty() },
        )
        MmkvManager.encodeSubscription(id, item)
        return JSONObject().apply {
            put("id", id)
            put("remarks", cleanName)
            put("url", cleanUrl)
        }
    }

    /**
     * Fetches and updates a single subscription directly in Kotlin without touching manual groups/configs.
     */
    fun updateSubscriptionDirect(subId: String, vpnConnected: Boolean): JSONObject {
        ensureDefaultGroup()
        val sub = MmkvManager.decodeSubscription(subId)
            ?: throw IllegalArgumentException("Subscription not found")
        require(sub.url.isNotBlank()) { "Selected group does not have a subscription URL" }

        val targetUrl = HttpUtil.toIdnUrl(sub.url)
        val userAgent = sub.userAgent?.takeIf { it.isNotBlank() } ?: "v2rayNG/${BuildConfig.VERSION_NAME}"

        var capturedHeaders: okhttp3.Headers? = null
        var fetchedBody = ""
        if (vpnConnected) {
            val httpPort = SettingsManager.getHttpPort()
            if (httpPort > 0) {
                fetchedBody = runCatching {
                    HttpUtil.getUrlContentWithUserAgent(
                        UrlContentRequest(
                            url = targetUrl,
                            timeout = 15000,
                            httpPort = httpPort,
                            userAgent = userAgent,
                        )
                    ) { hdrs ->
                        capturedHeaders = hdrs
                    }
                }.getOrDefault("")
            }
        }
        if (fetchedBody.isBlank()) {
            fetchedBody = HttpUtil.getUrlContentWithUserAgent(
                UrlContentRequest(
                    url = targetUrl,
                    timeout = 15000,
                    httpPort = 0,
                    userAgent = userAgent,
                )
            ) { hdrs ->
                capturedHeaders = hdrs
            }
        }

        val body = fetchedBody.trim()
        if (body.isEmpty()) {
            throw IllegalStateException("Empty or unreachable subscription response")
        }

        // Parse Subscription-Userinfo header if present
        capturedHeaders?.let { hdrs ->
            val rawUserInfo = hdrs["subscription-userinfo"]
            val rawTitle = hdrs["profile-title"]
            val rawSupport = hdrs["support-url"]
            val rawWebPage = hdrs["profile-web-page-url"]
            SubscriptionInfoParser.parse(rawUserInfo, rawTitle, rawSupport, rawWebPage)?.let { info ->
                val usageObj = JSONObject().apply {
                    put("upload", info.upload)
                    put("download", info.download)
                    put("total", info.total)
                    put("expire", if (info.expire > 0L) info.expire else JSONObject.NULL)
                }
                MmkvManager.encodeSettings(KEY_SUB_USAGE_PREFIX + subId, usageObj.toString())
            }
        }

        // Snapshot canonical identities in OTHER groups so shared memberships stay linked
        val otherGroupIdentities = HashMap<Any, String>()
        for (cache in MmkvManager.decodeSubscriptions()) {
            if (cache.guid == subId) continue
            for (g in MmkvManager.decodeServerList(cache.guid)) {
                val p = MmkvManager.decodeServerConfig(g) ?: continue
                otherGroupIdentities.putIfAbsent(computeIdentityKey(g, p), g)
            }
        }

        // Replace ONLY this subscription's server list (append = false inside subId, manual groups untouched!)
        // Clear old non-shared servers of subId cleanly first, then import fresh feed with deduplication
        val oldSubServers = MmkvManager.decodeServerList(subId).toList()
        deleteConfigs(oldSubServers, subId)

        val importStats = importTextDedup(body, subId)
        sub.lastUpdated = System.currentTimeMillis()
        MmkvManager.encodeSubscription(subId, sub)

        val updatedCount = MmkvManager.decodeServerList(subId).count {
            MmkvManager.decodeServerConfig(it) != null
        }

        return JSONObject().apply {
            put("id", subId)
            put("remarks", sub.remarks)
            put("count", updatedCount)
            put("added", importStats.optInt("added", updatedCount))
            put("duplicatesSkipped", importStats.optInt("duplicatesSkipped", 0))
            put("lastUpdated", sub.lastUpdated)
        }
    }

    fun updateAllSubscriptionsDirect(vpnConnected: Boolean): JSONObject {
        ensureDefaultGroup()
        val subs = MmkvManager.decodeSubscriptions().filter {
            it.guid != AppConfig.DEFAULT_SUBSCRIPTION_ID &&
                it.subscription.url.isNotBlank() &&
                it.subscription.enabled
        }
        var okSubs = 0
        var failedSubs = 0
        var totalServers = 0
        val resultsArr = JSONArray()

        for (cache in subs) {
            try {
                val r = updateSubscriptionDirect(cache.guid, vpnConnected)
                okSubs++
                totalServers += r.optInt("count", 0)
                resultsArr.put(r.put("ok", true))
            } catch (t: Throwable) {
                failedSubs++
                resultsArr.put(JSONObject().apply {
                    put("id", cache.guid)
                    put("remarks", cache.subscription.remarks)
                    put("ok", false)
                    put("error", t.message ?: "Failed")
                })
            }
        }
        return JSONObject().apply {
            put("updatedSubscriptions", okSubs)
            put("failedSubscriptions", failedSubs)
            put("totalConfigs", totalServers)
            put("results", resultsArr)
        }
    }

    /**
     * Stability tracking & candidate ranking for Smart Auto / Subscription connection modes.
     */
    fun getStabilityStats(guid: String): Pair<Int, Int> {
        val raw = MmkvManager.decodeSettingsString(KEY_STABILITY_PREFIX + guid) ?: return 0 to 0
        return try {
            val j = JSONObject(raw)
            j.optInt("ok", 0) to j.optInt("fail", 0)
        } catch (_: Throwable) {
            0 to 0
        }
    }

    fun recordConnectOutcome(guid: String, success: Boolean) {
        if (guid.isBlank()) return
        val (ok, fail) = getStabilityStats(guid)
        val nextOk = if (success) (ok + 1).coerceAtMost(999) else ok
        val nextFail = if (success) (fail / 2) else (fail + 1).coerceAtMost(999)
        val obj = JSONObject().apply {
            put("ok", nextOk)
            put("fail", nextFail)
        }
        MmkvManager.encodeSettings(KEY_STABILITY_PREFIX + guid, obj.toString())
    }

    /**
     * Ranks responsive servers (delayMillis > 0) by combining real ping with stability history:
     * effectiveScore = delayMillis + (failCount * 180) - min(okCount * 25, 125)
     * Lower effectiveScore wins.
     */
    fun rankResponsiveCandidates(delays: Map<String, Long>): List<Pair<String, Long>> {
        return delays.entries
            .filter { it.value > 0L && MmkvManager.decodeServerConfig(it.key) != null }
            .sortedBy { (guid, delay) ->
                val (ok, fail) = getStabilityStats(guid)
                val penalty = fail * 180L
                val bonus = (ok * 25L).coerceAtMost(125L)
                delay + penalty - bonus
            }
            .map { it.key to it.value }
    }

    /**
     * Reads all 16 settings sections directly from real MMKV / SettingsManager keys.
     */
    fun getCoreSettings(context: Context): JSONObject {
        ensureDefaults(context)
        return JSONObject().apply {
            // 1. DNS
            put("remoteDns", MmkvManager.decodeSettingsString(AppConfig.PREF_REMOTE_DNS) ?: AppConfig.DNS_PROXY)
            put("domesticDns", MmkvManager.decodeSettingsString(AppConfig.PREF_DOMESTIC_DNS) ?: "https://dns.403.online/dns-query")
            put("vpnDns", MmkvManager.decodeSettingsString(AppConfig.PREF_VPN_DNS) ?: AppConfig.DNS_VPN)
            put("dnsHosts", MmkvManager.decodeSettingsString(AppConfig.PREF_DNS_HOSTS) ?: "")
            put("localDnsEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_LOCAL_DNS_ENABLED, false))
            put("fakeDnsEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_FAKE_DNS_ENABLED, false))
            put("dnsParallelQuery", MmkvManager.decodeSettingsBool(AppConfig.PREF_DNS_PARALLEL_QUERY, true))
            put("dnsServeStale", MmkvManager.decodeSettingsBool(AppConfig.PREF_DNS_SERVE_STALE, false))
            put("dnsValidateRegion", MmkvManager.decodeSettingsBool(AppConfig.PREF_DNS_VALIDATE_REGION, false))

            // 2. MTU
            put("vpnMtu", SettingsManager.getVpnMtu().toString())

            // 3. Mux
            put("muxEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_MUX_ENABLED, false))
            put("muxConcurrency", MmkvManager.decodeSettingsString(AppConfig.PREF_MUX_CONCURRENCY) ?: "8")
            put("muxXudpConcurrency", MmkvManager.decodeSettingsString(AppConfig.PREF_MUX_XUDP_CONCURRENCY) ?: "16")
            put("muxXudpQuic", MmkvManager.decodeSettingsString(AppConfig.PREF_MUX_XUDP_QUIC) ?: "reject")

            // 4. Fragment
            put("fragmentEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_FRAGMENT_ENABLED, false))
            put("fragmentPackets", MmkvManager.decodeSettingsString(AppConfig.PREF_FRAGMENT_PACKETS) ?: "tlshello")
            put("fragmentLength", MmkvManager.decodeSettingsString(AppConfig.PREF_FRAGMENT_LENGTH) ?: "50-100")
            put("fragmentInterval", MmkvManager.decodeSettingsString(AppConfig.PREF_FRAGMENT_INTERVAL) ?: "10-20")
            put("fragmentMaxSplit", MmkvManager.decodeSettingsString(AppConfig.PREF_FRAGMENT_MAXSPLIT) ?: "")

            // 5. Observatory & Delay Test
            put("delayTestUrl", SettingsManager.getDelayTestUrl())
            put("obsLeastPingInterval", MmkvManager.decodeSettingsString(AppConfig.PREF_OBSERVATORY_LEAST_PING_INTERVAL) ?: "")
            put("obsLeastLoadInterval", MmkvManager.decodeSettingsString(AppConfig.PREF_OBSERVATORY_LEAST_LOAD_INTERVAL) ?: "")
            put("obsLeastLoadMethod", MmkvManager.decodeSettingsString(AppConfig.PREF_OBSERVATORY_LEAST_LOAD_METHOD) ?: "HEAD")
            put("obsLeastLoadSampling", MmkvManager.decodeSettingsString(AppConfig.PREF_OBSERVATORY_LEAST_LOAD_SAMPLING) ?: "")
            put("obsLeastLoadTimeout", MmkvManager.decodeSettingsString(AppConfig.PREF_OBSERVATORY_LEAST_LOAD_TIMEOUT) ?: "")

            // 6. Ports
            put("socksPort", SettingsManager.getSocksPort().toString())
            put("httpPort", SettingsManager.getHttpPort().toString())
            put("localDnsPort", (Utils.parseInt(MmkvManager.decodeSettingsString(AppConfig.PREF_LOCAL_DNS_PORT), AppConfig.PORT_LOCAL_DNS.toInt())).toString())
            put("dynamicSocksPort", MmkvManager.decodeSettingsBool(AppConfig.PREF_DYNAMIC_SOCKS_PORT, false))
            put("socksEnableUdp", MmkvManager.decodeSettingsBool(AppConfig.PREF_SOCKS_ENABLE_UDP, true))
            put("proxySharing", MmkvManager.decodeSettingsBool(AppConfig.PREF_PROXY_SHARING, false))
            put("appendHttpProxy", MmkvManager.decodeSettingsBool(AppConfig.PREF_APPEND_HTTP_PROXY, false))

            // 7. Log Level
            put("logLevel", MmkvManager.decodeSettingsString(AppConfig.PREF_LOGLEVEL) ?: "warning")
            put("hevTunnelLogLevel", MmkvManager.decodeSettingsString(AppConfig.PREF_HEV_TUNNEL_LOGLEVEL) ?: "warn")

            // 8. Network Settings
            put("vpnMode", MmkvManager.decodeSettingsString(AppConfig.PREF_MODE) ?: "VPN")
            put("sniffingEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_SNIFFING_ENABLED, true))
            put("routeOnlyEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_ROUTE_ONLY_ENABLED, false))
            put("ipv6Enabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_IPV6_ENABLED, false))
            put("preferIpv6", MmkvManager.decodeSettingsBool(AppConfig.PREF_PREFER_IPV6, false))
            put("vpnBypassLan", MmkvManager.decodeSettingsString(AppConfig.PREF_VPN_BYPASS_LAN) ?: "1")
            put("useHevTunnel", MmkvManager.decodeSettingsBool(AppConfig.PREF_USE_HEV_TUNNEL, true))
            put("hevTunnelRwTimeout", MmkvManager.decodeSettingsString(AppConfig.PREF_HEV_TUNNEL_RW_TIMEOUT) ?: "300,60")
            put("outboundDomainResolveMethod", MmkvManager.decodeSettingsString(AppConfig.PREF_OUTBOUND_DOMAIN_RESOLVE_METHOD) ?: "1")
            put("realPingConcurrency", SettingsManager.getRealPingConcurrency().toString())
            put("speedEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_SPEED_ENABLED, true))

            // 9. Per-App Proxy summary
            put("perAppProxyEnabled", MmkvManager.decodeSettingsBool(AppConfig.PREF_PER_APP_PROXY, false))
            put("bypassApps", MmkvManager.decodeSettingsBool(AppConfig.PREF_BYPASS_APPS, false))
            put("perAppCount", MmkvManager.decodeSettingsStringSet(AppConfig.PREF_PER_APP_PROXY_SET)?.size ?: 0)

            // 10. Routing summary
            put("routingDomainStrategy", MmkvManager.decodeSettingsString(AppConfig.PREF_ROUTING_DOMAIN_STRATEGY) ?: "IPIfNonMatch")
            put("routingPreset", MmkvManager.decodeSettingsString(KEY_BLU_ROUTING_PRESET) ?: RoutingType.WHITE_IRAN.name)

            // 13-15. UI preferences
            put("lang", MmkvManager.decodeSettingsString(KEY_BLU_LANG) ?: "fa")
            put("theme", MmkvManager.decodeSettingsString(KEY_BLU_THEME) ?: "dark")
            put("liteMode", MmkvManager.decodeSettingsBool(KEY_BLU_LITE_MODE, false))

            // 16. About info
            put("about", JSONObject().apply {
                put("appName", "BLU VPN")
                put("creator", "BLU Team")
                put("packageId", context.packageName)
                put("versionName", BuildConfig.VERSION_NAME)
                put("versionCode", BuildConfig.VERSION_CODE)
                put("coreEngine", "Xray-core + HevSocks5Tunnel (v2rayNG fork)")
            })
        }
    }

    /**
     * Persists updated core/UI settings using exact MMKV storage types (String vs Boolean).
     */
    fun saveCoreSettings(context: Context, patch: JSONObject): JSONObject {
        fun saveStr(jsonKey: String, mmkvKey: String, validator: ((String) -> String)? = null) {
            if (!patch.has(jsonKey)) return
            val raw = patch.optString(jsonKey).trim()
            val finalVal = if (validator != null) validator(raw) else raw
            MmkvManager.encodeSettings(mmkvKey, finalVal)
        }

        fun saveBool(jsonKey: String, mmkvKey: String) {
            if (!patch.has(jsonKey)) return
            MmkvManager.encodeSettings(mmkvKey, patch.optBoolean(jsonKey))
        }

        fun validPort(raw: String, fallback: Int): String {
            val n = raw.toIntOrNull()
            return if (n != null && n in 1025..65534) n.toString() else fallback.toString()
        }

        // 1. DNS
        saveStr("remoteDns", AppConfig.PREF_REMOTE_DNS) { it.ifEmpty { AppConfig.DNS_PROXY } }
        saveStr("domesticDns", AppConfig.PREF_DOMESTIC_DNS) { it.ifEmpty { "https://dns.403.online/dns-query" } }
        saveStr("vpnDns", AppConfig.PREF_VPN_DNS) { it.ifEmpty { AppConfig.DNS_VPN } }
        saveStr("dnsHosts", AppConfig.PREF_DNS_HOSTS)
        saveBool("localDnsEnabled", AppConfig.PREF_LOCAL_DNS_ENABLED)
        saveBool("fakeDnsEnabled", AppConfig.PREF_FAKE_DNS_ENABLED)
        saveBool("dnsParallelQuery", AppConfig.PREF_DNS_PARALLEL_QUERY)
        saveBool("dnsServeStale", AppConfig.PREF_DNS_SERVE_STALE)
        saveBool("dnsValidateRegion", AppConfig.PREF_DNS_VALIDATE_REGION)

        // 2. MTU (stored as String in MMKV!)
        saveStr("vpnMtu", AppConfig.PREF_VPN_MTU) {
            val m = it.toIntOrNull() ?: AppConfig.VPN_MTU
            m.coerceIn(1280, 9000).toString()
        }

        // 3. Mux (concurrency stored as String in MMKV!)
        saveBool("muxEnabled", AppConfig.PREF_MUX_ENABLED)
        saveStr("muxConcurrency", AppConfig.PREF_MUX_CONCURRENCY) {
            (it.toIntOrNull() ?: 8).coerceIn(1, 1024).toString()
        }
        saveStr("muxXudpConcurrency", AppConfig.PREF_MUX_XUDP_CONCURRENCY) {
            (it.toIntOrNull() ?: 16).coerceIn(1, 1024).toString()
        }
        saveStr("muxXudpQuic", AppConfig.PREF_MUX_XUDP_QUIC) {
            if (it in setOf("reject", "allow", "skip")) it else "reject"
        }

        // 4. Fragment
        saveBool("fragmentEnabled", AppConfig.PREF_FRAGMENT_ENABLED)
        saveStr("fragmentPackets", AppConfig.PREF_FRAGMENT_PACKETS) {
            if (it in setOf("tlshello", "1-1", "1-2", "1-3", "1-5")) it else "tlshello"
        }
        saveStr("fragmentLength", AppConfig.PREF_FRAGMENT_LENGTH) { it.ifEmpty { "50-100" } }
        saveStr("fragmentInterval", AppConfig.PREF_FRAGMENT_INTERVAL) { it.ifEmpty { "10-20" } }
        saveStr("fragmentMaxSplit", AppConfig.PREF_FRAGMENT_MAXSPLIT)

        // 5. Observatory & Delay Test URL
        saveStr("delayTestUrl", AppConfig.PREF_DELAY_TEST_URL) { it.ifEmpty { AppConfig.DELAY_TEST_URL } }
        saveStr("obsLeastPingInterval", AppConfig.PREF_OBSERVATORY_LEAST_PING_INTERVAL)
        saveStr("obsLeastLoadInterval", AppConfig.PREF_OBSERVATORY_LEAST_LOAD_INTERVAL)
        saveStr("obsLeastLoadMethod", AppConfig.PREF_OBSERVATORY_LEAST_LOAD_METHOD) {
            if (it == "GET" || it == "HEAD") it else "HEAD"
        }
        saveStr("obsLeastLoadSampling", AppConfig.PREF_OBSERVATORY_LEAST_LOAD_SAMPLING)
        saveStr("obsLeastLoadTimeout", AppConfig.PREF_OBSERVATORY_LEAST_LOAD_TIMEOUT)

        // 6. Ports
        saveStr("socksPort", AppConfig.PREF_SOCKS_PORT) { validPort(it, AppConfig.PORT_SOCKS.toInt()) }
        saveStr("localDnsPort", AppConfig.PREF_LOCAL_DNS_PORT) { validPort(it, AppConfig.PORT_LOCAL_DNS.toInt()) }
        saveBool("dynamicSocksPort", AppConfig.PREF_DYNAMIC_SOCKS_PORT)
        saveBool("socksEnableUdp", AppConfig.PREF_SOCKS_ENABLE_UDP)
        saveBool("proxySharing", AppConfig.PREF_PROXY_SHARING)
        saveBool("appendHttpProxy", AppConfig.PREF_APPEND_HTTP_PROXY)

        // 7. Log Level
        saveStr("logLevel", AppConfig.PREF_LOGLEVEL) {
            if (it in setOf("debug", "info", "warning", "error", "none")) it else "warning"
        }
        saveStr("hevTunnelLogLevel", AppConfig.PREF_HEV_TUNNEL_LOGLEVEL) {
            if (it in setOf("error", "warn", "info", "debug")) it else "warn"
        }

        // 8. Network Settings
        saveStr("vpnMode", AppConfig.PREF_MODE) {
            if (it == "Proxy only" || it == "VPN") it else "VPN"
        }
        saveBool("sniffingEnabled", AppConfig.PREF_SNIFFING_ENABLED)
        saveBool("routeOnlyEnabled", AppConfig.PREF_ROUTE_ONLY_ENABLED)
        saveBool("ipv6Enabled", AppConfig.PREF_IPV6_ENABLED)
        saveBool("preferIpv6", AppConfig.PREF_PREFER_IPV6)
        saveStr("vpnBypassLan", AppConfig.PREF_VPN_BYPASS_LAN) {
            if (it in setOf("0", "1", "2")) it else "1"
        }
        saveBool("useHevTunnel", AppConfig.PREF_USE_HEV_TUNNEL)
        saveStr("hevTunnelRwTimeout", AppConfig.PREF_HEV_TUNNEL_RW_TIMEOUT) { it.ifEmpty { "300,60" } }
        saveStr("outboundDomainResolveMethod", AppConfig.PREF_OUTBOUND_DOMAIN_RESOLVE_METHOD) {
            if (it in setOf("0", "1", "2")) it else "1"
        }
        saveStr("realPingConcurrency", AppConfig.PREF_REAL_PING_CONCURRENCY) {
            (it.toIntOrNull() ?: 4).coerceIn(1, 16).toString()
        }
        saveBool("speedEnabled", AppConfig.PREF_SPEED_ENABLED)

        // 10. Routing Domain Strategy
        saveStr("routingDomainStrategy", AppConfig.PREF_ROUTING_DOMAIN_STRATEGY) {
            if (it in setOf("AsIs", "IPIfNonMatch", "IPOnDemand")) it else "IPIfNonMatch"
        }

        // 13-15. UI preferences
        saveStr("lang", KEY_BLU_LANG) { if (it == "en") "en" else "fa" }
        saveStr("theme", KEY_BLU_THEME) { if (it == "light") "light" else "dark" }
        saveBool("liteMode", KEY_BLU_LITE_MODE)

        return getCoreSettings(context)
    }

    /**
     * Section 9: Per-App Proxy (loads real installed apps via AppManagerUtil.loadNetworkAppList).
     */
    suspend fun getPerAppProxyState(context: Context, includeSystem: Boolean): JSONObject {
        val enabled = MmkvManager.decodeSettingsBool(AppConfig.PREF_PER_APP_PROXY, false)
        val bypassApps = MmkvManager.decodeSettingsBool(AppConfig.PREF_BYPASS_APPS, false)
        val selectedSet = MmkvManager.decodeSettingsStringSet(AppConfig.PREF_PER_APP_PROXY_SET) ?: mutableSetOf()
        val apps = AppManagerUtil.loadNetworkAppList(context)
        val ownPkg = context.packageName

        val sorted = apps
            .filter { it.packageName != ownPkg && (includeSystem || !it.isSystemApp) }
            .sortedWith(
                compareByDescending<com.v2ray.ang.dto.AppInfo> { selectedSet.contains(it.packageName) }
                    .thenBy { it.appName.lowercase() }
            )

        val arr = JSONArray()
        for (app in sorted) {
            arr.put(JSONObject().apply {
                put("appName", app.appName)
                put("packageName", app.packageName)
                put("isSystemApp", app.isSystemApp)
                put("selected", selectedSet.contains(app.packageName))
            })
        }

        return JSONObject().apply {
            put("enabled", enabled)
            put("bypassApps", bypassApps)
            put("selectedPackages", JSONArray(selectedSet.toList()))
            put("apps", arr)
        }
    }

    fun savePerAppProxyState(enabled: Boolean, bypassApps: Boolean, packages: List<String>): JSONObject {
        val cleanSet = packages.map { it.trim() }.filter { it.isNotEmpty() }.toMutableSet()
        MmkvManager.encodeSettings(AppConfig.PREF_PER_APP_PROXY, enabled)
        MmkvManager.encodeSettings(AppConfig.PREF_BYPASS_APPS, bypassApps)
        MmkvManager.encodeSettings(AppConfig.PREF_PER_APP_PROXY_SET, cleanSet)
        return JSONObject().apply {
            put("enabled", enabled)
            put("bypassApps", bypassApps)
            put("count", cleanSet.size)
        }
    }

    /**
     * Section 10: Routing Presets & Custom Ruleset CRUD.
     */
    fun getRoutingState(): JSONObject {
        val rules = MmkvManager.decodeRoutingRulesets() ?: mutableListOf()
        val arr = JSONArray()
        rules.forEachIndexed { idx, r ->
            arr.put(JSONObject().apply {
                put("index", idx)
                put("id", r.id ?: "")
                put("remarks", r.remarks)
                put("outboundTag", r.outboundTag)
                put("enabled", r.enabled)
                put("locked", r.locked == true)
                put("domain", JSONArray(r.domain ?: emptyList<String>()))
                put("ip", JSONArray(r.ip ?: emptyList<String>()))
                put("port", r.port ?: "")
                put("network", r.network ?: "")
                put("protocol", JSONArray(r.protocol ?: emptyList<String>()))
            })
        }
        return JSONObject().apply {
            put("domainStrategy", MmkvManager.decodeSettingsString(AppConfig.PREF_ROUTING_DOMAIN_STRATEGY) ?: "IPIfNonMatch")
            put("preset", MmkvManager.decodeSettingsString(KEY_BLU_ROUTING_PRESET) ?: RoutingType.WHITE_IRAN.name)
            put("rules", arr)
        }
    }

    fun applyRoutingPreset(context: Context, presetName: String): JSONObject {
        val type = runCatching { RoutingType.valueOf(presetName.uppercase()) }
            .getOrDefault(RoutingType.WHITE_IRAN)
        SettingsManager.resetRoutingRulesetsFromPresets(context, type)
        MmkvManager.encodeSettings(KEY_BLU_ROUTING_PRESET, type.name)
        return getRoutingState()
    }

    fun saveCustomRoutingRule(args: JSONObject): JSONObject {
        val index = args.optInt("index", -1)
        val remarks = args.optString("remarks").trim().ifEmpty { "Custom Rule" }
        val outboundTag = args.optString("outboundTag", "direct").let {
            if (it in setOf("proxy", "direct", "block")) it else "direct"
        }
        val domains = args.optString("domains")
            .split(',', '\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .takeIf { it.isNotEmpty() }
        val ips = args.optString("ips")
            .split(',', '\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .takeIf { it.isNotEmpty() }
        val port = args.optString("port").trim().takeIf { it.isNotEmpty() }

        require(domains != null || ips != null || port != null) {
            "Specify at least one domain, IP/CIDR, or port"
        }

        val existing = if (index >= 0) SettingsManager.getRoutingRuleset(index) else null
        val item = RulesetItem(
            remarks = remarks,
            ip = ips,
            domain = domains,
            outboundTag = outboundTag,
            port = port,
            enabled = args.optBoolean("enabled", true),
            id = existing?.id ?: Utils.getUuid(),
            locked = existing?.locked,
        )
        SettingsManager.saveRoutingRuleset(index, item)
        return getRoutingState()
    }

    fun toggleRoutingRule(index: Int, enabled: Boolean): JSONObject {
        val rule = SettingsManager.getRoutingRuleset(index)
            ?: throw IllegalArgumentException("Routing rule not found")
        rule.enabled = enabled
        SettingsManager.saveRoutingRuleset(index, rule)
        return getRoutingState()
    }

    fun deleteRoutingRule(index: Int): JSONObject {
        SettingsManager.removeRoutingRuleset(index)
        return getRoutingState()
    }

    /**
     * Section 11: Geo Asset Management (geoip.dat & geosite.dat).
     */
    fun getGeoState(context: Context): JSONObject {
        val dir = File(Utils.userAssetPath(context))
        val geoip = File(dir, "geoip.dat")
        val geosite = File(dir, "geosite.dat")
        return JSONObject().apply {
            put("directory", dir.absolutePath)
            put("source", MmkvManager.decodeSettingsString(KEY_BLU_GEO_SOURCE) ?: "iran")
            put("geoip", JSONObject().apply {
                put("exists", geoip.isFile && geoip.length() > 0)
                put("sizeBytes", if (geoip.isFile) geoip.length() else 0L)
                put("lastModified", if (geoip.isFile) geoip.lastModified() else 0L)
            })
            put("geosite", JSONObject().apply {
                put("exists", geosite.isFile && geosite.length() > 0)
                put("sizeBytes", if (geosite.isFile) geosite.length() else 0L)
                put("lastModified", if (geosite.isFile) geosite.lastModified() else 0L)
            })
        }
    }

    fun updateGeoFiles(context: Context, sourceId: String, vpnConnected: Boolean): JSONObject {
        val cleanSource = sourceId.lowercase().let {
            if (it in setOf("iran", "loyalsoldier", "russia")) it else "iran"
        }
        MmkvManager.encodeSettings(KEY_BLU_GEO_SOURCE, cleanSource)

        val urls: Pair<String, String> = when (cleanSource) {
            "loyalsoldier" -> (
                "https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download/geoip.dat" to
                    "https://github.com/Loyalsoldier/v2ray-rules-dat/releases/latest/download/geosite.dat"
                )
            "russia" -> (
                "https://github.com/runetfreedom/russia-v2ray-rules-dat/releases/latest/download/geoip.dat" to
                    "https://github.com/runetfreedom/russia-v2ray-rules-dat/releases/latest/download/geosite.dat"
                )
            else -> (
                "https://github.com/Chocolate4U/Iran-v2ray-rules/releases/latest/download/geoip.dat" to
                    "https://github.com/Chocolate4U/Iran-v2ray-rules/releases/latest/download/geosite.dat"
                )
        }

        val dir = File(Utils.userAssetPath(context)).apply { mkdirs() }
        val httpPort = if (vpnConnected) SettingsManager.getHttpPort() else 0

        fun downloadAtomically(url: String, fileName: String) {
            val tmp = File(dir, "$fileName.tmp")
            val dest = File(dir, fileName)
            var ok = false
            if (httpPort > 0) {
                val reqProxy = UrlContentRequest(url = url, timeout = 30000, httpPort = httpPort)
                ok = HttpUtil.downloadToFile(reqProxy, tmp) && tmp.length() > 10_000L
            }
            if (!ok) {
                val reqDirect = UrlContentRequest(url = url, timeout = 30000, httpPort = 0)
                ok = HttpUtil.downloadToFile(reqDirect, tmp) && tmp.length() > 10_000L
            }
            if (!ok) {
                tmp.delete()
                throw IllegalStateException("Failed to download $fileName")
            }
            if (dest.exists()) dest.delete()
            if (!tmp.renameTo(dest)) {
                tmp.copyTo(dest, overwrite = true)
                tmp.delete()
            }
        }

        downloadAtomically(urls.first, "geoip.dat")
        downloadAtomically(urls.second, "geosite.dat")
        return getGeoState(context)
    }

    fun importGeoFromStream(context: Context, targetName: String, inputStream: InputStream): JSONObject {
        val safeName = if (targetName.lowercase().contains("site")) "geosite.dat" else "geoip.dat"
        val dir = File(Utils.userAssetPath(context)).apply { mkdirs() }
        val tmp = File(dir, "$safeName.import.tmp")
        FileOutputStream(tmp).use { out ->
            inputStream.copyTo(out)
        }
        require(tmp.length() > 1024L) { "Selected Geo file is empty or invalid" }
        val dest = File(dir, safeName)
        if (dest.exists()) dest.delete()
        if (!tmp.renameTo(dest)) {
            tmp.copyTo(dest, overwrite = true)
            tmp.delete()
        }
        return getGeoState(context)
    }

    /**
     * Section 7 (Logs): Reads recent application/core process logcat lines without blocking.
     */
    fun readRecentLogs(maxLines: Int = 200): String {
        return try {
            val proc = ProcessBuilder("logcat", "-d", "-v", "time", "-t", maxLines.coerceIn(50, 600).toString())
                .redirectErrorStream(true)
                .start()
            val text = BufferedReader(InputStreamReader(proc.inputStream)).use { it.readText() }
            proc.waitFor()
            text
        } catch (e: Exception) {
            "Unable to read logcat: ${e.message}"
        }
    }

    fun clearLogs() {
        runCatching {
            ProcessBuilder("logcat", "-c").start().waitFor()
        }
    }

    /**
     * Section 12: Backup & Restore (Real MMKV directory ZIP backup & restore!).
     */
    fun exportMmkvBackupZip(context: Context, outputStream: OutputStream): JSONObject {
        val stamp = System.currentTimeMillis()
        val backupDir = File(context.cacheDir, "blu_mmkv_bak_$stamp")
        val zipFile = File(context.cacheDir, "blu_mmkv_bak_$stamp.zip")
        try {
            backupDir.mkdirs()
            val count = MMKV.backupAllToDirectory(backupDir.absolutePath)
            require(count > 0) { "MMKV returned 0 backed-up stores" }
            val zipped = ZipUtil.zipFromFolder(backupDir.absolutePath, zipFile.absolutePath)
            require(zipped && zipFile.isFile && zipFile.length() > 0L) { "Failed to create backup archive" }
            FileInputStream(zipFile).use { fis ->
                fis.copyTo(outputStream)
            }
            outputStream.flush()
            return JSONObject().apply {
                put("stores", count)
                put("sizeBytes", zipFile.length())
            }
        } finally {
            runCatching { backupDir.deleteRecursively() }
            runCatching { zipFile.delete() }
        }
    }

    fun restoreMmkvBackupZip(context: Context, inputStream: InputStream): JSONObject {
        val stamp = System.currentTimeMillis()
        val zipFile = File(context.cacheDir, "blu_mmkv_restore_$stamp.zip")
        // IMPORTANT: ZipUtil.unzipToFolder requires destination NOT to exist or be completely empty!
        val extractDir = File(context.cacheDir, "blu_mmkv_extract_$stamp")
        try {
            if (extractDir.exists()) extractDir.deleteRecursively()
            FileOutputStream(zipFile).use { fos ->
                inputStream.copyTo(fos)
            }
            require(zipFile.isFile && zipFile.length() > 0L) { "Selected backup ZIP is empty" }
            val unzipped = ZipUtil.unzipToFolder(zipFile, extractDir.absolutePath)
            require(unzipped) { "Invalid or corrupted backup ZIP file" }
            val restored = MMKV.restoreAllFromDirectory(extractDir.absolutePath)
            require(restored > 0) { "Backup archive did not contain valid MMKV stores" }
            MmkvManager.removeOrphanedServerProfiles()
            ensureDefaults(context)
            return JSONObject().apply {
                put("restoredStores", restored)
            }
        } finally {
            runCatching { zipFile.delete() }
            runCatching { extractDir.deleteRecursively() }
        }
    }
}
