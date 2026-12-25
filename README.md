# Discourse Redline — first draft

Compare two selected versions of a policy, motion, procedure or contract stored in one Discourse post. This draft includes the comparison engine, a browser viewer, sharing and export, and a small Rails/Ember integration. It has **not been installed or run inside Discourse**.

## Try it without Discourse

Requires Node 22 or newer. From this directory run:

```sh
npm ci --ignore-scripts
npm run build
npm run demo
```

Open <http://127.0.0.1:4317/redline/42?from=1&to=3>. The demo uses synthetic governance language and serves only on loopback. It does not connect to a forum, implement authentication, or contain real documents. Stop it with Ctrl+C. Set `REDLINE_PORT` to select a different port.

The committed `public/` assets and generated Rails view allow a later Discourse installation without running npm on the production server. Rebuild after changing `client/` files.

## Included behavior

- Select arbitrary retained versions, including the original, and reverse their order.
- Read inline redlines, before/after passages, changes-only results, and exact Markdown source differences.
- Match unchanged passages, edited passages, moved clauses, and paragraph splits/joins of up to three paragraphs. Duplicate passages retain separate positions.
- Match rows in a single table by row label and compare cells when the column structure is stable.
- Expose emphasis, link-target and list-numbering changes through expanded before/after passages.
- Copy a comparison URL or Markdown reference to paste into another post. Both include selected version numbers and SHA-256 hashes of the source and rendered snapshots.
- Download a standalone HTML redline with the rendered comparison and Markdown differences, or a JSON file with both original snapshots and structured changes. Both include hashes, the comparison engine version and the source URL. Print or save a PDF through the browser.
- Detect when a shared revision's contents have changed. The viewer requires an explicit refresh before showing the changed comparison.

Each HTML, JSON or Print action in the viewer requests the selected versions again. The server checks the reader's current permissions, and the browser compares the returned hashes with the displayed snapshots. If access is denied or the snapshots have changed, the viewer stops the export. Changes to forum permissions cannot revoke previously downloaded copies. The first draft uses reference links in posts. An expandable inline card and dedicated composer picker remain later work.

## Architecture and files

| Location | Responsibility |
| --- | --- |
| `client/src/document.js` | Inert parsing of cooked HTML into paragraphs, list items, table rows and annotated text. |
| `client/src/compare.js` | Conservative document matching followed by jsdiff word comparison. Distinctive terms receive more weight than common boilerplate. |
| `client/src/render.js` | Controlled HTML rendering. Untrusted source HTML is escaped; scripts, image loads and active links are never copied into the live redline. |
| `client/src/worker*.js` | Comparison in a dedicated worker, cancellation, stale-message handling and a wall-clock watchdog. |
| `client/src/app.js`, `client/shell.html` | Full-page viewer, selection, sharing, exports and print actions. |
| `lib/discourse_redline/history.rb` | Pure Ruby reconstruction from stored transitions, with original-version and metadata-only-edit handling. |
| `lib/discourse_redline/access.rb` | Core Guardian checks for post/history access and both historical boundaries. |
| `app/controllers/discourse_redline/comparisons_controller.rb` | Authorized version listing and pair retrieval; no-store responses and bounded history reads. |
| `assets/javascripts/discourse/` | History outlet connector and current post-menu transformer integration. |
| `tests/` | Executable standalone engine, worker, Ruby and browser checks. |
| `spec/`, `test/javascripts/` | Discourse integration tests prepared for a later installed test environment. |

The full-page viewer is a same-origin Rails page with external static assets. This keeps the worker and export code independent of Ember's build pipeline. Opening it in a new tab preserves the discussion and history window. The viewer currently uses English strings and its own restrained styling; it does not inherit a site's theme or full Discourse header.

## Checks

```sh
npm test
npm run test:ruby
npm run build
npm run test:browser
npm run refine
```

`test:ruby` uses a workspace-local CRuby 3.4 WebAssembly binary. It checks Ruby and ERB syntax, tests history reconstruction, and exercises the actual controller actions, serializer callbacks and viewer export controls with in-memory fixtures. It also checks Ruby/JavaScript hash compatibility. Rails, ActiveRecord and Guardian are represented by test doubles for these checks. Node currently emits an experimental WASI warning.

