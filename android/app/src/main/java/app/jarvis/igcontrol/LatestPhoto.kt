package app.jarvis.igcontrol

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size

class Photo(val uri: Uri, val mime: String)

object LatestPhoto {
    /** The newest picture in the phone's gallery, or null if none can be read. */
    fun find(context: Context): Photo? {
        val collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        val projection = arrayOf(MediaStore.Images.Media._ID, MediaStore.Images.Media.MIME_TYPE)
        val order = MediaStore.Images.Media.DATE_ADDED + " DESC"
        context.contentResolver.query(collection, projection, null, null, order)?.use { c ->
            if (c.moveToFirst()) {
                val id = c.getLong(0)
                val mime = c.getString(1) ?: "image/jpeg"
                return Photo(ContentUris.withAppendedId(collection, id), mime)
            }
        }
        return null
    }

    /** A small preview for the "are you sure?" pop-up. Null on older phones. */
    fun thumbnail(context: Context, uri: Uri): Bitmap? {
        if (Build.VERSION.SDK_INT < 29) return null
        return try {
            context.contentResolver.loadThumbnail(uri, Size(480, 480), null)
        } catch (e: Exception) {
            null
        }
    }
}
