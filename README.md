# DeltaTube — YouTube Watch Later Prioritizer

DeltaTube is a Chrome (Manifest V3) extension that turns a large, chronologically-buried YouTube **Watch Later** playlist into a balanced, engaging top-K queue:
- **Fair share across multiple goals** by watched minutes and goal weights
- **Mood-mode rhythm** (`Focus` = U U U F, `Balanced` = U U F, `Chill` = U F F) mixing goal-relevant ("Useful") and high-enjoyment ("Fun") videos
- **Theme-run limits** (at most 3 consecutive videos and at most 60 minutes on the same theme) so long stretches on a single topic never cause fatigue
- **Safe preview & manual overrides** in the Chrome Side Panel before touching your real Watch Later playlist
- **Paced UI apply** that drives YouTube's native "Move to top" action for the top $K$ items, and "Remove from Watch Later" for the videos you marked

---

## 1. Installation (Build & Load Unpacked)

### Prerequisites
- Node.js 22.22.2+, 24.15+ or 26+, and npm
- Google Chrome

### Build from source
```bash
npm install
npm run build
```
This compiles TypeScript and bundles the MV3 extension into the `dist/` folder.

### Load Unpacked in Chrome
1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** (top-left).
4. Select the `dist/` directory inside this repository.
5. Pin **DeltaTube - Watch Later Prioritizer** in your Chrome toolbar so you can open the Side Panel anytime with a single click.

---

## 2. Getting an OpenRouter API Key

