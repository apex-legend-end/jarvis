package app.jarvis.igcontrol

import android.content.Context

/** The few settings this app keeps. They stay on the phone. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("jarvis_ig", Context.MODE_PRIVATE)

    /** On by default: a pop-up asks you before anything is sent or posted. */
    var askBeforeSend: Boolean
        get() = sp.getBoolean("ask", true)
        set(value) {
            sp.edit().putBoolean("ask", value).apply()
        }

    /** "careful" (slower, the default) or "normal". */
    var pace: String
        get() = sp.getString("pace", "careful") ?: "careful"
        set(value) {
            sp.edit().putString("pace", value).apply()
        }

    /** Optional Facebook App ID for Instagram's official story-sharing hand-off. */
    var storyAppId: String
        get() = sp.getString("story_app_id", "") ?: ""
        set(value) {
            sp.edit().putString("story_app_id", value.trim()).apply()
        }

    var lastResult: String
        get() = sp.getString("last_result", "") ?: ""
        set(value) {
            sp.edit().putString("last_result", value).apply()
        }

    /** Times (in the last 24 hours) when a message was sent or a story posted. */
    fun sendTimes(): List<Long> {
        val raw = sp.getString("sends", "") ?: ""
        val cutoff = System.currentTimeMillis() - 24L * 3600_000L
        return raw.split(",").mapNotNull { it.toLongOrNull() }.filter { it > cutoff }
    }

    fun recordSend() {
        val all = sendTimes() + System.currentTimeMillis()
        sp.edit().putString("sends", all.joinToString(",")).apply()
    }
}
