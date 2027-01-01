# Design

## Context

See `proposal.md` for the motivation. What shapes the approach:

- `READ_LIST` in `src/background/orchestrator.ts` replaces the saved videos with whatever the page returned, so anything fetched elsewhere is lost on the next read unless it is saved apart.
- `buildMapLayout` in `src/core/map.ts` keeps the 12 nearest neighbours of every video with no minimum, and `mergeSmall` folds small groups into the largest island when they have no link.
- `videoHash` in `src/background/embeddings.ts` covers title and channel only, although the description is part of the text that is embedded.
- API keys live in the background and in `chrome.storage.local`, and never reach the YouTube page.

Checked in the official documentation: `videos.list` costs 1 unit, takes up to 50 ids, and returns `snippet.description` and `contentDetails.duration` (ISO 8601). Public videos need only an API key. On 2027-01-01 the user ran a test with their own key and real list: the key was accepted in the `x-goog-api-key` header, and 135 of the 139 videos came back with a description. The test did not check how useful those descriptions are, and the number of durations returned was not recorded.

## Goals / Non-Goals

**Goals:**
- A list read never fails because of the YouTube Data API.
- No vector is paid for again unless its text changed.
- The minimum similarity works across embedding models without a setting.

**Non-Goals:**
- A user control for the minimum similarity.
- Reading the page of each video as a second source when there is no key.
- Rescoring videos when an excerpt arrives. Only later scoring runs use it.

## Decisions

### 1. Official API, called from the background
A new `src/background/youtube.ts` requests `https://youtube.googleapis.com/youtube/v3/videos` with `part=snippet,contentDetails`, a `fields` filter and up to 50 ids, one call at a time, with a 10-second limit each. The key goes in the `x-goog-api-key` header, as the Gemini embedding request already does, so it stays out of URLs.

*Alternative:* fetch each video page. It needs no key, but one test page was about 330 KB compressed, so 139 videos would be roughly 46 MB, and it breaks whenever YouTube changes the page.

### 2. Details are saved apart from the list
A new storage entry maps each video id to its excerpt, duration and fetch time. `READ_LIST` reads the page, requests what is missing or older than 30 days, saves after each group of 50, merges the details into the videos and then saves the list. Ids that return nothing are saved as empty, so they are not requested on every read.

*Alternative:* keep the details only inside the saved videos. Every read would erase them.

### 3. Cleaning is a pure function in `src/core`
It works line by line, and sentence by sentence inside a line: drop what is only links, hashtags or timestamps, text that only introduces a link (it ends in a colon or an arrow right before one), credits, and sentences that match a list of Portuguese and English promotional phrases. Then remove remaining links and emoji, join and cut at 300 characters. The excerpt, not the full description, is saved, along with the version of the cleaning that made it. Raising that version makes the next list read request the details again.

The first cleaning was checked on the user's 136 real excerpts on 2027-01-01 and let much promotion through, such as the same shop line in two unrelated videos. Running the second version over those excerpts changed 39 of them. They had already lost their links and line breaks, so its effect on the full descriptions is still to be confirmed.

*Alternative:* let the AI model summarise. It costs more and adds another step that can fail.

### 4. Minimum similarity comes from the list itself
After centring, the least similar pairs of any list are unrelated, so they describe an "ordinary pair". The 5% and 25% quantiles of all pairs give the spread of a normal distribution: `deviation = (q25 - q05) / 0.971` and `middle = q25 + 0.674 × deviation`. The minimum is `middle + z × deviation`, never below `floor` nor above `cap`. Values: `z = 3.25`, `floor = 0.15`, `cap = 0.5`. Below 20 videos, a fixed 0.2 applies.

The first version used the median and MAD of all pairs. It failed during implementation: in a list with 2 or 3 topics a third or more of the pairs are related, which inflates both, and the minimum rose until the whole map was unmatched. Synthetic lists, related pairs kept / unrelated pairs kept, with the starting values `z = 3.5` and `floor = 0.2` (the median version is shown with the same cap of 0.5):

| List (256 dimensions, clear topics) | Median and MAD | Lower quantiles |
|---|---|---|
| 2 topics of 15, 1 unrelated | 3% / 0% | 100% / 0% |
| 3 topics of 12, 1 unrelated | 100% / 0% | 100% / 0% |
| 6 topics of 12, 20 unrelated | 100% / 0.50% | 100% / 1.11% |
| 8 topics of 12, 43 unrelated | 100% / 0.02% | 100% / 0.12% |