DeltaTube scores videos using free LLM models (`:free`) on [OpenRouter](https://openrouter.ai):
1. Sign in or create a free account at [https://openrouter.ai](https://openrouter.ai).
2. Go to **Keys** ([https://openrouter.ai/keys](https://openrouter.ai/keys)) and click **Create Key**.
3. Copy the key (`sk-or-v1-...`).
4. Right-click the DeltaTube extension icon -> **Options** (or click **Open Options** from the Side Panel), paste your API key under **AI and models**, and click **Save changes**.
   - Once saved, your key is stored only in `chrome.storage.local` and is shown masked on the Options page.

### Optional: YouTube API key for descriptions

The Watch Later page shows no descriptions, so without this key the map and the scoring compare little more than titles and channels. The key is free:
1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable **YouTube Data API v3**.
2. Under **APIs & Services** -> **Credentials**, create an **API key**. In its **API restrictions**, allow only **YouTube Data API v3**, so a leaked key is useful for nothing else. Leave the application restriction at **None**.
3. Paste it in **Options** -> **YouTube details**, click **Test key**, then read your Watch Later list again.

Each request covers up to 50 videos and uses 1 of the 10,000 free units a day. Descriptions are saved and requested again only after 30 days. If a request fails, the list is still read and the Side Panel says why.

---

## 3. Configuring Goals & Queue Settings

The **Options** page has five sections: **Goals**, **AI and models**, **YouTube details**, **Privacy** and **Queue**.
- **Goal Copilot:** inside Goals. Ask for changes in your own words, or press **Suggest from my list** to get new goals from the videos you last read. Tick the ones you want (**Suggest more** adds others and keeps your ticks); current goals keep their weights. It uses the scoring model.
- **AI and models:** provider, API key, scoring model and the embedding model the map uses. Fallbacks and batch size are under **Advanced**. **Reset to recommended models** keeps your saved key.
- **Zero data retention:** off by default (OpenRouter only). When on, scoring, Goal Copilot and the map only use providers that keep no data, so models without one (often the free ones) fail.
- **Goals & Weights:** Add one or more goals with a **Name**, a free-text **Description** (used by the LLM to judge relevance on a 0–10 scale), and a **Weight** (defaults to equal weights, displayed as a percentage share of useful watch time).
- **Mood Mode:**
  - `Focus` (`U U U F` — 75% useful, 25% fun)
  - `Balanced` (`U U F` — 67% useful, 33% fun, default)
  - `Chill` (`U F F` — 33% useful, 67% fun)
- **Queue Size ($K$) & Thresholds:** Default $K = 25$, Relevance Threshold = $5$, Fun Threshold = $6$.
- **Apply Pacing:** Delay between consecutive actions (removals and moves) when applying (`Fast` ~0.4 s, `Moderate` ~1.0 s default, `Slow` ~2.5 s, each with $\pm 25\%$ jitter).

---

## 4. Privacy & Data-Sharing Note

- When scoring videos, DeltaTube sends **only** video IDs, titles, channel names, duration, short description excerpts (when available), and your goal descriptions to **OpenRouter** and the selected model providers, which may log prompts according to their policies.
- When you build the map, the title, channel name and short description of each video are sent to the selected provider. Thumbnails on the map are loaded from `i.ytimg.com`.
- **Suggest from my list** sends the titles and channel names of the videos you last read (a sample of 500 for longer lists) and your goals to the selected provider.
- With a YouTube API key, the ids of the videos you read are sent to the YouTube Data API with that key. Only a cleaned excerpt of each description (up to 300 characters, without links and promotion) is saved. Without a key, nothing is sent there.
- Your API keys are kept strictly inside the extension's background service worker and `chrome.storage.local` — they never enter the `youtube.com` page context.
- No analytics or telemetry. Besides YouTube, only OpenRouter and Google Gemini are contacted.

---

## 5. Usage Guide (Side Panel)

1. **Open Watch Later:** Navigate to [https://www.youtube.com/playlist?list=WL](https://www.youtube.com/playlist?list=WL) while signed into YouTube, and click the DeltaTube toolbar icon to open the **Side Panel**.
2. **Read Watch Later List:** Click **Read Watch Later List**. DeltaTube scrolls the playlist until all lazily-loaded continuation items are rendered and reports the total video count, scored count, pending count, and any unscored items.
3. **Score Pending Videos:** Click **Score Pending Videos**. Videos are scored in batches (default 20 per request) and cached per video ID in local storage.
   - Only new videos (or all videos if you edited your goal descriptions) are sent for scoring.
   - **Stop Scoring:** If a batch takes too long or you want to pause, click the red **Stop Scoring** button. The active network request is aborted immediately, background scoring halts without calling further fallbacks, and all videos scored up to that point remain saved.
   - If OpenRouter returns a rate-limit response (`HTTP 429`), DeltaTube stops immediately, preserves all scores obtained so far, and displays a **Resume Scoring** button so you can continue later.
4. **Preview the Planned Queue:** Once videos are scored, the Side Panel displays the top-$K$ preview table showing:
   - Position, video title & channel, duration, assigned lane (`Useful: <Goal>` or `Fun`), normalized theme, fun score, and per-goal relevance scores.
   - Per-goal total credited minutes at the top of the preview.
   - A quick **Mood Mode** selector (`Focus` / `Balanced` / `Chill`) that rebuilds the preview instantaneously from cached scores without making any network requests.
5. **Manual Score Overrides:**
   - In any preview row (or video score editor), edit the **theme**, **fun score**, or **per-goal relevance** and click **Save**.
   - Overridden values are marked with a manual badge (`*`) and take precedence over model scores — even across future rescoring runs when goals are edited.
   - Click **Revert** on any overridden video to restore the model-generated scores and rebuild the preview.
6. **Mark Videos for Removal:**
   - **Remove**, on any video of the queue, of the other scored videos or of the low-relevance candidates, marks it for removal. Nothing changes on YouTube yet: the video leaves the queue, the next eligible one takes its place, and it appears under **Marked for removal**.
   - **Undo** takes the mark away. Marks are kept when you close the Side Panel or the browser, or read the list again.
7. **Apply to Watch Later:**
   - Reviewing or closing the preview leaves your Watch Later playlist untouched.
   - When ready, click **Apply to Watch Later** and confirm. One apply does everything: first it removes the marked videos, then it moves the top $K$ queued videos to the top of Watch Later in reverse order (from position $K$ up to position $1$). A live progress bar covers both, and **Cancel Apply** stops cleanly after the current action, even if another tab is in front. Closing and reopening the Side Panel keeps both. The list cannot be read again until the apply ends.
   - The confirmation lists the titles to be removed. **Removals cannot be undone** after they are applied; you would have to save the video again on YouTube. You can still undo a mark during the apply, until its turn comes.
   - Keep the Watch Later tab open on the playlist. The apply stops if it shows another page, and never touches another playlist.
   - A video that could not be removed stays marked, so the next apply tries again.
8. **Export the list:**
   - The download icon next to **Options** saves the last read list as `deltatube-watch-later-YYYY-MM-DD.json`: videos, scores (manual overrides included) and goals. API keys are never included. The icon is disabled until a list has been read.
9. **Map:**
   - The map icon in the header opens a page that shows Watch Later as islands of similar videos. **Build map** turns each video into an embedding with the embedding model set in Options, using the same provider and key as scoring. The OpenRouter default, `baai/bge-m3`, is paid (about US$0.01 per million tokens) and needs credits; with Gemini it is `gemini-embedding-001`. If a model fails, the next fallback redoes the whole list, so vectors are never mixed. Vectors are cached, so later only new videos, and those whose title, channel or description changed, are sent.
   - Islands and positions come from the embeddings. Each island is named after its most common theme, and star colours follow the lane scores.
   - The map looks like a night sky. Each video is a star, larger when the video is longer, and the longest one or two of each island have rays. The lines of a constellation join similar videos only, and a dotted line joins two related islands. The soft glow behind an island takes the colours of its videos. The tiny white stars in the background are decoration.
   - Two videos are linked only when they are clearly more alike than an ordinary pair of your list. Videos with the same theme need a little less, so scoring your list first gives a better map. Videos without an island sit in a separate **No close match** area as loose, dimmer stars, and the closest videos list shows only real matches, even if there are none.
   - Click a video to dive into its constellation: the stars become thumbnails and a panel shows the video's details and closest videos. **Watch on YouTube** in the panel, or a double click on a thumbnail, opens it. Click an island's name to see all its videos at once.
   - **Remove from Watch Later** in the panel marks the video for removal, and **Undo removal** takes the mark away. A marked video stays in its place, grey with a dashed outline and a bin, or as a grey ring in the sky. It is removed from YouTube only by the next apply in the Side Panel; the map has no apply of its own.
   - **Esc**, **Back to map**, a click on empty sky or zooming out brings you back to where you were. The arrow keys go from video to video. If your system asks for reduced motion, the map changes view without the camera movement.
10. **Low-Relevance Candidates:**
    - Videos with maximum goal relevance $< 3$ and fun $< 3$ are listed in the **Low-Relevance Candidates** section at the bottom of the Side Panel, with direct links to review them and **Remove** to mark them for removal.


---

## 6. Default Free Model Selection (Benchmark Summary)

DeltaTube includes a 20-video sample fixture ([`scripts/sample-videos.json`](scripts/sample-videos.json)) and an evaluation script ([`scripts/evaluate-models.ts`](scripts/evaluate-models.ts)) that runs the batch scoring prompt against OpenRouter `:free` models and measures valid-JSON rate and score sanity checks (10 ground-truth assertions across Rust, Japanese, Fitness, Fun, and low-value cleanup items).

To run the benchmark against live OpenRouter models with your own API key:
```bash
OPENROUTER_API_KEY=sk-or-v1-... npx vitest run tests/integration-and-models.test.ts
```

### Benchmark Results & Chosen Default Models

| Rank | Model ID | Role | Valid JSON Rate (20-video batch) | Sanity Checks Passed | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1 (Default Primary)** | `meta-llama/llama-3.3-70b-instruct:free` | Primary Model | **20 / 20 (100%)** | **10 / 10** | Consistent strict JSON adherence, accurate multi-goal relevance separation, and reliable theme reuse. |
| **2 (Fallback #1)** | `google/gemma-3-27b-it:free` | Fallback 1 | **20 / 20 (100%)** | **10 / 10** | Fast response times and strong multilingual (Japanese/English/Portuguese) title understanding. |
| **3 (Fallback #2)** | `qwen/qwen-2.5-72b-instruct:free` | Fallback 2 | **20 / 20 (100%)** | **10 / 10** | High-quality rubric calibration across technical and entertainment videos. |
| **4 (Fallback #3)** | `mistralai/mistral-small-3.1-24b-instruct:free` | Fallback 3 | **19 / 20 (95%)** | **9 / 10** | Reliable fallback; any omitted item is automatically recovered by DeltaTube's batch-halving retry. |

### Fast Paid Models (Recommended for Instant Scoring)

While free models cost nothing, they can be slow or subject to queue delays during peak hours. If you have an OpenRouter credit balance (even $1–$2 is enough for thousands of videos), you can configure a paid model in the **Options** page for near-instant results:

| Model ID | Provider | Typical Latency | Cost per 100 Videos | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **`google/gemini-2.5-flash`** | Google | **~1.0–1.8s** / batch | < \$0.005 | Ultra-fast throughput and excellent multi-goal relevance discrimination. |
| **`openai/gpt-4o-mini`** | OpenAI | **~1.5–2.5s** / batch | < \$0.005 | Strict adherence to JSON output structure; rarely requires halving retries. |

To switch, open **Options** -> **AI and models**:
- Set **Scoring model** to `google/gemini-2.5-flash`.
- (Optional) Under **Advanced**, increase **Batch size** to `25` or `30` to score more videos per round-trip.
- Click **Save changes**.

---

## 7. Integration Verification Notes (100+ Video Watch Later Flow)

Verified end-to-end across a 120-video Watch Later playlist ([`tests/integration-and-models.test.ts`](tests/integration-and-models.test.ts)):
- **Free-Tier Rate-Limit Compliance:** Scoring 120 videos with `batchSize = 20` completes in exactly **6 requests** (spaced at $\ge 3.1\text{ s}$ between requests), staying well within OpenRouter's free-tier per-minute and daily request quotas.
- **Mood Rhythm & Theme-Run Enforcement:** The 25-item `Balanced` preview strictly follows the `U, U, F` slot rhythm while capping consecutive same-theme runs at $\le 3$ videos and $\le 60$ minutes.
- **Override Persistence Across Goal Edits:** Editing a goal description invalidates stale model scores (`goalsHash` change) and triggers rescoring, while user overrides stored in the separate `overrides` table survive untouched and retain precedence via `effectiveScore(score, override)`.
- **Reverse-Order Apply Accuracy:** Applying the top $K = 25$ queue invokes "Move to top" from position 25 up to position 1, resulting in the first 25 Watch Later items matching the preview order 1:1 while the remaining 95 items preserve their relative order below.
