package app.jarvis.igcontrol

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.accessibility.AccessibilityNodeInfo

/**
 * The step-by-step recipes: search someone, open a chat, type and send, post a story.
 * Each step looks at the screen, waits like a person would, then acts.
 */
class Flows(private val s: InstagramAccessibilityService, private val prefs: Prefs) {

    companion object {
        private fun cleanUser(user: String): String =
            user.trim().removePrefix("@").filter { it.isLetterOrDigit() || it == '.' || it == '_' }

        private fun viewIntent(url: String): Intent =
            Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(Labels.INSTAGRAM)

        private fun storyIntent(photo: Photo, appId: String): Intent {
            val intent: Intent
            if (appId.isNotEmpty()) {
                // Instagram's official hand-off. It needs a Facebook App ID.
                intent = Intent("com.instagram.share.ADD_TO_STORY")
                intent.setDataAndType(photo.uri, photo.mime)
                intent.putExtra("source_application", appId)
            } else {
                // Plain "share this picture to Instagram".
                intent = Intent(Intent.ACTION_SEND)
                intent.type = photo.mime
                intent.putExtra(Intent.EXTRA_STREAM, photo.uri)
            }
            intent.setPackage(Labels.INSTAGRAM)
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            intent.clipData = ClipData.newRawUri("photo", photo.uri)
            return intent
        }

        /**
         * Builds the link that opens Instagram in the right place.
         * It is started from the app screen, because Android only lets a visible app open another one.
         */
        fun launchIntent(context: Context, job: Job, photo: Photo?, storyAppId: String): Intent {
            val pm = context.packageManager
            val launcher = pm.getLaunchIntentForPackage(Labels.INSTAGRAM)
                ?: throw FlowException("Instagram is not installed on this phone.")
            val intent: Intent = when (job) {
                is Job.Profile -> viewIntent("https://www.instagram.com/" + cleanUser(job.user) + "/")
                is Job.Dm ->
                    if (job.user.isNotEmpty()) viewIntent("https://www.instagram.com/" + cleanUser(job.user) + "/")
                    else launcher
                is Job.Search -> launcher
                is Job.StoryCamera -> viewIntent("instagram://story-camera")
                is Job.PostStory -> storyIntent(photo ?: throw FlowException("No photo to post."), storyAppId)
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(pm) == null) {
                throw FlowException("Instagram would not accept that link. Try updating Instagram.")
            }
            return intent
        }
    }

    private val pace: String
        get() = prefs.pace

    fun run(job: Job, photo: Photo?): String {
        s.pause(pace) // give Instagram a moment to come up
        return when (job) {
            is Job.Search -> {
                val name = openProfileViaSearch(job.query)
                "Opened $name."
            }
            is Job.Profile -> {
                waitForProfile()
                "Opened @" + cleanUser(job.user) + "."
            }
            is Job.Dm -> sendDirectMessage(job)
            is Job.StoryCamera -> "Opened the Instagram story camera."
            is Job.PostStory -> postStory(photo)
        }
    }

    // ------------------------------------------------------------------ profile and search

    private fun waitForProfile(): AccessibilityNodeInfo =
        s.waitFor(20_000L) { s.findLabel(Labels.PROFILE_MARKERS) }
            ?: throw FlowException("I could not see an Instagram profile on screen. Open Instagram and try again.")

    /** Searches for a name, opens the first matching person and returns what Instagram called them. */
    private fun openProfileViaSearch(query: String): String {
        var tab = s.waitFor(10_000L) { s.findLabel(Labels.SEARCH_TAB) }
        if (tab == null) {
            // Probably deep inside Instagram somewhere: step back once and look again.
            s.back()
            s.pause(pace)
            tab = s.waitFor(10_000L) { s.findLabel(Labels.SEARCH_TAB) }
        }
        if (tab == null) {
            throw FlowException("I could not find Instagram's search tab. Open Instagram's home screen and try again.")
        }
        s.pause(pace)
        s.click(tab)
        s.pause(pace)

        val bar = s.waitFor(10_000L) { s.findEditText() ?: s.findLabel(Labels.SEARCH_FIELD) }
            ?: throw FlowException("I could not find Instagram's search box.")
        s.click(bar)
        val field = s.waitFor(8_000L) { s.findEditText() }
            ?: throw FlowException("The search box did not open.")
        if (!s.typeText(field, query, pace)) throw FlowException("I could not type in the search box.")
        s.pause(pace)

        val accounts = s.waitFor(6_000L) { s.findLabel(Labels.ACCOUNTS_TAB) }
        if (accounts != null) {
            s.click(accounts)
            s.pause(pace)
        }

        val needle = query.lowercase()
        val row = s.waitFor(12_000L) {
            s.findNode { n ->
                n.isVisibleToUser &&
                    !n.isEditable &&
                    n.className?.toString() != "android.widget.EditText" &&
                    textHas(n, needle)
            }
        } ?: throw FlowException("I could not find anyone matching \"$query\".")

        val name = (row.text ?: row.contentDescription)?.toString()?.take(40) ?: query
        s.pause(pace)
        s.click(row)
        waitForProfile()
        return name
    }

