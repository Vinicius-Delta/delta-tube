# Tasks

## 1. Confirm the unknowns

- [x] 1.1 With a key the user created and entered themselves, confirm that `youtube.googleapis.com` accepts the `x-goog-api-key` header and returns description and duration. Confirmed: after a list read with the key, 136 of 142 videos had a description and 141 had a duration
- [x] 1.2 Show a mockup of the Options field, the "no close match" area and the empty "Closest videos" message, and get the user's approval before tasks 4.x and 6.x

## 2. Fetch and save video details

- [x] 2.1 Add a pure description-cleaning function in `src/core`, with tests for Portuguese and English sponsor lines, links only, and the 300-character limit
- [x] 2.2 Add `src/background/youtube.ts`: groups of 50 ids, 10-second limit, ISO 8601 durations, and clear errors for a rejected key, used-up quota and no answer, with tests
- [x] 2.3 Add storage for the YouTube key and for saved details, with tests for reuse, the 30-day refresh and ids that returned nothing
- [x] 2.4 Add `https://youtube.googleapis.com/*` to `host_permissions` in `public/manifest.json`

## 3. Use the details when reading the list

- [x] 3.1 Make `READ_LIST` request missing details, save them per group and merge excerpt and missing duration into the videos, with tests with and without a key
- [x] 3.2 Test that the list is still saved, with a warning, when the API fails midway
- [x] 3.3 Show that warning in the side panel

## 4. Options

- [x] 4.1 Add the YouTube key field with save, test, replace and remove, following the approved mockup, with tests
- [x] 4.2 Update the data-sharing notice, and test that the list export contains no key

## 5. Map logic

- [x] 5.1 Compute the minimum similarity from the list and filter links with it, with tests for related, unrelated and very small lists
- [x] 5.2 Merge small groups only through a link and gather the rest in the unmatched group, with tests
- [x] 5.3 List only matches above the minimum as closest videos and only linked islands as related. Update existing tests that expect 8 neighbours or 2 related islands
- [x] 5.4 Hash the embedded text in `src/background/embeddings.ts`, and test that vectors without a description stay valid and become outdated when one arrives
- [x] 5.5 Lower the minimum for videos with the same theme, with tests for a shared theme, different themes, no theme and unrelated videos

## 6. Map page

- [x] 6.1 Draw and open the "no close match" area following the approved mockup, including search and filters, with tests
- [x] 6.2 Show the "no close match" message in a video's details, and explain in the update notice when descriptions changed

## 7. Calibrate and finish

- [x] 7.1 With the user's real vectors, obtained with their OK and without any key, check the links and the number of unmatched videos, then adjust `z` and `floor`. Record the result in `design.md`
- [x] 7.2 Update the README: creating and restricting the key, privacy, and how the map links videos
- [x] 7.3 Run the full test suite, type check and build
- [x] 7.4 With the user, reload the extension, read the real list, build the map and review a few links
