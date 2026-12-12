package com.yemenseloo.yemen_seloo

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    private var channel: MethodChannel? = null
    private var pendingLink: String? = null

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
                    try {
                        if (link.isEmpty()) {
                            result.success(false)
                        } else {
                            val appIntent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).apply {
                                setPackage("com.zzkko")
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(appIntent)
                            result.success(true)
                        }
                    } catch (_: Throwable) {
                        try {
                            val launch = packageManager.getLaunchIntentForPackage("com.zzkko")
                            if (launch != null) {
                                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                if (link.isNotEmpty()) launch.putExtra(Intent.EXTRA_TEXT, link)
                                startActivity(launch)
                                result.success(true)
                            } else {
                                result.success(false)
                            }
                        } catch (_: Throwable) {
                            result.success(false)
                        }
                    }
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
