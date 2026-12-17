# Arabic Sources · مصادر عربية

One staging feed for four Arabic readers in Tachimanga. This community project hosts extensions only. Each website supplies its own catalog and pages.

~~~text
https://raw.githubusercontent.com/Idk-how-to-code010/tachimanga-staging/main/custom/index.pb
~~~

**Already using this feed?** Pull down to refresh **Browse → Extensions**. Update **Kadr** and **Zenitho** to **1.6.2**. Keep the same repository and library. MangaTime Test and Manga3asq are available in the same list.

Kadr and Zenitho 1.6.2 handle repeated copies of the same page tag. If the site skips a page or supplies conflicting images at one position, the reader identifies the affected page.

For a new installation, open **Browse → Extensions → Settings → Extension Repos → +**, add the URL above, enable Arabic and refresh Extensions.

## Try the sources

| Source | Test |
| --- | --- |
| MangaTime Test | Search for **Child of Light**, then open chapters **29.1** and **29.2** separately. |
| Manga3asq · مانجا العاشق | Search for **One Piece**. Try chapter **1201.1** and an older chapter. |
| Kadr | Browse first or paste `https://kadrhub.com/series/ta` into source search. |
| Zenitho | Browse first or paste `https://zenitho.net/manga/one-piece` into source search. |

MangaTime Test has a separate identity from the original MangaTime. Open the title from the test source. Existing library entries still use their original source, and reading progress stays separate. Keep your existing installation while testing. Kadr and Zenitho search loaded titles and accept direct series links. Both carry a mixed-content flag.

## Verification and credits

All four builds in this feed use the same staging certificate. Its SHA-256 fingerprint is `907754318953c094cfe33a443cabab38f426bc217d2b1c06d351e04fa16de84b`.

The original, separately signed MangaTime 1.6.3 remains available for existing users. Its SHA-256 certificate fingerprint is `9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2`. It sends a chapter-view request when a chapter opens. The separate MangaTime Test adapter uses read-only requests and preserves decimal chapter numbers.

Thanks to Keiyoushi for the [MangaTime](https://github.com/keiyoushi/extensions-source/tree/820900c9c92be940a732b883646c1b0fa183b29c/src/ar/mangatime) and [Manga3asq](https://github.com/keiyoushi/extensions-source/tree/820900c9c92be940a732b883646c1b0fa183b29c/src/ar/manga3asq) reference implementations. The unchanged upstream MangaTime package is distributed under the [Apache License 2.0](LICENSE-MangaTime). The staging adapters are independent builds. This project is unaffiliated with the app or source websites.

[Checksums](SHA256SUMS) · [Tachimanga repository guide](https://tachimanga.app/help/guides/repositories.html)
