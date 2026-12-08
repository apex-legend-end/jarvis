package app.jarvis.igcontrol

/**
 * Every word the helper looks for on Instagram's screens lives here.
 * If Instagram changes its wording, or your phone is not set to English, edit these lists
 * (use "Capture Instagram screen" in the app to see the real words on your phone).
 */
object Labels {
    const val INSTAGRAM = "com.instagram.android"

    /** Button on someone's profile that opens a chat. */
    val MESSAGE_BUTTON = listOf("Message")

    /** Button that sends the typed message. */
    val SEND_BUTTON = listOf("Send")

    /** Bottom bar tab that opens search. */
    val SEARCH_TAB = listOf("Search and explore", "Search")

    /** The search box on the search tab. */
    val SEARCH_FIELD = listOf("Search")

    /** Tab on the search results that shows only people. */
    val ACCOUNTS_TAB = listOf("Accounts")

    /** Words that only appear on a profile page. */
    val PROFILE_MARKERS = listOf("Message", "Follow", "Following", "Requested", "Edit profile")

    /** When Instagram asks where to put a shared photo, pick the story option. */
    val STORY_ENTRY = listOf("Story", "Add to story", "Add to your story")

    /** Buttons that finish a story. */
    val STORY_PUBLISH = listOf("Your story", "Share to story", "Share to your story", "Share")

    /** "Your story" also appears in the home feed, so it only counts when one of STORY_MARKERS is on screen too. */
    val STORY_PUBLISH_NEEDS_MARKER = listOf("Your story")
    val STORY_MARKERS = listOf("Close friends", "Close Friends")

    val NEXT_BUTTON = listOf("Next")
}
