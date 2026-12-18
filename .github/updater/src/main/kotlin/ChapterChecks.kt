package curated.staging

import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.source.model.*
import eu.kanade.tachiyomi.source.online.HttpSource
import java.security.MessageDigest
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import org.jsoup.Jsoup
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody

// Reuse one regression case on every active JAR. Live substitutions are explicit, never guessed URLs.
private data class Sample(val series: String, val numbers: List<String>)
private val reported = Sample("/manhua/child-of-light", listOf("29.1", "29.2"))
private val samples = mapOf(
    "Kadr" to reported.copy(series = "/series/child-of-light"),
    "MangaTimeTest" to reported,
    "Zenitho" to Sample("/manga/one-piece", listOf("1033.5")),
    "Manga3asq" to Sample("/manga/one-piece/", listOf("1201.1")),
)

private fun load(variant: String): HttpSource {
    val pkg = if (variant == "MangaTimeTest") "curated.mangatime." else "curated.arabic."
    val reader = Class.forName(pkg + variant).getDeclaredConstructor().newInstance() as HttpSource
    System.getProperty("stagingPin")?.let { pin ->
        val certificate = reader.javaClass.protectionDomain.codeSource.certificates.single()
        check(MessageDigest.getInstance("SHA-256").digest(certificate.encoded).toHexString() == pin)
    }
    val identity = when (variant) {
        "Kadr" -> Triple("Kadr", 6475065225582943510L, "https://kadrhub.com")
        "Zenitho" -> Triple("Zenitho", 2018629142717924138L, "https://zenitho.net")
        "Manga3asq" -> Triple("Manga3asq", 7247657348591672872L, "https://3asq.online")
        "MangaTimeTest" -> Triple("MangaTime Test", 7052559086780159527L, "https://mangatime.org")
        else -> error("Unexpected reader")
    }
    check(reader.lang == "ar" && Triple(reader.name, reader.id, reader.baseUrl) == identity) {
        "Unexpected source identity for $variant"
    }
    return reader
}

private suspend fun decimalFixtures(variant: String) {
    var expected = ""
    var calls = 0
    var repeatFirst = false
    NetworkHelper.hostClient = OkHttpClient.Builder().addInterceptor { chain ->
        val r = chain.request()
        check(r.method == "GET")
        val json = variant == "MangaTimeTest"
        val page = if (json) {
            val input = Json.parseToJsonElement(requireNotNull(r.url.queryParameter("input"))).jsonObject
            val number = input.getValue("0").jsonObject.getValue("json").jsonObject.getValue("chapterNumber").jsonPrimitive
            check(number.content == expected && !number.isString)
            val urls = if (repeatFirst) """["/one.jpg","/one.jpg","/two.jpg"]""" else """["/one.jpg","/two.jpg"]"""
            """[{"result":{"data":{"json":{"seriesSlug":"child-of-light","number":$expected,"isUnlocked":true,"pages":$urls}}}}]"""
        } else {
            check(r.url.encodedPath == expected)
            val indices = if (repeatFirst) listOf(0, 0, 1) else listOf(0, 1)
            val tags = indices.joinToString("") { i ->
                val num = i + 1
                when (variant) {
                    "Kadr" -> """<div class="page" data-i="$i"><img src="/media/$num.jpg"></div>"""
                    "Zenitho" -> """<img class="reader-page" data-page="$num" src="/images/$num.jpg">"""
                    "Manga3asq" -> """<img class="wp-manga-chapter-img" id="image-$i" data-src="/wp-content/uploads/WP-manga/data/a/$num.jpg">"""
                    else -> error("Missing decimal fixture for $variant")
                }
            }
            """<main data-reader class="reading-content">$tags</main>"""
        }
        calls++
        val type = if (json) "application/json" else "text/html"
        Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(200).message("Fixture")
            .body(page.toResponseBody(type.toMediaType())).build()
    }.build()
    val reader = load(variant)
    try {
        for (n in reported.numbers) {
            val route = when (variant) {
                "Kadr" -> "/series/child-of-light/chapter-$n"
                "Zenitho" -> "/manga/child-of-light/$n"
                "Manga3asq" -> "/manga/child-of-light/" + n.replace('.', '-') + "/"
                else -> "/manhua/child-of-light/chapter/$n"
            }
            expected = if (variant == "MangaTimeTest") n else route
            val chapter = SChapter.create().apply { url = route; chapter_number = n.toFloat() }
            check(reader.getPageList(chapter).map { it.index } == listOf(0, 1))
        }
        check(calls == 2)
        println("$variant fixture OK: 29.1 and 29.2 requested separately, ordered pages")

        // A thrown warning is a regression. Only positional JSON arrays keep the extra page.
        repeatFirst = true
        val repeat = SChapter.create().apply {
            url = if (variant == "MangaTimeTest") reported.series + "/chapter/29.2" else expected
            chapter_number = 29.2f
        }
        val pages = reader.getPageList(repeat)
        val expectedFiles = if (variant == "MangaTimeTest") listOf("one.jpg", "one.jpg", "two.jpg")
            else listOf("1.jpg", "2.jpg")
        check(pages.map { it.index } == expectedFiles.indices.toList())
        check(pages.map { requireNotNull(it.imageUrl).substringAfterLast('/') } == expectedFiles)
        check(calls == 3)
        println("$variant repeated-image sample: " + pages.size + " ordered entries, expected image URLs")
    } finally { NetworkHelper.hostClient.dispatcher.executorService.shutdown() }
}

