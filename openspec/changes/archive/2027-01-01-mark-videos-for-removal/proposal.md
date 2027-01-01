# Proposal

## Why

The side panel and the map show videos that are not worth keeping, but neither can remove one. The user has to find each video on YouTube and use its menu there. The user wants to decide inside DeltaTube and let the next apply carry it out.

## What Changes

- Add **Remove** to the videos in the side panel (queue, other scored videos, low-relevance candidates) and to the details of a video on the map.
- **Remove** only marks the video. Nothing changes on YouTube until the user applies. A marked video can be undone in the side panel or on the map.
- A marked video leaves the queue at once, and the next eligible video takes its place. On the map it stays in its place, greyed out.
- The side panel lists the marked videos next to the apply button.
- The one existing apply in the side panel first removes the marked videos and then reorders the queue, with one confirmation, one progress bar and one cancel. The map has no apply.
- The confirmation lists the titles to be removed and says that removal cannot be undone afterwards.
- Apply also works when there are only removals.
- Apply refuses to run on any page other than Watch Later. Today the page check accepts other playlists, where a removal would delete from the wrong one.

Out of scope: removing at once without apply, selecting several videos in one action, adding a removed video back, removing from other playlists, and leaving marked videos out of scoring, goal suggestions, embeddings or the exported file.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `watch-later-access`: removes marked videos through the page's own menu action, only on the Watch Later page and only after confirming the target. Progress, cancel, failures and results now cover removals.
- `prioritizer-controls`: marks and undoes videos in the side panel, keeps marks until they are applied, and confirms removals and moves together.
- `queue-sequencing`: leaves marked videos out of the queue.
- `watch-later-map`: marks and undoes a video from its details, and shows marked videos as such.

## Impact

- **Code:** `src/content/page-adapter.ts`, `src/content/main-world-helper.ts` and `src/content/index.ts` (removal and apply loop); `src/background/storage.ts` and `src/background/orchestrator.ts` (marks and apply); `src/sidepanel/` and `src/map/` (controls and states).
- **Data:** one new entry in the extension's local storage, with the ids of the marked videos.
- **Behaviour:** apply becomes able to delete from the user's playlist. A removed video can be added again on YouTube, but its original added date and position are lost.
- **Documents:** `README.md` describes the new flow.
- **Permissions, cost, dependencies:** no change.
