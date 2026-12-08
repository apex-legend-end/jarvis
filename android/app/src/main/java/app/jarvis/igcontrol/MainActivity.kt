package app.jarvis.igcontrol

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import java.io.File

/**
 * The only screen of the helper app: setup steps, safety switches, and a small test area.
 * It also catches links from the Jarvis web app (jarvisig://...).
 */
class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private lateinit var statusView: TextView
    private lateinit var resultView: TextView
    private lateinit var mapView: TextView
    private lateinit var userField: EditText
    private lateinit var textField: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        setContentView(buildScreen())
        handleLink(intent)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleLink(intent)
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    // ------------------------------------------------------------------ links and jobs

    private fun handleLink(intent: Intent?) {
        val data = intent?.data ?: return
        val job = Job.fromUri(data)
        if (job == null) {
            say("I did not understand that link.")
            return
        }
        startJob(job, true)
    }

    private fun startJob(job: Job, fromLink: Boolean) {
        val svc = InstagramAccessibilityService.instance
        if (svc == null) {
            say("Accessibility access is switched off. Use step 1 on this screen to turn it on.")
            return
        }
        val blocked = svc.canStart(job)
        if (blocked != null) {
            say(blocked)
            return
        }
        var photo: Photo? = null
        if (job is Job.PostStory) {
            if (!hasPhotoPermission()) {
                say("Allow photo access first (step 2).")
                return
            }
            photo = LatestPhoto.find(this)
            if (photo == null) {
                say("I could not find a photo on this phone.")
                return
            }
        }
        val intent: Intent
        try {
            intent = Flows.launchIntent(this, job, photo, prefs.storyAppId)
        } catch (e: FlowException) {
            say(e.message ?: "I could not open Instagram.")
            return
        }
        try {
            startActivity(intent)
        } catch (e: Exception) {
            say("Instagram would not open: " + (e.message ?: "unknown reason"))
            return
        }
        svc.start(job, photo)
        if (fromLink) finish()
    }

    // ------------------------------------------------------------------ status

    private fun accessibilityOn(): Boolean = InstagramAccessibilityService.instance != null

    private fun hasPhotoPermission(): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun instagramInstalled(): Boolean = packageManager.getLaunchIntentForPackage(Labels.INSTAGRAM) != null

    private fun refresh() {
        val sb = StringBuilder()
        sb.append(if (accessibilityOn()) "✅ Accessibility access: ON\n" else "❌ Accessibility access: OFF (step 1)\n")
        sb.append(if (hasPhotoPermission()) "✅ Photo access: allowed\n" else "⚠ Photo access: not allowed (step 2, only for stories)\n")
        sb.append(if (instagramInstalled()) "✅ Instagram: found\n" else "❌ Instagram: not installed\n")
        statusView.text = sb.toString().trimEnd()
        val last = prefs.lastResult
        resultView.text = if (last.isEmpty()) "Nothing has run yet." else "Last result: $last"
    }

    private fun say(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        prefs.lastResult = message
        if (::resultView.isInitialized) resultView.text = "Last result: $message"
    }

    // ------------------------------------------------------------------ screen building

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density + 0.5f).toInt()

    private fun heading(text: String): TextView {
        val t = TextView(this)
        t.text = text
        t.textSize = 18f
        t.setTypeface(t.typeface, android.graphics.Typeface.BOLD)
        t.setPadding(0, dp(22), 0, dp(6))
        return t
    }

    private fun body(text: String): TextView {
        val t = TextView(this)
        t.text = text
        t.textSize = 15f
        t.setPadding(0, dp(2), 0, dp(6))
        return t
    }

    private fun button(text: String, onClick: () -> Unit): Button {
        val b = Button(this)
        b.text = text
        b.isAllCaps = false
        b.setOnClickListener { onClick() }
        return b
    }

    private fun field(hint: String, multiline: Boolean = false): EditText {
        val e = EditText(this)
        e.hint = hint
        e.inputType = if (multiline) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE else InputType.TYPE_CLASS_TEXT
        return e
    }

    private fun buildScreen(): View {
        val column = LinearLayout(this)
        column.orientation = LinearLayout.VERTICAL
        column.setPadding(dp(18), dp(24), dp(18), dp(40))

        val title = TextView(this)
        title.text = "Jarvis Instagram Helper"
        title.textSize = 24f
        title.setTypeface(title.typeface, android.graphics.Typeface.BOLD)
        column.addView(title)
        column.addView(body("Lets the Jarvis assistant operate the Instagram app on this phone: find people, type and send direct messages, and post your latest photo to your story. It always asks you first unless you switch that off."))

        statusView = TextView(this)
        statusView.textSize = 15f
        statusView.setPadding(0, dp(10), 0, dp(4))
        column.addView(statusView)
        resultView = body("")
        column.addView(resultView)

        column.addView(heading("Set up"))
        column.addView(body("1. Turn on \"Jarvis Instagram Helper\" in Accessibility. The helper can only see Instagram, nothing else."))
        column.addView(button("1. Open Accessibility settings") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        })
        column.addView(body("If the switch is greyed out and says \"Restricted setting\": open App info below, tap the three dots at the top right, choose \"Allow restricted settings\", then go back to step 1."))
        column.addView(button("Open this app's App info") {
            val i = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            i.data = Uri.parse("package:$packageName")
            startActivity(i)
        })
        column.addView(body("2. Only for stories: let the helper find your newest photo (choose \"Allow all\")."))
        column.addView(button("2. Allow photo access") {
            val perm = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE
            requestPermissions(arrayOf(perm), 1)
        })

        column.addView(heading("Safety"))
        val ask = Switch(this)
        ask.text = "Ask me before sending or posting"
        ask.textSize = 16f
        ask.isChecked = prefs.askBeforeSend
        ask.setOnCheckedChangeListener { _, checked ->
            prefs.askBeforeSend = checked
            if (!checked) say("Careful: messages and stories will now go out without asking.")
        }
        column.addView(ask)

        column.addView(body("Speed:"))
        val group = RadioGroup(this)
        val careful = RadioButton(this)
        careful.text = "Careful (slow, like a patient person)"
        careful.id = View.generateViewId()
        val normal = RadioButton(this)
        normal.text = "Normal (a little quicker)"
        normal.id = View.generateViewId()
        group.addView(careful)
        group.addView(normal)
        group.check(if (prefs.pace == "normal") normal.id else careful.id)
        group.setOnCheckedChangeListener { _, id -> prefs.pace = if (id == normal.id) "normal" else "careful" }
        column.addView(group)
        column.addView(body("Built-in limits: at most ${Pacing.MAX_PER_HOUR} messages or stories an hour, ${Pacing.MAX_PER_DAY} a day, and at least ${Pacing.MIN_GAP_MS / 1000} seconds between them. A red Stop pill shows on screen whenever the helper is working."))

        column.addView(heading("Try it"))
        userField = field("Instagram username, or a name to search")
        column.addView(userField)
        textField = field("Message to send (for the message test)", true)
        column.addView(textField)
        column.addView(button("Open this person's profile") {
            val u = userField.text.toString().trim()
            if (u.isEmpty()) say("Type a username first.") else startJob(if (u.contains(' ')) Job.Search(u) else Job.Profile(u), false)
        })
        column.addView(button("Search for this person") {
            val u = userField.text.toString().trim()
            if (u.isEmpty()) say("Type a name first.") else startJob(Job.Search(u), false)
        })
        column.addView(button("Type this message to them") {
            val u = userField.text.toString().trim()
            val t = textField.text.toString().trim()
            if (u.isEmpty() || t.isEmpty()) say("Type a username and a message first.")
            else startJob(if (u.contains(' ')) Job.Dm("", u, t) else Job.Dm(u, "", t), false)
        })
        column.addView(button("Post my latest photo to my story") { startJob(Job.PostStory, false) })
        column.addView(button("Open the story camera") { startJob(Job.StoryCamera, false) })

        column.addView(heading("If something stops working"))
        column.addView(body("Instagram changes its screens now and then. This takes a text snapshot of whatever Instagram is showing, so the wording the helper looks for can be fixed."))
        column.addView(button("Capture Instagram screen (in 8 seconds)") {
            val svc = InstagramAccessibilityService.instance
            if (svc == null) {
                say("Turn on accessibility access first.")
            } else {
                svc.scheduleDump(8000L)
                say("Now switch to Instagram and open the screen you want to capture.")
                moveTaskToBack(true)
            }
        })
        column.addView(button("Show the last screen map") { showMap() })
        mapView = TextView(this)
        mapView.textSize = 12f
        mapView.typeface = android.graphics.Typeface.MONOSPACE
        mapView.setTextIsSelectable(true)
        column.addView(mapView)
        column.addView(button("Copy the screen map") {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("screen map", mapView.text.toString()))
            say("Copied.")
        })

        column.addView(heading("Optional: Instagram's official story hand-off"))
        column.addView(body("If you have a Facebook App ID, enter it here and stories are handed over using Instagram's own method. Leave empty to use the plain share instead."))
        val appId = field("Facebook App ID (optional)")
        appId.setText(prefs.storyAppId)
        column.addView(appId)
        column.addView(button("Save App ID") {
            prefs.storyAppId = appId.text.toString()
            say("Saved.")
        })

        val scroll = ScrollView(this)
        scroll.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        scroll.addView(column)
        return scroll
    }

    private fun showMap() {
        val f = File(filesDir, InstagramAccessibilityService.DUMP_FILE)
        mapView.text = if (f.exists()) f.readText() else "No screen map yet. Use the capture button first."
    }
}
