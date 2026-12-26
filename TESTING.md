# First-draft validation

## Moderation visibility checks

The permission checks follow Discourse revision `b0bf43af0e740852c90735da21c534cef2ed04e9`. Its [native history actions](https://github.com/discourse/discourse/blob/b0bf43af0e740852c90735da21c534cef2ed04e9/app/controllers/posts_controller.rb#L469-L495) check the moderation state of the whole post separately from individual revision permissions.

- `npm test` passed 37 engine and worker tests.
- `npm run test:ruby` passed 19 Ruby examples, including six synthetic controller/serializer cases. They cover moderation-hidden posts, authorized access, visibility restoration, independent topic/post/history restrictions, hidden transitions and unlisted transitions. Blocked post-level requests perform no revision reads in the fixture.
- The same run connected the viewer's HTML, JSON and Print click handlers to the Ruby controller through an in-memory fetch adapter. Each action requested a fresh comparison. Three initially authorized actions succeeded, three were denied after the post became hidden, and three succeeded with the hidden-history capability. The fixture records download and print intents without opening any browser, writing exports or contacting a server.
- The Ruby harness loads the registered serializer callbacks and controller code. Framework callbacks, database behavior, HTTP routing, Guardian and browser facilities are simulated. The expanded Discourse request examples compare native and plugin responses and check serializer flags with real Guardian instances when run inside a synthetic Discourse test environment. Those specs and the Ember tests still await that environment.

The following results describe the original draft. The moderation visibility checks ran without Chrome.

## Executed without Discourse

The first draft passed 37 Node tests. These include the prior ten source-text and eight formatted examples, exact old/new reconstruction, moved-and-edited clauses, duplicate boilerplate deletion, paragraph splits/joins, table-row deletion, column-change fallback, multiple-table fallback, formatting-only changes, escaped active content, share/export hashes and worker cancellation/failure/watchdog behavior. One test also exercises 120 deterministic generated document pairs.

CRuby 3.4 WASM passed 13 standalone Ruby tests for original/arbitrary/reverse versions, metadata-only edits, history beyond 99 records, missing transitions, cooked-source fallback, changed hashes during grace-period edits, inconsistent transitions, UTF-8/CRLF, malformed/oversized history and access-boundary checks. All eight Ruby source files and the generated ERB view compile. Ruby and JavaScript produce identical hashes for Unicode and CRLF input.

Twelve browser workflow checks passed in installed Chrome against a synthetic loopback API. The real compiled worker ran with `worker-src 'self'`, under a simulated `/community` subfolder. The checks cover modes/filtering, clipboard links and Markdown references, HTML and JSON downloads, standalone HTML-to-PDF rendering, the print action, mobile page width, share reloads, stale-hash blocking, racing selections, denied API access and absence of external requests/browser exceptions. Desktop/mobile screenshots were inspected. These checks exercise the client, not Rails authorization.

## Testing-driven refinements

The initial global candidate-rival search performed excessive repeated work on documents with hundreds of similar clauses. It was replaced with indexed candidate lists, cached token statistics, conservative mutual-best matching and deadline checks. Distinctive terms receive inverse-frequency weights, improving bulk edits among repeated boilerplate. A 200-paragraph case with every deadline changed retained 198 clause pairs; two remained ambiguous because their identifiers overlapped the changed deadline numbers. They are shown explicitly as additions/deletions.

Representative development measurements after those changes were approximately 17–29 ms for a single edited move among 50–550 paragraphs, 60 ms for 50 repeatedly worded edited paragraphs, and 635 ms for 200 such paragraphs. The 550-paragraph all-edited stress case reached the four-second budget and returned an explicit timeout. Measurements vary by machine and run; the recorded JSON is the reference for an individual run.

Additional table cases showed that row matching alone is insufficient when columns or whole tables are inserted. This draft therefore disables cell alignment across changed column schemas and disables table-row pairing when either document has multiple tables. Its before/after display retains the inputs, avoiding guessed correspondence. Table-level matching remains a defined next improvement.

Formatting tests also cover moving emphasis between words without changing the wording. The before/after passages expand automatically in that case, as they do for changed link destinations and numbering.

Shared links bind both version numbers to source/rendered-content hashes. A mismatch blocks the comparison until the reader explicitly requests the versions' current contents. HTML/JSON export actions re-fetch the authorized pair and check that it still matches the displayed pair.

## Prepared, not executed

The current suite has 14 RSpec request examples covering the Rails viewer/pair endpoints, original/latest snapshots, public history settings, private topics, moderation-hidden posts, hidden/unlisted revisions, category restrictions, invalid parameters and plugin disablement. Three Ember tests cover the history connector and post-menu visibility. They have not run in Discourse. Ruby syntax checks do not validate Rails behavior, and the GJS files have not passed Discourse's compiler.

Before installation, run those tests on the intended Discourse version, add concurrent-edit/hide/delete tests, exercise revision pagination with real retained history, verify production CSP and public asset serving, and check interaction with the site's theme and other post-menu plugins. Review the query/locking strategy under representative history sizes. Validate actual governance documents, especially repeated numbered clauses, nested lists, merged cells and unsupported embeds. Browser tests currently use Chrome only.
