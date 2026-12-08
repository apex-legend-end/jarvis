package app.jarvis.igcontrol

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Toast
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

class CancelledException : RuntimeException("cancelled")

class FlowException(message: String) : RuntimeException(message)

/**
 * The hands of the helper. Android's accessibility system lets this service read Instagram's screen
 * and tap or type on it, the way a person with a switch device or screen reader would.
 * It can only see Instagram (see accessibility_service_config.xml).
 */
class InstagramAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: InstagramAccessibilityService? = null

        const val DUMP_FILE = "screen-map.txt"
    }

    private val ui = Handler(Looper.getMainLooper())
    private val running = AtomicBoolean(false)

    @Volatile
    private var cancelled = false

    lateinit var prefs: Prefs
        private set

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    // We read the screen on demand, so events themselves are not needed.
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    // ------------------------------------------------------------------ starting and stopping

    /** Returns a plain-words reason why the job cannot start, or null when it can. */
    fun canStart(job: Job): String? {
        if (running.get()) return "Jarvis is already busy in Instagram. Tap the red Stop pill, or wait for it to finish."
        if (job is Job.Dm || job is Job.PostStory) return Pacing.sendBlockedReason(prefs)
        return null
    }

    /** Runs a job on a background thread. Instagram must already be opening. */
    fun start(job: Job, photo: Photo?) {
        cancelled = false
        running.set(true)
        Overlays.showPill(this, "Jarvis is working in Instagram. Tap here to stop") { cancel() }
        val self = this
        thread(name = "jarvis-instagram") {
            val result: String = try {
                Flows(self, prefs).run(job, photo)
            } catch (e: CancelledException) {
                "Stopped."
            } catch (e: FlowException) {
                e.message ?: "That did not work."
            } catch (e: Exception) {
                "Something went wrong: " + (e.message ?: e.javaClass.simpleName)
            } finally {
                Overlays.hidePill()
                Overlays.dismissConfirm()
                running.set(false)
            }
            prefs.lastResult = result
            toast(result)
        }
    }

    fun cancel() {
        cancelled = true
        Overlays.dismissConfirm()
    }

    fun toast(message: String) {
        ui.post { Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show() }
    }

    // ------------------------------------------------------------------ waiting and pacing

    fun checkCancel() {
        if (cancelled) throw CancelledException()
    }

    fun sleepMs(ms: Long) {
        var left = ms
        while (left > 0L) {
            checkCancel()
            val slice = if (left < 100L) left else 100L
            Thread.sleep(slice)
            left -= slice
        }
    }

    /** A human-sized pause between steps. */
    fun pause(pace: String) {
        sleepMs(Pacing.pauseMs(pace))
    }

    /** Repeats [block] until it returns something, or the time runs out. */
    fun <T> waitFor(timeoutMs: Long, block: () -> T?): T? {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            checkCancel()
            val value = block()
            if (value != null) return value
            Thread.sleep(350L)
        }
        return null
    }

    // ------------------------------------------------------------------ reading the screen

    fun findNode(match: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo? {
        val root = rootInActiveWindow ?: return null
        return search(root, match, 0)
    }

    private fun search(node: AccessibilityNodeInfo, match: (AccessibilityNodeInfo) -> Boolean, depth: Int): AccessibilityNodeInfo? {
        if (depth > 60) return null
        if (match(node)) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = search(child, match, depth + 1)
            if (found != null) return found
        }
        return null
    }

    private fun labelMatches(node: AccessibilityNodeInfo, labels: List<String>): Boolean {
        val t = node.text?.toString()?.trim()
        val d = node.contentDescription?.toString()?.trim()
        for (label in labels) {
            if (t != null && t.equals(label, ignoreCase = true)) return true
            if (d != null && d.equals(label, ignoreCase = true)) return true
        }
        return false
    }

    /** A visible thing on screen whose text or description is exactly one of [labels]. */
    fun findLabel(labels: List<String>): AccessibilityNodeInfo? =
        findNode { it.isVisibleToUser && labelMatches(it, labels) }

    fun findEditText(): AccessibilityNodeInfo? =
        findNode { it.isVisibleToUser && (it.isEditable || it.className?.toString() == "android.widget.EditText") }

    // ------------------------------------------------------------------ acting on the screen

    /** Taps a node, or the nearest tappable thing around it, or the middle of it as a last resort. */
    fun click(node: AccessibilityNodeInfo): Boolean {
        var current: AccessibilityNodeInfo? = node
        var hops = 0
        while (current != null && hops < 6) {
            if (current.isClickable && current.isEnabled) {
                if (current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            }
            current = current.parent
            hops++
        }
        val r = Rect()
        node.getBoundsInScreen(r)
        return tap(r.centerX().toFloat(), r.centerY().toFloat())
    }

    private fun tap(x: Float, y: Float): Boolean {
        val path = Path()
        path.moveTo(x, y)
        val stroke = GestureDescription.StrokeDescription(path, 0L, 80L)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatchGesture(gesture, null, null)
    }

    fun back() {
        performGlobalAction(GLOBAL_ACTION_BACK)
    }

    private fun setText(node: AccessibilityNodeInfo, text: String): Boolean {
        val args = Bundle()
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    /** Types into a box a few words at a time, with small pauses, like a person would. */
    fun typeText(field: AccessibilityNodeInfo, text: String, pace: String): Boolean {
        field.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        field.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        sleepMs(400L)
        var target = field
        var built = ""
        val words = text.split(" ")
        for (index in words.indices) {
            built = if (index == 0) words[index] else built + " " + words[index]
            if (!setText(target, built)) {
                // Instagram may have redrawn the box; look it up again once.
                val again = findEditText() ?: return false
                target = again
                if (!setText(target, built)) return false
            }
            sleepMs(Pacing.typingMs(pace))
        }
        return true
    }

    /** Asks you a yes/no question on top of Instagram. Returns true if you said yes (or if asking is switched off). */
    fun confirm(title: String, body: String, image: Bitmap?, okLabel: String): Boolean {
        if (!prefs.askBeforeSend) return true
        val decision = Overlays.showConfirm(this, title, body, image, okLabel)
        val end = System.currentTimeMillis() + 120_000L
        while (decision.answer == 0) {
            if (cancelled || System.currentTimeMillis() > end) {
                Overlays.dismissConfirm()
                throw CancelledException()
            }
            Thread.sleep(150L)
        }
        return decision.answer == 1
    }

    // ------------------------------------------------------------------ the "screen map" tool

    /** Writes a text list of what is on screen right now, so wording can be checked or fixed. */
    fun dumpScreen(): String {
        val root = rootInActiveWindow
            ?: return "Nothing to show. Open Instagram on the screen you want to capture, then try again."
        val sb = StringBuilder()
        sb.append("Screen map from ").append(root.packageName).append('\n')
        sb.append("Each label is cut to 40 characters. Check for private names before sharing.\n\n")
        var lines = 0

        fun walk(node: AccessibilityNodeInfo, depth: Int) {
            if (lines > 700 || depth > 40) return
            val rect = Rect()
            node.getBoundsInScreen(rect)
            val t = node.text?.toString()?.take(40)
            val d = node.contentDescription?.toString()?.take(40)
            if (t != null || d != null || node.isClickable || node.isEditable) {
                lines++
                sb.append("  ".repeat(if (depth > 12) 12 else depth))
                sb.append(node.className?.toString()?.substringAfterLast('.') ?: "?")
                if (t != null) sb.append(" text=\"").append(t).append('"')
                if (d != null) sb.append(" desc=\"").append(d).append('"')
                if (node.isClickable) sb.append(" CLICKABLE")
                if (node.isEditable) sb.append(" EDITABLE")
                if (!node.isVisibleToUser) sb.append(" hidden")
                val id = node.viewIdResourceName
                if (id != null) sb.append(" id=").append(id.substringAfter(':'))
                sb.append(" [").append(rect.left).append(',').append(rect.top).append(',')
                    .append(rect.right).append(',').append(rect.bottom).append("]\n")
            }
            for (i in 0 until node.childCount) {
                val child = node.getChild(i) ?: continue
                walk(child, depth + 1)
            }
        }

        walk(root, 0)
        return sb.toString()
    }

    /** After [delayMs], saves a screen map to a file the app screen can show. */
    fun scheduleDump(delayMs: Long) {
        val self = this
        ui.postDelayed({
            thread(name = "jarvis-dump") {
                val text = dumpScreen()
                File(self.filesDir, DUMP_FILE).writeText(text)
                self.toast("Screen map saved. Open the Jarvis helper app to see it.")
            }
        }, delayMs)
    }
}
