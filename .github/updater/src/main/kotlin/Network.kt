package eu.kanade.tachiyomi.network

import okhttp3.OkHttpClient

class NetworkHelper {
    val client: OkHttpClient = hostClient

    companion object {
        var hostClient: OkHttpClient = OkHttpClient()
    }
}
