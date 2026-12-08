package app.jarvis.igcontrol

import android.net.Uri

/** Things the helper can be asked to do. They arrive as links like jarvisig://dm?user=sam&text=hello */
sealed class Job {
    data class Search(val query: String) : Job()
    data class Profile(val user: String) : Job()
    data class Dm(val user: String, val query: String, val text: String) : Job()
    object PostStory : Job()
    object StoryCamera : Job()

    companion object {
        fun fromUri(uri: Uri): Job? {
            if (uri.scheme != "jarvisig") return null
            val action = uri.host ?: return null

            fun param(name: String): String = (uri.getQueryParameter(name) ?: "").trim()

            return when (action) {
                "search" -> {
                    val q = param("q")
                    if (q.isEmpty()) null else Search(q)
                }
                "profile" -> {
                    val u = param("user")
                    if (u.isEmpty()) null else Profile(u)
                }
                "dm" -> {
                    val text = param("text")
                    val user = param("user")
                    val q = param("q")
                    if (text.isEmpty() || (user.isEmpty() && q.isEmpty())) null else Dm(user, q, text)
                }
                "story" -> PostStory
                "camera" -> StoryCamera
                else -> null
            }
        }
    }
}