// Capture only one linked HTML response at a time. Replaying it never contacts the site.
private class ChapterReplay : Interceptor {
    @Volatile var target: String? = null
    @Volatile var captured: String? = null
    @Volatile var replay: String? = null

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        replay?.let { html ->
            check(request.url.toString() == target)
            return Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("Local replay")
                .body(html.toResponseBody("text/html".toMediaType())).build()
        }
        return chain.proceed(request).also { response ->
            if (request.url.toString() == target && response.isSuccessful) {
                captured = response.peekBody(2L * 1024 * 1024).string()
            }
        }
    }

    fun repeatTag(variant: String) {
        val doc = Jsoup.parse(requireNotNull(captured))
        val tag = requireNotNull(doc.selectFirst(when (variant) {
            "Kadr" -> ".page[data-i] > img"
            "Zenitho" -> "[data-reader] img.reader-page[data-page]"
            "Manga3asq" -> ".reading-content img.wp-manga-chapter-img"
            else -> error("No HTML tag for $variant")
        }))
        tag.after(tag.clone())
        doc.outputSettings().prettyPrint(false)
        replay = doc.outerHtml()
        captured = null
    }
}

private suspend fun linkedSample(variant: String) {
    val probe = ChapterReplay()
    NetworkHelper.hostClient = OkHttpClient.Builder().addInterceptor(probe).build()
    val reader = load(variant)
    val sample = samples.getValue(variant)
    try {
        val item = reader.getSearchManga(1, reader.baseUrl + sample.series, FilterList()).mangas.single()
        delay(900)
        val chapters = reader.getMangaUpdate(item, emptyList(), false, true).chapters()
        println("$variant live: " + item.title + ", " + chapters.size + " linked chapters")
        for (n in sample.numbers) {
            val entry = chapters.firstOrNull { it.chapter_number == n.toFloat() }
            if (entry == null) {
                println("$variant live: $n not listed, untested")
                continue
            }
            delay(900)
            if (variant != "MangaTimeTest") probe.target = reader.getChapterUrl(entry)
            val pages = reader.getPageList(entry)
            check(pages.isNotEmpty() && pages.indices.all { pages[it].index == it })
            if (probe.target != null) {
                probe.repeatTag(variant)
                val replayed = try { reader.getPageList(entry) } finally {
                    probe.replay = null
                    probe.target = null
                }
                check(replayed.map { it.index to it.imageUrl } == pages.map { it.index to it.imageUrl })
                println("$variant live HTML replay: $n identical page list after repeating first tag")
            }
            val url = requireNotNull(pages.first().imageUrl)
            val req = Request.Builder().url(url).headers(reader.headers).header("Referer", reader.baseUrl + "/")
                .header("Range", "bytes=0-15").build()
            delay(850)
            reader.client.newCall(req).execute().use { r ->
                println("$variant live: $n, " + pages.size + " pages, first image HTTP " + r.code)
                check(r.isSuccessful && r.body.contentType()?.type == "image" && r.body.source().request(16))
            }
        }
    } finally { NetworkHelper.hostClient.dispatcher.executorService.shutdown() }
}

fun main(args: Array<String>) = runBlocking {
    val variant = args.first()
    decimalFixtures(variant)
    if (args.last() == "live") linkedSample(variant)
}