`test:browser` uses installed Chrome through Playwright Core. Set `CHROME_PATH` if Chrome is outside the Windows default location. It launches a short-lived loopback synthetic API, then checks real worker execution under a restrictive CSP, subfolder paths, both views, filtering, downloads, PDF rendering, mobile width, share-link reloads, stale hashes, racing selections and denied API responses. It closes Chrome and the server on completion. Artifacts are written to `test-results/`.

`refine` records six larger synthetic cases in `test-results/refinement.json`. These are development measurements on one machine, not production sizing figures. See [TESTING.md](TESTING.md) for the observed results and remaining checks.

## Later Discourse integration

The adapter was written against Discourse source commit `b0bf43af0e740852c90735da21c534cef2ed04e9`. Version compatibility remains unverified. In a future development installation, place this directory at `plugins/discourse-redline`, build the assets, restart the application, and enable `redline_enabled`. `redline_categories` restricts the feature to selected categories; an empty list allows all categories. The endpoints always enforce category and access settings.

Routes under the forum's base path:

```text
GET /redline/:post_id
GET /redline/posts/:post_id/versions.json?before=101
GET /redline/posts/:post_id/compare.json?from=3&to=9
```

The version list returns at most 50 entries and a `next_before` cursor. Unlisted versions are omitted for ordinary viewers but remain directly selectable when permitted. Hidden revisions are governed by core's cumulative version rule and checks on both transition boundaries. The server reconstructs only the contiguous retained history. Missing or inconsistent transitions produce an explicit unavailable result.

For a moderation-hidden post, the viewer, version list, comparison and export refresh require the same `can_view_hidden_post_revisions?` permission used in the pinned Discourse `PostsController#revisions` and `#latest_revision`. The post menu uses this same post-level decision. The history connector also checks its linked version pair. Hiding a single revision leaves other permitted comparisons on the post available.

The pair endpoint takes shared locks on the post and loaded revisions inside one transaction to avoid straddling normal edits. Database transaction behavior, query costs, lock ordering under concurrent editing/hiding/deletion and all Guardian interactions require integration testing. The current topic title labels the comparison; historical title changes are outside this first draft.

Inside a Discourse development checkout:

```sh
LOAD_PLUGINS=1 bundle exec rspec plugins/discourse-redline/spec
```

Also run Discourse's frontend test runner for the plugin's `test/javascripts` tests and verify the history connector, post-menu button, serialized availability flags, public asset paths and CSP on the installed release. No core overrides, migrations or database writes are introduced by this plugin.

## Draft boundaries

- Matching is heuristic. Ambiguous pairs remain deletions/additions with a notice. It does not establish legal equivalence or support accept/reject tracked changes.
- Multiple tables are displayed as deleted/added rows until table-level matching is implemented. Renamed row labels are similarly conservative. Changed column headers or counts disable cell pairing; merged cells produce a review notice. Column reordering without headers is not reliably identifiable and needs manual source/original review.
- Rendering supports common prose, lists and simple tables. Custom Discourse widgets, media, math and some HTML attributes appear literally or through a source-review notice. It preserves exact raw text separately from parsed HTML, including CRLF and Unicode.
- If a historical cooked value cannot be recovered, that snapshot uses escaped Markdown with an explicit notice. It never silently uses a later version's rendering for older wording.
- Limits are 300,000 characters per client input, 600 parsed blocks, a four-second engine budget and a 5.5-second worker watchdog. Server limits are 2,000 revision rows, 16 MB of retained revision data and 1.2 MB per selected raw+cooked snapshot.
- Browser printing supplies PDF output. There is no server export queue, DOCX export, persistent comparison database, cross-post selection, signed evidence format or permanent named baseline yet.
- No actual forum version has passed integration tests. This is reviewable draft code, with tested standalone components.

## Dependencies

Runtime packages are `diff` 9.0.0 (BSD-3-Clause), `parse5` 8.1.1 (MIT) and its `entities` dependency (BSD-2-Clause). Their license texts accompany the generated public assets. Build and test dependencies are pinned in `package-lock.json`; Ruby WASM is used only for local tests. No document contents are sent to external services.
