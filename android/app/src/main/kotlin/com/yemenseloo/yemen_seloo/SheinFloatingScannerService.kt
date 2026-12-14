package com.yemenseloo.yemen_seloo

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import io.flutter.plugin.common.EventChannel
import java.io.ByteArrayOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt

class SheinFloatingScannerService : Service() {

    companion object {
        const val ACTION_START = "com.yemenseloo.yemen_seloo.SCANNER_START"
        const val ACTION_CANCEL = "com.yemenseloo.yemen_seloo.SCANNER_CANCEL"

        const val EXTRA_RESULT_CODE = "resultCode"
        const val EXTRA_RESULT_DATA = "resultData"
        const val EXTRA_BUBBLE_SIZE_DP = "bubbleSizeDp"
        const val EXTRA_BUBBLE_OPACITY = "bubbleOpacity"
        const val EXTRA_EDGE_SNAP = "edgeSnap"
        const val EXTRA_AUTO_HIDE = "autoHide"
        const val EXTRA_WAIT_TIME_SEC = "waitTimeSec"

        private const val CHANNEL_ID = "shein_floating_scanner_channel"
        private const val NOTIFICATION_ID = 44021
        private const val MAX_CAPTURES = 5
        private const val MAX_OUTPUT_WIDTH_PX = 1080
        private const val JPEG_QUALITY = 80
        private const val CAPTURE_HIDE_DELAY_MS = 150L
        private const val AUTO_HIDE_DELAY_MS = 4000L
        private const val MAX_SESSION_TIMEOUT_MS = 5 * 60 * 1000L

        @Volatile
        private var eventSink: EventChannel.EventSink? = null

        @Volatile
        private var pendingCompleteImages: List<String>? = null

        private val mainHandler = Handler(Looper.getMainLooper())

        fun setEventSink(sink: EventChannel.EventSink?) {
            eventSink = sink
            if (sink != null) {
                val queued = pendingCompleteImages
                if (queued != null) {
                    pendingCompleteImages = null
                    mainHandler.post {
                        try {
                            sink.success(
                                hashMapOf(
                                    "type" to "scanComplete",
                                    "images" to queued
                                )
                            )
                        } catch (_: Throwable) {
                        }
                    }
                }
            }
        }

        fun clearInMemoryCaptures() {
            pendingCompleteImages = null
        }

        private fun emitEvent(payload: HashMap<String, Any?>) {
            mainHandler.post {
                val sink = eventSink
                if (sink != null) {
                    try {
                        sink.success(payload)
                    } catch (_: Throwable) {
                    }
                } else if (payload["type"] == "scanComplete") {
                    @Suppress("UNCHECKED_CAST")
                    pendingCompleteImages = payload["images"] as? List<String>
                }
            }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private val inMemoryCaptures = ArrayList<ByteArray>(MAX_CAPTURES)

    private var windowManager: WindowManager? = null
    private var overlayContainer: LinearLayout? = null
    private var bubbleView: TextView? = null
    private var finishView: TextView? = null
    private var cancelView: TextView? = null
    private var layoutParams: WindowManager.LayoutParams? = null

    private var mediaProjection: MediaProjection? = null
    private var projectionCallback: MediaProjection.Callback? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private var screenWidth = 1080
    private var screenHeight = 2340
    private var screenDensityDpi = 420

    private var bubbleSizeDp = 56
    private var bubbleOpacity = 0.85f
    private var edgeSnap = true
    private var autoHide = true
    private var waitTimeSec = 2

    private var isCapturing = false
    private var isReady = false
    private var isCleanedUp = false

    private val autoHideRunnable = Runnable {
        if (autoHide && overlayContainer != null && !isCapturing) {
            overlayContainer?.alpha = bubbleOpacity.coerceAtMost(0.35f)
        }
    }

    private val readyRunnable = Runnable {
        isReady = true
        updateBubbleUi()
    }

    private val sessionTimeoutRunnable = Runnable {
        cleanupAndStop(sendCancelled = true)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START
        if (action == ACTION_CANCEL) {
            cleanupAndStop(sendCancelled = true)
            return START_NOT_STICKY
        }

        bubbleSizeDp = (intent?.getIntExtra(EXTRA_BUBBLE_SIZE_DP, 56) ?: 56).coerceIn(40, 80)
        bubbleOpacity = (intent?.getFloatExtra(EXTRA_BUBBLE_OPACITY, 0.85f) ?: 0.85f).coerceIn(0.20f, 0.90f)
        edgeSnap = intent?.getBooleanExtra(EXTRA_EDGE_SNAP, true) ?: true
        autoHide = intent?.getBooleanExtra(EXTRA_AUTO_HIDE, true) ?: true
        waitTimeSec = (intent?.getIntExtra(EXTRA_WAIT_TIME_SEC, 2) ?: 2).coerceIn(1, 5)

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        @Suppress("DEPRECATION")
        val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            emitEvent(
                hashMapOf(
                    "type" to "scanError",
                    "message" to "تعذر بدء التقاط الشاشة — يرجى منح الإذن والمحاولة مرة أخرى."
                )
            )
            stopSelf()
            return START_NOT_STICKY
        }

        // يجب استدعاء startForeground بنوع mediaProjection قبل getMediaProjection على أندرويد 10–15
        startForegroundNotification()

        try {
            cleanupProjectionOnly()
            inMemoryCaptures.clear()
            pendingCompleteImages = null
            isCleanedUp = false
            isReady = false

            resolveDisplayMetrics()
            val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val projection = mgr.getMediaProjection(resultCode, resultData)
            if (projection == null) {
                emitEvent(
                    hashMapOf(
                        "type" to "scanError",
                        "message" to "تعذر تهيئة خدمة التقاط الشاشة."
                    )
                )
                cleanupAndStop(sendCancelled = false)
                return START_NOT_STICKY
            }

            mediaProjection = projection
            val cb = object : MediaProjection.Callback() {
                override fun onStop() {
                    handler.post {
                        if (!isCleanedUp) {
                            cleanupAndStop(sendCancelled = true)
                        }
                    }
                }
            }
            projectionCallback = cb
            // إلزامي على أندرويد 14+: تسجيل Callback قبل createVirtualDisplay
            projection.registerCallback(cb, handler)

            imageReader = ImageReader.newInstance(
                screenWidth,
                screenHeight,
                PixelFormat.RGBA_8888,
                2
            )
            virtualDisplay = projection.createVirtualDisplay(
                "YemenSelooSheinScanner",
                screenWidth,
                screenHeight,
                screenDensityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader!!.surface,
                null,
                handler
            )

            showFloatingBubble()
            handler.removeCallbacks(readyRunnable)
            handler.postDelayed(readyRunnable, waitTimeSec * 1000L)
            handler.removeCallbacks(sessionTimeoutRunnable)
            handler.postDelayed(sessionTimeoutRunnable, MAX_SESSION_TIMEOUT_MS)
            scheduleAutoHide()
        } catch (t: Throwable) {
            emitEvent(
                hashMapOf(
                    "type" to "scanError",
                    "message" to "فشل تشغيل الماسح الذكي: ${t.message ?: "خطأ غير متوقع"}"
                )
            )
            cleanupAndStop(sendCancelled = false)
        }

        return START_NOT_STICKY
    }

    private fun startForegroundNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "الماسح الذكي لشي إن",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "إشعار دائم أثناء قراءة أسعار سلة شي إن"
                setShowBadge(false)
            }
            nm.createNotificationChannel(channel)
        }

        val openAppIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        }
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val contentPending = if (openAppIntent != null) {
            PendingIntent.getActivity(this, 0, openAppIntent, pendingFlags)
        } else null

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("يمن سيلو")
            .setContentText("يمن سيلو يقرأ أسعار شي إن...")
            .setSmallIcon(applicationInfo.icon)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .apply {
                if (contentPending != null) setContentIntent(contentPending)
            }
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun resolveDisplayMetrics() {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            screenWidth = bounds.width().coerceAtLeast(480)
            screenHeight = bounds.height().coerceAtLeast(800)
            screenDensityDpi = resources.displayMetrics.densityDpi.coerceAtLeast(160)
        } else {
            val dm = DisplayMetrics()
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(dm)
            screenWidth = dm.widthPixels.coerceAtLeast(480)
            screenHeight = dm.heightPixels.coerceAtLeast(800)
            screenDensityDpi = dm.densityDpi.coerceAtLeast(160)
        }
    }

    private fun dpToPx(dp: Int): Int =
        (dp * resources.displayMetrics.density).roundToInt().coerceAtLeast(1)

    private fun showFloatingBubble() {
        val wm = windowManager ?: (getSystemService(Context.WINDOW_SERVICE) as WindowManager).also {
            windowManager = it
        }
        removeOverlayView()

        val bubblePx = dpToPx(bubbleSizeDp)
        val smallBtnPx = dpToPx(34)

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            clipChildren = false
            clipToPadding = false
            setPadding(dpToPx(8), dpToPx(6), dpToPx(8), dpToPx(6))
            alpha = bubbleOpacity
        }

        val bubble = TextView(this).apply {
            width = bubblePx
            height = bubblePx
            gravity = Gravity.CENTER
            maxLines = 1
            setPadding(dpToPx(4), 0, dpToPx(4), 0)
            setTextColor(Color.WHITE)
            setTypeface(Typeface.DEFAULT_BOLD)
            textSize = if (bubbleSizeDp <= 46) 11f else 12.5f
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#7C3AED"))
                setStroke(dpToPx(2), Color.WHITE)
            }
            elevation = dpToPx(6).toFloat()
        }

        val finishBtn = TextView(this).apply {
            text = "✓"
            width = smallBtnPx
            height = smallBtnPx
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setTypeface(Typeface.DEFAULT_BOLD)
            textSize = 15f
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#059669"))
                setStroke(dpToPx(2), Color.WHITE)
            }
            elevation = dpToPx(4).toFloat()
            setOnClickListener {
                wakeOverlay()
                finishScanSession()
            }
        }

        val cancelBtn = TextView(this).apply {
            text = "×"
            width = smallBtnPx
            height = smallBtnPx
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setTypeface(Typeface.DEFAULT_BOLD)
            textSize = 16f
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#DC2626"))
                setStroke(dpToPx(2), Color.WHITE)
            }
            elevation = dpToPx(4).toFloat()
            setOnClickListener {
                cleanupAndStop(sendCancelled = true)
            }
        }

        val finishLp = LinearLayout.LayoutParams(smallBtnPx, smallBtnPx).apply {
            marginStart = dpToPx(10)
        }
        val cancelLp = LinearLayout.LayoutParams(smallBtnPx, smallBtnPx).apply {
            marginStart = dpToPx(8)
        }

        container.addView(bubble, LinearLayout.LayoutParams(bubblePx, bubblePx))
        container.addView(finishBtn, finishLp)
        container.addView(cancelBtn, cancelLp)

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = (screenWidth - bubblePx - dpToPx(112)).coerceAtLeast(0)
            y = (screenHeight * 0.32f).roundToInt()
        }

        attachBubbleTouchListener(bubble, container, params, wm)

        overlayContainer = container
        bubbleView = bubble
        finishView = finishBtn
        cancelView = cancelBtn
        layoutParams = params

        updateBubbleUi()
        wm.addView(container, params)
    }

    private fun attachBubbleTouchListener(
        bubble: TextView,
        container: LinearLayout,
        params: WindowManager.LayoutParams,
        wm: WindowManager
    ) {
        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        val doubleTapTimeout = ViewConfiguration.getDoubleTapTimeout().toLong().coerceAtMost(280L)
        val longPressTimeout = ViewConfiguration.getLongPressTimeout().toLong().coerceAtLeast(500L)

        var downRawX = 0f
        var downRawY = 0f
        var startX = 0
        var startY = 0
        var moved = false
        var longPressed = false
        var lastTapTime = 0L

        val singleTapRunnable = Runnable {
            if (!longPressed) {
                captureSingleFrame()
            }
        }

        val longPressRunnable = Runnable {
            longPressed = true
            handler.removeCallbacks(singleTapRunnable)
            cleanupAndStop(sendCancelled = true)
        }

        bubble.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    wakeOverlay()
                    downRawX = event.rawX
                    downRawY = event.rawY
                    startX = params.x
                    startY = params.y
                    moved = false
                    longPressed = false
                    handler.removeCallbacks(longPressRunnable)
                    handler.postDelayed(longPressRunnable, longPressTimeout)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - downRawX).roundToInt()
                    val dy = (event.rawY - downRawY).roundToInt()
                    if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
                        moved = true
                        handler.removeCallbacks(longPressRunnable)
                        params.x = (startX + dx).coerceIn(0, (screenWidth - container.width).coerceAtLeast(0))
                        params.y = (startY + dy).coerceIn(0, (screenHeight - container.height).coerceAtLeast(0))
                        try {
                            wm.updateViewLayout(container, params)
                        } catch (_: Throwable) {
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    handler.removeCallbacks(longPressRunnable)
                    if (moved) {
                        if (edgeSnap) {
                            val center = params.x + container.width / 2
                            params.x = if (center >= screenWidth / 2) {
                                (screenWidth - container.width).coerceAtLeast(0)
                            } else {
                                0
                            }
                            try {
                                wm.updateViewLayout(container, params)
                            } catch (_: Throwable) {
                            }
                        }
                        scheduleAutoHide()
                    } else if (!longPressed) {
                        val now = System.currentTimeMillis()
                        if (now - lastTapTime <= doubleTapTimeout) {
                            // نقر مزدوج = إلغاء الجلسة
                            handler.removeCallbacks(singleTapRunnable)
                            lastTapTime = 0L
                            cleanupAndStop(sendCancelled = true)
                        } else {
                            // نقرة واحدة = التقاط بعد مهلة التمييز
                            lastTapTime = now
                            handler.removeCallbacks(singleTapRunnable)
                            handler.postDelayed(singleTapRunnable, doubleTapTimeout)
                        }
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    handler.removeCallbacks(longPressRunnable)
                    scheduleAutoHide()
                    true
                }
                else -> false
            }
        }
    }

    private fun wakeOverlay() {
        handler.removeCallbacks(autoHideRunnable)
        overlayContainer?.alpha = bubbleOpacity
        scheduleAutoHide()
    }

    private fun scheduleAutoHide() {
        handler.removeCallbacks(autoHideRunnable)
        if (autoHide) {
            handler.postDelayed(autoHideRunnable, AUTO_HIDE_DELAY_MS)
        }
    }

    private fun updateBubbleUi() {
        val count = inMemoryCaptures.size
        bubbleView?.text = if (!isReady && count == 0) "..." else "$count/$MAX_CAPTURES"
        finishView?.alpha = if (count > 0) 1.0f else 0.5f
    }

    private fun captureSingleFrame() {
        if (isCapturing || isCleanedUp) return
        if (inMemoryCaptures.size >= MAX_CAPTURES) {
            Toast.makeText(
                this,
                "تم الوصول إلى الحد الأقصى (5 لقطات) — اضغط ✓ للإرسال",
                Toast.LENGTH_SHORT
            ).show()
            return
        }

        isCapturing = true
        handler.removeCallbacks(autoHideRunnable)
        val container = overlayContainer
        container?.visibility = View.INVISIBLE
        container?.alpha = 0f

        handler.postDelayed({
            performImageAcquireWithRetry(attempt = 0)
        }, CAPTURE_HIDE_DELAY_MS)
    }

    private fun performImageAcquireWithRetry(attempt: Int) {
        if (isCleanedUp) {
            isCapturing = false
            return
        }
        val reader = imageReader
        if (reader == null) {
            restoreOverlayAfterCapture()
            return
        }

        var image: Image? = null
        try {
            image = reader.acquireLatestImage()
            if (image == null && attempt < 2) {
                handler.postDelayed({ performImageAcquireWithRetry(attempt + 1) }, 80L)
                return
            }
            if (image != null) {
                val jpegBytes = encodeImageToResizedJpeg(image)
                if (jpegBytes != null && jpegBytes.isNotEmpty() && inMemoryCaptures.size < MAX_CAPTURES) {
                    inMemoryCaptures.add(jpegBytes)
                    emitEvent(
                        hashMapOf(
                            "type" to "scanProgress",
                            "count" to inMemoryCaptures.size
                        )
                    )
                }
            }
        } catch (_: Throwable) {
            Toast.makeText(this, "تعذر التقاط هذه اللقطة، حاول مرة أخرى", Toast.LENGTH_SHORT).show()
        } finally {
            try {
                image?.close()
            } catch (_: Throwable) {
            }
        }

        isReady = true
        restoreOverlayAfterCapture()
    }

    private fun encodeImageToResizedJpeg(image: Image): ByteArray? {
        val plane = image.planes[0]
        val buffer = plane.buffer
        val pixelStride = plane.pixelStride
        val rowStride = plane.rowStride
        val width = image.width
        val height = image.height
        if (width <= 0 || height <= 0 || pixelStride <= 0) return null

        val rowPadding = (rowStride - pixelStride * width).coerceAtLeast(0)
        val paddedWidth = width + rowPadding / pixelStride

        var paddedBitmap: Bitmap? = null
        var croppedBitmap: Bitmap? = null
        var scaledBitmap: Bitmap? = null
        return try {
            paddedBitmap = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888)
            paddedBitmap.copyPixelsFromBuffer(buffer)

            croppedBitmap = if (paddedWidth != width) {
                Bitmap.createBitmap(paddedBitmap, 0, 0, width, height)
            } else {
                paddedBitmap
            }

            scaledBitmap = if (croppedBitmap.width > MAX_OUTPUT_WIDTH_PX) {
                val targetHeight = (croppedBitmap.height * (MAX_OUTPUT_WIDTH_PX.toFloat() / croppedBitmap.width))
                    .roundToInt()
                    .coerceAtLeast(1)
                Bitmap.createScaledBitmap(croppedBitmap, MAX_OUTPUT_WIDTH_PX, targetHeight, true)
            } else {
                croppedBitmap
            }

            val baos = ByteArrayOutputStream()
            scaledBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, baos)
            baos.toByteArray()
        } finally {
            if (scaledBitmap != null && scaledBitmap !== croppedBitmap) {
                scaledBitmap.recycle()
            }
            if (croppedBitmap != null && croppedBitmap !== paddedBitmap) {
                croppedBitmap.recycle()
            }
            paddedBitmap?.recycle()
        }
    }

    private fun restoreOverlayAfterCapture() {
        isCapturing = false
        val container = overlayContainer
        if (container != null && !isCleanedUp) {
            container.alpha = bubbleOpacity
            container.visibility = View.VISIBLE
            updateBubbleUi()
            scheduleAutoHide()
        }
    }

    private fun finishScanSession() {
        if (isCapturing) return
        if (inMemoryCaptures.isEmpty()) {
            Toast.makeText(
                this,
                "اضغط على الفقاعة لالتقاط لقطة واحدة على الأقل",
                Toast.LENGTH_SHORT
            ).show()
            return
        }

        val encoded = ArrayList<String>(inMemoryCaptures.size)
        for (bytes in inMemoryCaptures) {
            encoded.add(Base64.encodeToString(bytes, Base64.NO_WRAP))
        }
        inMemoryCaptures.clear()

        emitEvent(
            hashMapOf(
                "type" to "scanComplete",
                "images" to encoded
            )
        )

        bringAppToForeground()
        cleanupAndStop(sendCancelled = false)
    }

    private fun bringAppToForeground() {
        try {
            val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                )
            }
            if (launch != null) {
                startActivity(launch)
            }
        } catch (_: Throwable) {
        }
    }

    private fun removeOverlayView() {
        val view = overlayContainer
        if (view != null) {
            try {
                windowManager?.removeViewImmediate(view)
            } catch (_: Throwable) {
                try {
                    windowManager?.removeView(view)
                } catch (_: Throwable) {
                }
            }
        }
        overlayContainer = null
        bubbleView = null
        finishView = null
        cancelView = null
        layoutParams = null
    }

    private fun cleanupProjectionOnly() {
        try {
            virtualDisplay?.release()
        } catch (_: Throwable) {
        }
        virtualDisplay = null

        try {
            imageReader?.close()
        } catch (_: Throwable) {
        }
        imageReader = null

        val proj = mediaProjection
        val cb = projectionCallback
        if (proj != null && cb != null) {
            try {
                proj.unregisterCallback(cb)
            } catch (_: Throwable) {
            }
        }
        projectionCallback = null

        try {
            proj?.stop()
        } catch (_: Throwable) {
        }
        mediaProjection = null
    }

    private fun cleanupAndStop(sendCancelled: Boolean) {
        if (isCleanedUp) return
        isCleanedUp = true
        isCapturing = false

        handler.removeCallbacks(readyRunnable)
        handler.removeCallbacks(autoHideRunnable)
        handler.removeCallbacks(sessionTimeoutRunnable)
        handler.removeCallbacksAndMessages(null)

        removeOverlayView()
        cleanupProjectionOnly()
        inMemoryCaptures.clear()

        if (sendCancelled) {
            pendingCompleteImages = null
            emitEvent(hashMapOf("type" to "scanCancelled"))
            bringAppToForeground()
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Throwable) {
        }
        stopSelf()
    }

    override fun onDestroy() {
        cleanupAndStop(sendCancelled = false)
        super.onDestroy()
    }
}
