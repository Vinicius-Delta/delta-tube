# Proposal

## Why

The Watch Later map links videos that have nothing in common. Two causes were found. The map always gives every video its nearest neighbours, however weak the similarity. And it compares almost no text: in a real list of 139 videos, none had a description, so only titles and channel names were used.

## What Changes

- Get each video's real description from the official YouTube Data API, using a free API key that the user adds in Options. The key is optional: without it, reading the list works as it does today.
- Clean each description (links, sponsor and social lines) before keeping a short excerpt, and save it so that reading the list again only asks for what is missing.
- Use the duration from the same API answer when the page gives none. In the same list, all 139 durations were 0.
- Link two videos on the map only when they are clearly more similar than an ordinary pair in that list.
- Need a little less similarity between two videos with the same theme, so that a topic such as gaming stays together.
- Show videos without a close match in a separate area, instead of forcing them into an island. Small groups are no longer merged into an island they have no link to.
- Renew a video's vector when its description changes. Today only the title and channel count.
- Update the data-sharing notice: video ids go to the YouTube Data API, and excerpts go to the chosen AI provider.

Out of scope: opening each video's page to read its description, AI-generated topics, YouTube tags, other embedding models, rescoring videos that already have a score, and fixing how the page itself is read for duration.

## Capabilities

### New Capabilities
- `watch-later-map`: how the map decides which videos are linked, grouped or left without a match, and when a video's vector must be renewed.

### Modified Capabilities
- `watch-later-access`: description excerpts come from the YouTube Data API when a key is set, and missing durations are filled from the same answer.
- `prioritizer-controls`: a new optional YouTube API key setting, and a data-sharing notice that covers the YouTube Data API.

## Impact

- **Code:** `src/background/` (new YouTube client, storage, orchestrator, embeddings), `src/core/map.ts`, `src/map/`, `src/options/`, `src/sidepanel/` (warning when descriptions could not be fetched).
- **Permissions:** `public/manifest.json` gains one host, `https://youtube.googleapis.com/*`. Chrome may ask the user to accept it.
- **External API:** YouTube Data API v3, `videos.list`. One unit per call of up to 50 videos, out of 10,000 free units a day.
- **User action:** create the key in Google Cloud, read the list again, and build the map again. Rebuilding sends the changed videos to the embedding model, which is paid on OpenRouter.
- **Docs:** README setup, privacy and map sections.
- **Dependencies:** none added.
