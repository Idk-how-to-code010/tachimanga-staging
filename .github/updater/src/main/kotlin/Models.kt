package eu.kanade.tachiyomi.source.model

import android.net.Uri

interface SManga {
    var url: String
    var title: String
    var thumbnail_url: String?
    var description: String?
    var initialized: Boolean

    companion object {
        fun create(): SManga = object : SManga {
            override var url = ""
            override var title = ""
            override var thumbnail_url: String? = null
            override var description: String? = null
            override var initialized = false
        }
    }
}

interface SChapter {
    var url: String
    var name: String
    var chapter_number: Float
    var date_upload: Long

    companion object {
        fun create(): SChapter = object : SChapter {
            override var url = ""
            override var name = ""
            override var chapter_number = -1f
            override var date_upload = 0L
        }
    }
}

class Page(val index: Int, val url: String, val imageUrl: String?, val uri: Uri?)
