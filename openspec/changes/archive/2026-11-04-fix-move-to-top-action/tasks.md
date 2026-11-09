# Tasks

## 1. Page Adapter & Main World Helper Improvements

- [x] 1.1 Scope `menuBtn` selector in `src/content/page-adapter.ts` strictly within `ytd-menu-renderer` and add safe `scrollIntoView()` before interacting with the menu button; verify through unit tests.
- [x] 1.2 Add position #1 pre-check in `src/content/page-adapter.ts:moveToTop()` to treat videos already at the top of the playlist as an immediate completed move without opening the menu; verify through unit tests.
- [x] 1.3 Update `findMoveToTopMenuItem()` in `src/content/page-adapter.ts` and `annotateMoveToTopMenuItems()` in `src/content/main-world-helper.ts` to support `[role="menuitem"]` and `yt-list-item-view-model`; verify through unit tests.

## 2. Testing & Build Verification

- [x] 2.1 In `tests/page-adapter.test.ts`, add a unit test reproducing the realistic YouTube DOM with `a#video-title[aria-label]` to ensure `moveToTop()` targets `ytd-menu-renderer button` instead of the title link.
- [x] 2.2 In `tests/page-adapter.test.ts`, add a unit test verifying that calling `moveToTop()` on a video already at the top of the playlist completes without opening the menu or throwing an error.
- [x] 2.3 Run test suite (`npm test`) and extension build (`npm run build`) to verify all unit tests and builds pass.