With weak topics the quantile version kept between 20% and 97% of the related pairs at 256 dimensions, with at most 0.05% of the unrelated ones. The cost is slightly more false links in varied lists.

Real lists are less tidy, so the values must be calibrated on the user's own vectors before the change is finished.

First check with the user's real vectors (2027-01-01, `baai/bge-m3`, 138 videos): the minimum was 0.20 and the user found too many videos without a match, with 69 in the separate area (40 with no link at all, 29 linked only inside a pair). But 132 of those vectors were made before the descriptions existed, from title and channel only. Near 0.20 most pairs were already unrelated, so lowering the minimum on them would bring false links back. The values stayed until the vectors included descriptions.

Second check (same day, all 142 vectors made with descriptions, still from the first cleaning). Videos in the separate area, on the real list, and unrelated videos left without links, on a synthetic list of 139:

| z | Minimum | Separate area | Islands | Synthetic, without links |
|---|---|---|---|---|
| 3.5 | 0.206 | 60 | 13 | 42 of 43 |
| **3.25** | 0.190 | 29 | 14 | 42 of 43 |
| 3 | 0.174 | 14 | 13 | 39 of 43 |
| 2.75 | 0.158 | 6 | 9 | 26 of 43 |

At 3.5 several good matches were cut. At 3 islands already mixed subjects, such as dance with sleep and dental care. Accepting weaker links between mutual neighbours was tried too, and let more unrelated videos in than 3.25.

**A shared theme lowers the minimum.** At 3.25, 7 of the user's 20 gaming videos had no island and 2 were in a productivity one, although the closest video of almost all of them was another game, at 0.16 to 0.19. Two videos with the same theme therefore need only `z = 2.5` with a floor of 0.1 (0.142 on this list). The user chose to apply it to islands and links alike. On the real list all 20 gaming videos share one island of 22, the separate area drops from 29 to 12 videos and 84 links are added. With the themes shuffled among the videos the games scatter again, so the gain comes from the themes. Cost: a wrong theme can pull a video into the wrong island, and unscored videos do not benefit.

The user reviewed the map with these values in the extension on 2027-01-01 and accepted it.

*Alternatives:* grouping by theme alone was rejected, since 10 broad themes cover the whole list. Using the theme for islands but not for links would leave videos in an island that say they have no close match. A fixed number does not carry over between models. Requiring two videos to be mutual neighbours still links unrelated videos that happen to be each other's closest.

### 5. The separate area is a marked group in the layout
Videos without an island form one last group flagged as unmatched, so the existing opening, search and filter code keeps working. The layout gives it a fixed name, no related islands and a position outside the others. Groups are formed from the filtered links, and `mergeSmall` only merges through a link. The size below which a linked group is merged grows with the list, but a group of 3 or more with no link outside it is still an island: in a list of 500 videos, 4 videos on one topic are a topic, not videos without a match. Related islands stop being filled with merely nearby ones.

*Alternative:* leave loose dots between islands. Their position would suggest a similarity that does not exist.

### 6. The vector hash covers the embedded text
`videoHash` hashes the same text that is sent for embedding. For a video without a description that text is the title and channel, as today, so vectors stay valid until an excerpt arrives. An outdated vector keeps placing its video until the user updates the map, so new descriptions never empty it.

### 7. Mockup before interface code
The Options field, the separate area and the "no close match" message need a mockup approved by the user before any interface code is written.

## Risks / Trade-offs

- [The minimum is too strict and the map looks empty] → Calibrate on real vectors, and check how many videos end up without a match before finishing.
- [Descriptions add noise instead of meaning] → Clean them, then compare the map with and without excerpts on the real list.
- [A cleaning rule drops useful text] → Match phrases rather than single words, and check changes to the list against real Portuguese and English descriptions. The list grew after the first check.
- [Most vectors become outdated at once after the first fetch] → The user starts the rebuild, and the notice explains what is sent. Until then they stay where they were.
- [YouTube's API policies limit how long data may be stored] → Details are refreshed after 30 days. The policy text has not been checked, and must be before any Chrome Web Store release.
- [The separate session proposed to fix page durations touches the same read flow] → The page's duration wins when it is above 0, so the two can coexist.

## Migration Plan

1. The user creates a key in Google Cloud, limited to the YouTube Data API v3, and adds it in Options.
2. The user reloads the extension, accepts the new host if Chrome asks, reads the list again and updates the map.
3. To roll back, restore the previous version. The extra storage entry is ignored, and the map would need to be built again only for videos whose text hash changed.
