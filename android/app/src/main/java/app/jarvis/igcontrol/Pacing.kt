package app.jarvis.igcontrol

import kotlin.random.Random

/**
 * Makes the helper act like a patient person rather than a script:
 * random pauses between steps, typing a few words at a time, and hard limits on how much it will send.
 * This lowers the chance of Instagram noticing automation, but it cannot remove that risk.
 */
object Pacing {
    const val MAX_PER_HOUR = 10
    const val MAX_PER_DAY = 40
    const val MIN_GAP_MS = 30_000L

    /** Pause between steps. */
    fun pauseMs(pace: String): Long =
        if (pace == "normal") Random.nextLong(700L, 1700L) else Random.nextLong(1500L, 3500L)

    /** Pause between words while typing. */
    fun typingMs(pace: String): Long =
        if (pace == "normal") Random.nextLong(120L, 380L) else Random.nextLong(220L, 700L)

    /** Returns null when sending is allowed, otherwise the reason in plain words. */
    fun sendBlockedReason(prefs: Prefs): String? {
        val now = System.currentTimeMillis()
        val times = prefs.sendTimes()
        val last = times.maxOrNull()
        if (last != null && now - last < MIN_GAP_MS) {
            val wait = (MIN_GAP_MS - (now - last)) / 1000L + 1L
            return "To keep things natural, wait about $wait more seconds before the next message or story."
        }
        if (times.count { now - it < 3600_000L } >= MAX_PER_HOUR) {
            return "That is $MAX_PER_HOUR messages or stories in the last hour, which is the safety limit. Try again later."
        }
        if (times.size >= MAX_PER_DAY) {
            return "That is $MAX_PER_DAY messages or stories in the last day, which is the safety limit. Try again tomorrow."
        }
        return null
    }
}