    private fun textHas(node: AccessibilityNodeInfo, needle: String): Boolean {
        val t = node.text?.toString()?.lowercase()
        val d = node.contentDescription?.toString()?.lowercase()
        return (t != null && t.contains(needle)) || (d != null && d.contains(needle))
    }

    // ------------------------------------------------------------------ direct message

    private fun sendDirectMessage(job: Job.Dm): String {
        val who: String
        if (job.user.isNotEmpty()) {
            waitForProfile()
            who = "@" + cleanUser(job.user)
        } else {
            who = openProfileViaSearch(job.query)
        }
        s.pause(pace)

        val messageButton = s.waitFor(10_000L) { s.findLabel(Labels.MESSAGE_BUTTON) }
            ?: throw FlowException("There is no Message button on $who's profile. The account may not accept messages.")
        s.click(messageButton)
        s.pause(pace)

        val field = s.waitFor(15_000L) { s.findEditText() }
            ?: throw FlowException("The message box did not open.")
        if (!s.typeText(field, job.text, pace)) throw FlowException("I could not type into the message box.")
        s.pause(pace)

        val ok = s.confirm("Send this Instagram message?", "To $who:\n\n" + job.text, null, "Send")
        if (!ok) return "Cancelled. The message is typed but was not sent."

        val send = s.waitFor(8_000L) { s.findLabel(Labels.SEND_BUTTON) }
            ?: throw FlowException("The message is typed, but I could not find the Send button. You can press it yourself.")
        s.pause(pace)
        s.click(send)
        prefs.recordSend()
        s.sleepMs(1500L)
        return "Message sent to $who."
    }

    // ------------------------------------------------------------------ story

    private fun findPublishButton(): AccessibilityNodeInfo? {
        val editorOpen = s.findLabel(Labels.STORY_MARKERS) != null
        for (label in Labels.STORY_PUBLISH) {
            if (label in Labels.STORY_PUBLISH_NEEDS_MARKER && !editorOpen) continue
            val node = s.findLabel(listOf(label))
            if (node != null) return node
        }
        return null
    }

    private fun postStory(photo: Photo?): String {
        val thumb = if (photo != null) LatestPhoto.thumbnail(s, photo.uri) else null
        var entryClicked = false
        var nextClicks = 0
        val end = System.currentTimeMillis() + 60_000L

        while (System.currentTimeMillis() < end) {
            s.checkCancel()

            val publish = findPublishButton()
            if (publish != null) {
                s.pause(pace)
                val ok = s.confirm(
                    "Post your latest photo to your story?",
                    "Check the screen behind this, then tap Post.",
                    thumb,
                    "Post"
                )
                if (!ok) return "Cancelled. Nothing was posted."
                val target = findPublishButton() ?: publish
                s.click(target)
                prefs.recordSend()
                s.sleepMs(2000L)
                return "Posted your latest photo to your story."
            }

            if (!entryClicked) {
                val entry = s.findLabel(Labels.STORY_ENTRY)
                if (entry != null) {
                    s.pause(pace)
                    s.click(entry)
                    entryClicked = true
                    continue
                }
            }

            if (nextClicks < 2) {
                val next = s.findLabel(Labels.NEXT_BUTTON)
                if (next != null) {
                    s.pause(pace)
                    s.click(next)
                    nextClicks++
                    continue
                }
            }

            s.sleepMs(500L)
        }
        throw FlowException(
            "I could not reach Instagram's final story button. Use \"Capture Instagram screen\" in the helper app and send me the result so the wording can be fixed."
        )
    }
}
