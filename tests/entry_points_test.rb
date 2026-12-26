# frozen_string_literal: true

def check_entry_flags(guardian, menu:, history:)
  equal(menu, $plugin_fixture.available?(:post, Post.record, guardian))
  equal(history, $plugin_fixture.available?(:post_revision, PostRevision.records.last, guardian))
end

test("moderation-hidden post denies every action and both flags before reading history") do
  guardian = permission_fixture
  Post.record.hidden = true
  # An author may be able to see both the post and the edit-history control.
  assert(guardian.can_see?(Post.record) && guardian.can_view_edit_history?(Post.record))
  %i[show versions compare].each { |action| equal(:not_found, action_response(guardian, action)) }
  check_entry_flags(guardian, menu: false, history: false)
  equal(0, PostRevision.reads)
  assert(!DiscourseRedline::Access.version_visible?(guardian, Post.record, 1, {}))
end

test("hidden-history permission preserves authorized post, list, comparison and connector access") do
  guardian = permission_fixture
  guardian.staff = true
  Post.record.hidden = true
  equal("discourse_redline/comparisons/show", action_response(guardian, :show))
  equal([3, 2, 1], action_response(guardian, :versions)[:versions].map { |v| v[:version] })
  equal("A", action_response(guardian, :compare).dig(:before, :raw))
  check_entry_flags(guardian, menu: true, history: true)
end

test("unhiding restores ordinary access without changing revision flags") do
  guardian = permission_fixture
  Post.record.hidden = true
  equal(:not_found, action_response(guardian, :compare))
  Post.record.hidden = false
  equal("B", action_response(guardian, :compare).dig(:after, :raw))
  check_entry_flags(guardian, menu: true, history: true)
end

test("the hidden-history capability does not override post, topic or history restrictions") do
  guardian = permission_fixture
  guardian.staff = true
  Post.record.hidden = true
  { post_visible: :not_found, topic_visible: :not_found, history_visible: :forbidden }.each do |flag, denial|
    guardian.public_send("#{flag}=", false)
    %i[show versions compare].each { |action| equal(denial, action_response(guardian, action)) }
    check_entry_flags(guardian, menu: false, history: false)
    guardian.public_send("#{flag}=", true)
  end
  equal(0, PostRevision.reads)
end

test("a hidden transition keeps the visible post accessible and suppresses only restricted pairs") do
  guardian = permission_fixture
  PostRevision.records.first.hidden = true
  guardian.hidden_numbers = [3]
  equal("discourse_redline/comparisons/show", action_response(guardian, :show))
  equal([1], action_response(guardian, :versions)[:versions].map { |v| v[:version] })
  equal(:not_found, action_response(guardian, :compare))
  equal("A", action_response(guardian, :compare, from: 1, to: 1).dig(:after, :raw))
  check_entry_flags(guardian, menu: true, history: false)
  guardian.staff = true
  equal("B", action_response(guardian, :compare).dig(:after, :raw))
  check_entry_flags(guardian, menu: true, history: true)
end

test("an unlisted transition stays directly selectable but is omitted from navigation") do
  guardian = permission_fixture
  PostRevision.records.last.unlisted = true
  equal([3, 1], action_response(guardian, :versions)[:versions].map { |v| v[:version] })
  equal("B", action_response(guardian, :compare).dig(:after, :raw))
  check_entry_flags(guardian, menu: true, history: true)
end
