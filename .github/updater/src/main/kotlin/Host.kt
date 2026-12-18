package eu.kanade.tachiyomi.source.online

import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import okhttp3.Headers
import okhttp3.OkHttpClient
import okhttp3.Request

// Runtime stand-ins for the host constructors that throw "Stub!" in the compile-only contract.
abstract class HttpSource : CatalogueSource {
    protected val network = NetworkHelper()
    val headers: Headers = Headers.Builder().add("User-Agent", "CuratedTachimanga-AdapterCheck/1.0").build()
    abstract val client: OkHttpClient
    abstract val baseUrl: String
    abstract fun getMangaUrl(manga: SManga): String
    abstract fun getChapterUrl(chapter: SChapter): String
    abstract fun imageRequest(page: Page): Request
}
