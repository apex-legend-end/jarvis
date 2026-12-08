package app.jarvis.igcontrol

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Two small windows drawn on top of Instagram by the accessibility service:
 *  - a red "Stop" pill while Jarvis is working
 *  - the "Send this?" question
 * Accessibility overlays need no extra permission.
 */
object Overlays {
    /** answer: 0 = still waiting, 1 = yes, 2 = no */
    class Decision {
        @Volatile
        var answer: Int = 0
    }

    private val main = Handler(Looper.getMainLooper())
    private var confirmView: View? = null
    private var pillView: View? = null
    private var wm: WindowManager? = null

    private fun dp(context: Context, v: Int): Int = (v * context.resources.displayMetrics.density + 0.5f).toInt()

    private fun rounded(color: String, radius: Int, strokeColor: String? = null, strokeWidth: Int = 0): GradientDrawable {
        val d = GradientDrawable()
        d.setColor(Color.parseColor(color))
        d.setCornerRadius(radius.toFloat())
        if (strokeColor != null) d.setStroke(strokeWidth, Color.parseColor(strokeColor))
        return d
    }

    private fun params(gravity: Int, widthMatch: Boolean, yOffset: Int): WindowManager.LayoutParams {
        val lp = WindowManager.LayoutParams(
            if (widthMatch) WindowManager.LayoutParams.MATCH_PARENT else WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = gravity
        lp.y = yOffset
        return lp
    }

    fun showConfirm(context: Context, title: String, body: String, image: Bitmap?, okLabel: String): Decision {
        val decision = Decision()
        main.post {
            removeConfirmNow()
            val manager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            wm = manager

            val card = LinearLayout(context)
            card.orientation = LinearLayout.VERTICAL
            card.setPadding(dp(context, 18), dp(context, 16), dp(context, 18), dp(context, 16))
            card.background = rounded("#F20D1624", dp(context, 20), "#46DCFF", dp(context, 1))

            val titleView = TextView(context)
            titleView.text = title
            titleView.setTextColor(Color.WHITE)
            titleView.textSize = 18f
            titleView.setTypeface(titleView.typeface, android.graphics.Typeface.BOLD)
            card.addView(titleView)

            if (image != null) {
                val iv = ImageView(context)
                iv.setImageBitmap(image)
                iv.adjustViewBounds = true
                iv.scaleType = ImageView.ScaleType.CENTER_CROP
                val ilp = LinearLayout.LayoutParams(dp(context, 120), dp(context, 120))
                ilp.topMargin = dp(context, 10)
                card.addView(iv, ilp)
            }

            val bodyView = TextView(context)
            bodyView.text = body
            bodyView.setTextColor(Color.parseColor("#D6E4F5"))
            bodyView.textSize = 15f
            bodyView.setPadding(0, dp(context, 8), 0, dp(context, 12))
            bodyView.maxLines = 8
            card.addView(bodyView)

            val row = LinearLayout(context)
            row.orientation = LinearLayout.HORIZONTAL

            val cancel = Button(context)
            cancel.text = "Cancel"
            cancel.setTextColor(Color.WHITE)
            cancel.background = rounded("#33475F", dp(context, 14))
            cancel.setOnClickListener {
                decision.answer = 2
                removeConfirmNow()
            }

            val ok = Button(context)
            ok.text = okLabel
            ok.setTextColor(Color.parseColor("#032133"))
            ok.background = rounded("#46DCFF", dp(context, 14))
            ok.setOnClickListener {
                decision.answer = 1
                removeConfirmNow()
            }

            val blp = LinearLayout.LayoutParams(0, dp(context, 48), 1f)
            blp.rightMargin = dp(context, 6)
            val blp2 = LinearLayout.LayoutParams(0, dp(context, 48), 1f)
            blp2.leftMargin = dp(context, 6)
            row.addView(cancel, blp)
            row.addView(ok, blp2)
            card.addView(row)

            val lp = params(Gravity.BOTTOM, true, dp(context, 36))
            lp.horizontalMargin = 0.03f
            try {
                manager.addView(card, lp)
                confirmView = card
            } catch (e: Exception) {
                decision.answer = 2
            }
        }
        return decision
    }

    fun dismissConfirm() {
        main.post { removeConfirmNow() }
    }

    private fun removeConfirmNow() {
        val v = confirmView
        if (v != null) {
            try {
                wm?.removeView(v)
            } catch (e: Exception) {
                // already gone
            }
        }
        confirmView = null
    }

    fun showPill(context: Context, label: String, onStop: () -> Unit) {
        main.post {
            removePillNow()
            val manager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
            wm = manager
            val tv = TextView(context)
            tv.text = label
            tv.setTextColor(Color.WHITE)
            tv.textSize = 14f
            tv.setPadding(dp(context, 16), dp(context, 10), dp(context, 16), dp(context, 10))
            tv.background = rounded("#E6B3203A", dp(context, 24))
            tv.setOnClickListener { onStop() }
            val lp = params(Gravity.TOP or Gravity.CENTER_HORIZONTAL, false, dp(context, 56))
            try {
                manager.addView(tv, lp)
                pillView = tv
            } catch (e: Exception) {
                // could not show; the job still works
            }
        }
    }

    fun hidePill() {
        main.post { removePillNow() }
    }

    private fun removePillNow() {
        val v = pillView
        if (v != null) {
            try {
                wm?.removeView(v)
            } catch (e: Exception) {
                // already gone
            }
        }
        pillView = null
    }
}
