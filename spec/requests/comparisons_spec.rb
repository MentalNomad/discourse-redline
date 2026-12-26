# frozen_string_literal: true

# Run inside Discourse: LOAD_PLUGINS=1 bundle exec rspec plugins/discourse-redline/spec
describe DiscourseRedline::ComparisonsController do
  fab!(:user)
  fab!(:admin)
  fab!(:post) { Fabricate(:post, user: user, raw: "Original wording", cooked: "<p>Original wording</p>") }

  before do
    enable_current_plugin
    SiteSetting.redline_enabled = true
    SiteSetting.edit_history_visible_to_public = true
    PostRevisor.new(post).revise!(user, { raw: "Revised wording" }, force_new_version: true)
  end

  it "reconstructs the original and selected latest version" do
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(200)
    expect(response.parsed_body.dig("before", "raw")).to eq("Original wording")
    expect(response.parsed_body.dig("after", "raw")).to eq("Revised wording")
    expect(response.headers["Cache-Control"]).to include("no-store")
  end

  it "serves the viewer without embedding revision bodies in the shell" do
    get "/redline/#{post.id}"
    expect(response.status).to eq(200)
    expect(response.body).to include("redline-app.js")
    expect(response.body).not_to include("Original wording")
  end

  it "rejects inaccessible topics even when history is publicly enabled" do
    category = Fabricate(:private_category)
    post.topic.update!(category: category)
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(404)
  end

  it "honors the edit-history setting for viewers other than the author" do
    SiteSetting.edit_history_visible_to_public = false
    get "/redline/posts/#{post.id}/versions.json"
    expect(response.status).to eq(403)
    sign_in(user)
    get "/redline/posts/#{post.id}/versions.json"
    expect(response.status).to eq(200)
  end

  context "when moderation hides the post itself" do
    before { post.update!(hidden: true) }

    def expect_history_access(status)
      get "/posts/#{post.id}/revisions/2.json"
      expect(response.status).to eq(status)
      get "/posts/#{post.id}/revisions/latest.json"
      expect(response.status).to eq(status)
      get "/redline/#{post.id}"
      expect(response.status).to eq(status)
      get "/redline/posts/#{post.id}/versions.json"
      expect(response.status).to eq(status)
      get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
      expect(response.status).to eq(status)
    end

    def expect_entry_flags(viewer, allowed)
      guardian = Guardian.new(viewer)
      revision = PostRevision.find_by!(post_id: post.id, number: 2)
      expect(PostSerializer.new(post, scope: guardian).redline_available).to eq(allowed)
      expect(PostRevisionSerializer.new(revision, scope: guardian).redline_available).to eq(allowed)
    end

    it "matches native history denial even for the author who can read the post" do
      sign_in(user)
      expect(user.guardian.can_see?(post)).to be(true)
      expect(user.guardian.can_view_edit_history?(post)).to be(true)
      expect_history_access(404)
      expect_entry_flags(user, false)
    end

    it "preserves native hidden-history access for staff" do
      sign_in(admin)
      expect_history_access(200)
      expect_entry_flags(admin, true)
      expect(response.parsed_body.dig("before", "raw")).to eq("Original wording")
    end

    it "restores the author's entry points when the post is visible again" do
      sign_in(user)
      post.update!(hidden: false)
      expect_history_access(200)
      expect_entry_flags(user, true)
    end
  end

  it "checks the post again when export refreshes a previously visible pair" do
    sign_in(user)
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(200)
    post.update!(hidden: true)
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(404)
    expect(response.body).not_to include("Original wording", "Revised wording")
  end

  it "limits a hidden transition without hiding the whole post" do
    PostRevisor.new(post).revise!(user, { raw: "Latest wording" }, force_new_version: true)
    PostRevision.find_by!(post_id: post.id, number: 3).hide!
    revision = PostRevision.find_by!(post_id: post.id, number: 2)
    viewer = Guardian.new(user)
    expect(PostSerializer.new(post, scope: viewer).redline_available).to be(true)
    expect(PostRevisionSerializer.new(revision, scope: viewer).redline_available).to be(false)
    get "/redline/posts/#{post.id}/versions.json"
    expect(response.parsed_body["versions"].map { |v| v["version"] }).to eq([1])
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 1 }
    expect(response.status).to eq(200)
  end

  it "denies both sides of a hidden revision to ordinary viewers" do
    PostRevision.find_by!(post_id: post.id, number: 2).hide!
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(404)
    sign_in(admin)
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(200)
  end

  it "allows direct comparison of unlisted versions while omitting them from navigation" do
    PostRevision.find_by!(post_id: post.id, number: 2).unlist!
    get "/redline/posts/#{post.id}/versions.json"
    expect(response.parsed_body["versions"].map { |v| v["version"] }).not_to include(2)
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 2 }
    expect(response.status).to eq(200)
  end

  it "enforces configured categories" do
    SiteSetting.redline_categories = Fabricate(:category).id.to_s
    get "/redline/posts/#{post.id}/versions.json"
    expect(response.status).to eq(404)
  end

  it "rejects malformed parameters and unavailable versions" do
    get "/redline/posts/#{post.id}/compare.json", params: { from: "1 OR 1=1", to: 2 }
    expect(response.status).to eq(400)
    get "/redline/posts/#{post.id}/compare.json", params: { from: 1, to: 999 }
    expect(response.status).to eq(404)
  end

  it "disables endpoints with the plugin" do
    SiteSetting.redline_enabled = false
    get "/redline/posts/#{post.id}/versions.json"
    expect(response.status).to eq(404)
  end
end
