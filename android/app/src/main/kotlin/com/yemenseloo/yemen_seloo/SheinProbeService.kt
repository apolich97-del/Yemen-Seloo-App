package com.yemenseloo.yemen_seloo

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File

class SheinProbeService : AccessibilityService() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val seenLines = LinkedHashSet<String>()
    private var collecting = false
    private var collectionEndAtMs = 0L
    private var lastSessionStartMs = 0L

    private val pollRunnable = object : Runnable {
        override fun run() {
            try {
                if (!collecting) return
                val now = System.currentTimeMillis()
                if (now >= collectionEndAtMs) {
                    collecting = false
                    return
                }
                captureActiveWindow()
                mainHandler.postDelayed(this, POLL_INTERVAL_MS)
            } catch (_: Throwable) {
                collecting = false
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        try {
            val info = serviceInfo ?: AccessibilityServiceInfo()
            info.packageNames = arrayOf(SHEIN_PACKAGE)
            info.eventTypes = AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or
                AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
                AccessibilityEvent.TYPE_VIEW_SCROLLED
            info.feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
            info.flags = AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or
                AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
            info.notificationTimeout = 200L
            serviceInfo = info
        } catch (_: Throwable) {
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        try {
            val eventPkg = event?.packageName?.toString()
            val rootPkg = try {
                rootInActiveWindow?.packageName?.toString()
            } catch (_: Throwable) {
                null
            }
            if (eventPkg != SHEIN_PACKAGE && rootPkg != SHEIN_PACKAGE) return

            val now = System.currentTimeMillis()
            if (!collecting) {
                if (now - lastSessionStartMs > SESSION_RESET_MS) {
                    seenLines.clear()
                }
                lastSessionStartMs = now
                collectionEndAtMs = now + CAPTURE_DURATION_MS
                collecting = true
                mainHandler.removeCallbacks(pollRunnable)
                mainHandler.post(pollRunnable)
            }
        } catch (_: Throwable) {
        }
    }

    private fun captureActiveWindow() {
        try {
            val root = rootInActiveWindow ?: return
            if (root.packageName?.toString() != SHEIN_PACKAGE) return

            val queue = ArrayDeque<Pair<AccessibilityNodeInfo, Int>>()
            queue.addLast(root to 0)
            var visited = 0
            var changed = false

            while (queue.isNotEmpty() && visited < MAX_NODES) {
                val (node, depth) = queue.removeFirst()
                visited++

                try {
                    val cls = cleanField(node.className?.toString())
                    val viewId = cleanField(node.viewIdResourceName)
                    val txt = cleanField(node.text?.toString())
                    val desc = cleanField(node.contentDescription?.toString())

                    val isWebView = cls.contains("WebView", ignoreCase = true)
                    val isEmpty = !isWebView && viewId.isEmpty() && txt.isEmpty() && desc.isEmpty()

                    if (!isEmpty && seenLines.size < MAX_UNIQUE_LINES) {
                        val rect = Rect()
                        try {
                            node.getBoundsInScreen(rect)
                        } catch (_: Throwable) {
                        }
                        val bounds = "[${rect.left} ${rect.top} ${rect.right} ${rect.bottom}]"
                        val line = "$depth | $cls | $viewId | $txt | $desc | $bounds"
                        if (seenLines.add(line)) {
                            changed = true
                        }
                    }

                    if (depth < MAX_DEPTH) {
                        val count = node.childCount
                        for (i in 0 until count) {
                            val child = try {
                                node.getChild(i)
                            } catch (_: Throwable) {
                                null
                            }
                            if (child != null) {
                                queue.addLast(child to (depth + 1))
                            }
                        }
                    }
                } catch (_: Throwable) {
                }
            }

            if (changed) {
                writeTreeToDisk()
            }
        } catch (_: Throwable) {
        }
    }

    private fun writeTreeToDisk() {
        try {
            val dir = getExternalFilesDir(null) ?: return
            if (!dir.exists()) {
                dir.mkdirs()
            }
            val outFile = File(dir, OUTPUT_FILE_NAME)
            outFile.writeText(seenLines.joinToString("\n"), Charsets.UTF_8)
        } catch (_: Throwable) {
        }
    }

    private fun cleanField(raw: String?): String {
        if (raw == null) return ""
        return raw
            .replace("\r", " ")
            .replace("\n", " ")
            .replace("|", "/")
            .trim()
    }

    override fun onInterrupt() {
        try {
            collecting = false
            mainHandler.removeCallbacks(pollRunnable)
        } catch (_: Throwable) {
        }
    }

    override fun onDestroy() {
        try {
            collecting = false
            mainHandler.removeCallbacks(pollRunnable)
        } catch (_: Throwable) {
        }
        super.onDestroy()
    }

    companion object {
        private const val SHEIN_PACKAGE = "com.zzkko"
        private const val OUTPUT_FILE_NAME = "shein_tree.txt"
        private const val POLL_INTERVAL_MS = 500L
        private const val CAPTURE_DURATION_MS = 15_000L
        private const val SESSION_RESET_MS = 120_000L
        private const val MAX_NODES = 4000
        private const val MAX_DEPTH = 60
        private const val MAX_UNIQUE_LINES = 10000
    }
}
