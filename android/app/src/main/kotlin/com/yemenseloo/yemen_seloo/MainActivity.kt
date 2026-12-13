package com.yemenseloo.yemen_seloo

import android.Manifest
import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    companion object {
        private const val REQUEST_CODE_MEDIA_PROJECTION = 4401
        private const val REQUEST_CODE_NOTIFICATIONS = 4402
    }

    private var channel: MethodChannel? = null
    private var pendingLink: String? = null

    private var pendingScanResult: MethodChannel.Result? = null
    private var pendingScanLink: String = ""
    private var pendingScanSettings: Map<String, Any?> = emptyMap()

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            "seloo/deeplink"
        )
        channel!!.setMethodCallHandler { call, result ->
            if (call.method == "getInitialLink") {
                result.success(pendingLink ?: intent?.dataString)
                pendingLink = null
            } else {
                result.notImplemented()
            }
        }
        pendingLink = pendingLink ?: intent?.dataString

        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            "shein_probe"
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "isServiceEnabled" -> result.success(isSheinProbeEnabled())
                "openAccessibilitySettings" -> {
                    try {
                        val settingsIntent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(settingsIntent)
                        result.success(true)
                    } catch (_: Throwable) {
                        result.success(false)
                    }
                }
                "openShein" -> {
                    try {
                        val launchIntent = packageManager.getLaunchIntentForPackage("com.zzkko")
                        if (launchIntent != null) {
                            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(launchIntent)
                            result.success(true)
                        } else {
                            result.success(false)
                        }
                    } catch (_: Throwable) {
                        result.success(false)
                    }
                }
                "openSheinWithLink" -> {
                    val link = (call.argument<String>("url") ?: "").trim()
                    result.success(openSheinLinkInternal(link))
                }
                "openUrl" -> {
                    val url = (call.argument<String>("url") ?: (call.arguments as? String))?.trim().orEmpty()
                    if (url.isEmpty()) {
                        result.success(false)
                    } else {
                        try {
                            val uri = Uri.parse(url)
                            val browserQueryIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")).apply {
                                addCategory(Intent.CATEGORY_BROWSABLE)
                            }
                            val browserPkg = packageManager.queryIntentActivities(browserQueryIntent, 0)
                                .firstOrNull { it.activityInfo.packageName != packageName }
                                ?.activityInfo
                                ?.packageName
                            val viewIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                                addCategory(Intent.CATEGORY_BROWSABLE)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                if (!browserPkg.isNullOrEmpty()) {
                                    setPackage(browserPkg)
                                }
                            }
                            startActivity(viewIntent)
                            result.success(true)
                        } catch (_: Throwable) {
                            result.success(false)
                        }
                    }
                }
                "readTree" -> {
                    try {
                        val dir = getExternalFilesDir(null)
                        val file = if (dir != null) File(dir, "shein_tree.txt") else null
                        if (file != null && file.exists() && file.isFile) {
                            result.success(file.readText(Charsets.UTF_8))
                        } else {
                            result.success("")
                        }
                    } catch (_: Throwable) {
                        result.success("")
                    }
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            "shein_scanner"
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "hasOverlayPermission" -> result.success(hasOverlayPermissionInternal())
                "requestOverlayPermission" -> {
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                            val overlayIntent = Intent(
                                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:$packageName")
                            ).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(overlayIntent)
                        }
                        result.success(true)
                    } catch (_: Throwable) {
                        result.success(false)
                    }
                }
                "startScan" -> {
                    if (!hasOverlayPermissionInternal()) {
                        result.error(
                            "NO_OVERLAY_PERMISSION",
                            "يرجى تفعيل إذن الظهور فوق التطبيقات أولاً.",
                            null
                        )
                        return@setMethodCallHandler
                    }
                    if (pendingScanResult != null) {
                        result.error(
                            "SCAN_ALREADY_STARTING",
                            "يوجد طلب مسح قيد التشغيل بالفعل.",
                            null
                        )
                        return@setMethodCallHandler
                    }
                    ensurePostNotificationPermissionIfNeeded()

                    val link = (call.argument<String>("link") ?: "").trim()
                    val settings = call.argument<Map<String, Any?>>("settings") ?: emptyMap()

                    val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
                    if (mgr == null) {
                        result.error(
                            "MEDIA_PROJECTION_UNAVAILABLE",
                            "الجهاز لا يدعم خدمة التقاط الشاشة.",
                            null
                        )
                        return@setMethodCallHandler
                    }

                    pendingScanLink = link
                    pendingScanSettings = settings
                    pendingScanResult = result

                    try {
                        @Suppress("DEPRECATION")
                        startActivityForResult(
                            mgr.createScreenCaptureIntent(),
                            REQUEST_CODE_MEDIA_PROJECTION
                        )
                    } catch (t: Throwable) {
                        pendingScanResult = null
                        result.error(
                            "PROJECTION_LAUNCH_FAILED",
                            "تعذر فتح نافذة إذن التقاط الشاشة: ${t.message ?: ""}",
                            null
                        )
                    }
                }
                "cancelScan" -> {
                    SheinFloatingScannerService.clearInMemoryCaptures()
                    try {
                        stopService(Intent(this, SheinFloatingScannerService::class.java))
                    } catch (_: Throwable) {
                    }
                    result.success(true)
                }
                "clearCaptures" -> {
                    SheinFloatingScannerService.clearInMemoryCaptures()
                    result.success(true)
                }
                else -> result.notImplemented()
            }
        }

        EventChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            "shein_scanner/events"
        ).setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                SheinFloatingScannerService.setEventSink(events)
            }

            override fun onCancel(arguments: Any?) {
                SheinFloatingScannerService.setEventSink(null)
            }
        })
    }

    private fun hasOverlayPermissionInternal(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)
    }

    private fun ensurePostNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                try {
                    ActivityCompat.requestPermissions(
                        this,
                        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                        REQUEST_CODE_NOTIFICATIONS
                    )
                } catch (_: Throwable) {
                }
            }
        }
    }

    private fun openSheinLinkInternal(rawLink: String): Boolean {
        val link = rawLink.trim()
        return try {
            if (link.isEmpty()) {
                val launch = packageManager.getLaunchIntentForPackage("com.zzkko")
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(launch)
                    true
                } else {
                    false
                }
            } else {
                val appIntent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).apply {
                    setPackage("com.zzkko")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(appIntent)
                true
            }
        } catch (_: Throwable) {
            try {
                val launch = packageManager.getLaunchIntentForPackage("com.zzkko")
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    if (link.isNotEmpty()) launch.putExtra(Intent.EXTRA_TEXT, link)
                    startActivity(launch)
                    true
                } else {
                    false
                }
            } catch (_: Throwable) {
                false
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        // إلزامي: تمرير النتيجة إلى super أولاً لعدم تعطيل image_picker و google_sign_in
        super.onActivityResult(requestCode, resultCode, data)

        if (requestCode == REQUEST_CODE_MEDIA_PROJECTION) {
            val res = pendingScanResult
            val link = pendingScanLink
            val settings = pendingScanSettings
            pendingScanResult = null
            pendingScanLink = ""
            pendingScanSettings = emptyMap()

            if (resultCode != Activity.RESULT_OK || data == null) {
                res?.error(
                    "PROJECTION_DENIED",
                    "تم رفض إذن التقاط الشاشة — يمكنك المتابعة بالرفع اليدوي.",
                    null
                )
                return
            }

            try {
                val sizeDp = (settings["bubbleSizeDp"] as? Number)?.toInt() ?: 56
                val opacity = (settings["bubbleOpacity"] as? Number)?.toFloat() ?: 0.85f
                val edgeSnap = settings["edgeSnap"] as? Boolean ?: true
                val autoHide = settings["autoHide"] as? Boolean ?: true
                val waitSec = (settings["waitTimeSec"] as? Number)?.toInt() ?: 2

                val svcIntent = Intent(this, SheinFloatingScannerService::class.java).apply {
                    action = SheinFloatingScannerService.ACTION_START
                    putExtra(SheinFloatingScannerService.EXTRA_RESULT_CODE, resultCode)
                    putExtra(SheinFloatingScannerService.EXTRA_RESULT_DATA, data)
                    putExtra(SheinFloatingScannerService.EXTRA_BUBBLE_SIZE_DP, sizeDp)
                    putExtra(SheinFloatingScannerService.EXTRA_BUBBLE_OPACITY, opacity)
                    putExtra(SheinFloatingScannerService.EXTRA_EDGE_SNAP, edgeSnap)
                    putExtra(SheinFloatingScannerService.EXTRA_AUTO_HIDE, autoHide)
                    putExtra(SheinFloatingScannerService.EXTRA_WAIT_TIME_SEC, waitSec)
                }

                ContextCompat.startForegroundService(this, svcIntent)
                openSheinLinkInternal(link)
                res?.success(true)
            } catch (t: Throwable) {
                res?.error(
                    "SCANNER_START_FAILED",
                    "تعذر تشغيل الماسح العائم: ${t.message ?: ""}",
                    null
                )
            }
        }
    }

    private fun isSheinProbeEnabled(): Boolean {
        return try {
            val am = getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
                ?: return false
            val enabledList = am.getEnabledAccessibilityServiceList(
                AccessibilityServiceInfo.FEEDBACK_ALL_MASK
            )
            val expected = ComponentName(this, SheinProbeService::class.java)
            val matched = enabledList.any { info ->
                val si = info.resolveInfo?.serviceInfo
                si != null &&
                    si.packageName == packageName &&
                    (si.name == SheinProbeService::class.java.name ||
                        si.name == expected.className ||
                        si.name.endsWith(".SheinProbeService"))
            }
            if (matched) {
                true
            } else {
                val enabledSetting = Settings.Secure.getString(
                    contentResolver,
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ) ?: ""
                enabledSetting.contains(expected.flattenToString(), ignoreCase = true) ||
                    enabledSetting.contains("$packageName/.SheinProbeService", ignoreCase = true)
            }
        } catch (_: Throwable) {
            false
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val url = intent.dataString
        val ch = channel
        if (url != null && ch != null) {
            ch.invokeMethod("onLink", url)
        } else if (url != null) {
            pendingLink = url
        }
    }
}
