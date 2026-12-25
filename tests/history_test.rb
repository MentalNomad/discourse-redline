# frozen_string_literal: true

$redline_tests = 0
def test(name)
  yield
  $redline_tests += 1
  puts "PASS #{name}"
end
def assert(condition, message = "assertion failed")
  raise message unless condition
end
def equal(expected, actual)
  assert(expected == actual, "Expected #{expected.inspect}, received #{actual.inspect}")
end
def unavailable
  begin
    yield
  rescue DiscourseRedline::History::Unavailable
    return
  end
  raise "Expected unavailable history"
end
def history(version: 3, raw: "C", cooked: "<p>C</p>", revisions: nil)
  revisions ||= [
    { number: 2, modifications: { "raw" => ["A", "B"], "cooked" => ["<p>A</p>", "<p>B</p>"] } },
    { number: 3, modifications: { "raw" => ["B", "C"], "cooked" => ["<p>B</p>", "<p>C</p>"] } },
  ]
  DiscourseRedline::History.new(version: version, raw: raw, cooked: cooked, revisions: revisions)
end

test("arbitrary versions including original and reverse pair") do
  a, c = history.snapshots([1, 3])
  equal("A", a[:raw]); equal("<p>A</p>", a[:cooked]); equal("C", c[:raw])
  equal(["C", "A"], history.snapshots([3, 1]).map { |s| s[:raw] })
end

test("metadata-only revisions preserve wording and rendering") do
  h = history(version: 4, revisions: [
    { number: 2, modifications: { raw: ["A", "B"], cooked: ["<p>A</p>", "<p>B</p>"] } },
    { number: 3, modifications: { raw: ["B", "C"], cooked: ["<p>B</p>", "<p>C</p>"] } },
    { number: 4, modifications: { title: ["Old title", "New title"] } },
  ])
  equal(["C", "C"], h.snapshots([3, 4]).map { |s| s[:raw] })
end

test("identical version pair and version-one-only post") do
  h = history(version: 1, raw: "Original", cooked: "<p>Original</p>", revisions: [])
  equal(1, h.floor)
  equal(["Original", "Original"], h.snapshots([1, 1]).map { |s| s[:raw] })
end

test("missing transition blocks earlier snapshots while keeping later ones") do
  h = history(version: 4, raw: "D", cooked: "<p>D</p>", revisions: [
    { number: 2, modifications: { raw: ["A", "B"] } },
    { number: 4, modifications: { raw: ["C", "D"], cooked: ["<p>C</p>", "<p>D</p>"] } },
  ])
  equal(3, h.floor)
  equal("C", h.snapshots([3])[0][:raw])
  unavailable { h.snapshots([1]) }
  unavailable { h.snapshots([2]) }
end

test("missing cooked delta produces explicit escaped source fallback") do
  h = history(version: 2, raw: "B", cooked: "<p>B</p>", revisions: [{ number: 2, modifications: { raw: ["<script>A</script>", "B"] } }])
  old = h.snapshots([1])[0]
  assert(old[:rendering_fallback])
  equal("<pre>&lt;script&gt;A&lt;/script&gt;</pre>", old[:cooked])
end

test("history beyond Discourse's 99-record modal window reconstructs") do
  rows = (2..151).map { |n| { number: n, modifications: { raw: [(n - 1).to_s, n.to_s], cooked: ["<p>#{n - 1}</p>", "<p>#{n}</p>"] } } }
  h = history(version: 151, raw: "151", cooked: "<p>151</p>", revisions: rows)
  equal(["1", "149"], h.snapshots([1, 149]).map { |s| s[:raw] })
end

test("grace-period content changes alter hashes without changing version number") do
  first = history.snapshots([3])[0]
  second = history(raw: "Updated C").snapshots([3])[0]
  assert(first[:sha256] != second[:sha256])
end

test("inconsistent retained raw transitions cannot produce a fabricated earlier version") do
  unavailable { history(raw: "A newer state without its transition").snapshots([1, 3]) }
end

test("UTF-8 and CRLF remain byte exact") do
  text = "José\r\nZoë ⚖️"
  h = history(version: 1, raw: text, cooked: "<p>#{text}</p>", revisions: [])
  equal(text.bytes, h.snapshots([1])[0][:raw].bytes)
end

test("malformed, duplicate and out-of-range revision numbers fail closed") do
  unavailable { history(revisions: [{ number: 3, modifications: { raw: "bad" } }]).snapshots([2]) }
  unavailable { history(revisions: [{ number: 3, modifications: {} }, { number: 3, modifications: {} }]) }
  unavailable { history(revisions: [{ number: 4, modifications: {} }]) }
  unavailable { history.snapshots([0]) }
  unavailable { history.snapshots([4]) }
end

test("oversized selected snapshot and excessive history are rejected") do
  unavailable { history(raw: "x" * 1_200_001).snapshots([3]) }
  unavailable { history(revisions: Array.new(2001) { |n| { number: n + 2, modifications: {} } }) }
end

module SiteSetting
  def self.redline_enabled = true
  def self.redline_categories = ""
end
TopicFixture = Struct.new(:category_id, :title)
PostFixture = Struct.new(:id, :topic, :hidden, :version, :raw, :cooked, :url, :created_at, :topic_id)
class FakeGuardian
  attr_accessor :post_visible, :topic_visible, :history_visible, :staff, :hidden_numbers
  def initialize
    @post_visible = @topic_visible = @history_visible = true
    @staff = false; @hidden_numbers = []
  end
  def can_see?(record) = record.is_a?(TopicFixture) ? @topic_visible : @post_visible
  def can_view_hidden_post_revisions? = @staff
  def can_navigate_unlisted_post_revisions? = @staff
  def can_view_edit_history?(_post); @history_visible; end
  def can_view_post_version?(_post, number); @staff || @hidden_numbers.none? { |n| n <= number }; end
  def can_see_post_revision?(revision); @staff || !revision.hidden; end
end
Revision = Struct.new(:hidden)
test("both historical boundaries and cumulative core permission rule apply") do
  g = FakeGuardian.new
  post = PostFixture.new(42, TopicFixture.new(8), false)
  rows = { 2 => Revision.new(true), 3 => Revision.new(false) }
  g.hidden_numbers = [2]
  assert(!DiscourseRedline::Access.version_visible?(g, post, 1, rows))
  assert(!DiscourseRedline::Access.version_visible?(g, post, 3, rows))
  g.staff = true
  assert(DiscourseRedline::Access.version_visible?(g, post, 1, rows))
end

test("post and edit-history visibility are independent requirements") do
  g = FakeGuardian.new
  post = PostFixture.new(42, TopicFixture.new(8), false)
  g.post_visible = false
  assert(!DiscourseRedline::Access.version_visible?(g, post, 1, {}))
  g.post_visible = true; g.history_visible = false
  assert(!DiscourseRedline::Access.version_visible?(g, post, 1, {}))
end
