import { render } from "@ember/test-helpers";
import { module, test } from "qunit";
import { setupRenderingTest } from "discourse/tests/helpers/component-test";
import RedlineHistory from "discourse/plugins/discourse-redline/discourse/connectors/post-revisions/redline-history";

module("Discourse Redline | history entry", function (hooks) {
  setupRenderingTest(hooks);

  test("links the selected transition to explicit version numbers", async function (assert) {
    const outletArgs = { model: { post_id: 42, current_revision: 7, redline_available: true } };
    await render(<template><RedlineHistory @outletArgs={{outletArgs}} /></template>);
    assert.dom("a").hasAttribute("href", "/redline/42?from=6&to=7");
    assert.dom("a").hasAttribute("rel", "noopener noreferrer");
  });

  test("does not offer comparisons when the server marks history unavailable", async function (assert) {
    const outletArgs = { model: { post_id: 42, current_revision: 7, redline_available: false } };
    await render(<template><RedlineHistory @outletArgs={{outletArgs}} /></template>);
    assert.dom("a").doesNotExist();
  });
});
