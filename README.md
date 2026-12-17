# Arabic extensions for Tachimanga

This public staging repository is for iPhone testing. It hosts three third-party extensions. It contains no chapters or reader data.

## Add both repositories

In Tachimanga, open **Browse → Extensions → Settings → Extension Repos**. Use **+** to add one URL at a time. Return to Extensions, pull down to refresh, and enable Arabic in the language filter.

**MangaTime 1.6.3**

~~~text
https://raw.githubusercontent.com/Idk-how-to-code010/tachimanga-staging/main/mangatime/index.pb
~~~

**Kadr and Zenitho 1.6.1**

~~~text
https://raw.githubusercontent.com/Idk-how-to-code010/tachimanga-staging/main/custom/index.pb
~~~

Install each extension from the refreshed list. Kadr and Zenitho are marked as mixed content. Their search works on titles you have browsed or a full series link pasted into the source search box. For example, try `https://kadrhub.com/series/ta` in Kadr or `https://zenitho.net/manga/one-piece` in Zenitho.

MangaTime sends a chapter-view request to its site when you open a chapter. All three sources access their respective third-party sites. Device compatibility and updates are under test. Keep existing library entries and back up your library before testing changes.

## Signatures and attribution

Each index has one signing identity. Compare certificate SHA-256 fingerprints before trusting a package.

| Packages | SHA-256 |
| --- | --- |
| MangaTime | `9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2` |
| Kadr and Zenitho | `907754318953c094cfe33a443cabab38f426bc217d2b1c06d351e04fa16de84b` |

MangaTime is an unchanged [Keiyoushi extension](https://github.com/keiyoushi/extensions-source/tree/820900c9c92be940a732b883646c1b0fa183b29c/src/ar/mangatime) distributed under the [Apache License 2.0](LICENSE-MangaTime). Kadr and Zenitho are independent staging builds. Each public index points to a fixed Git commit for its assets.

[Asset checksums](SHA256SUMS) · [Tachimanga repository guide](https://tachimanga.app/help/guides/repositories.html)
