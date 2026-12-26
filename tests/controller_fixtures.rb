# frozen_string_literal: true

# Standalone doubles for the small subset of Rails/Discourse needed to invoke
# the real controller actions and installed serializer blocks without a forum.
module Discourse
  class NotFound < StandardError; end
  class InvalidAccess < StandardError; end
  def self.base_path = "/community"
  class Application
    def self.routes = self
    def self.append; end
  end
end

class PluginFixture
  def initialize
    @serializers = {}
  end

  def enabled_site_setting(*); end
  def require_relative(*); end # Source files are evaluated by the WASM runner.
  def after_initialize = yield
  def add_to_serializer(type, name, &block)
    @serializers[[type, name]] = block
  end

  def available?(type, object, guardian)
    scope = Struct.new(:object, :scope).new(object, guardian)
    scope.instance_exec(&@serializers.fetch([type, :redline_available]))
  end
end
$plugin_fixture = PluginFixture.new

class ApplicationController
  def self.requires_plugin(*); end
  def self.before_action(*); end
  def self.rescue_from(*); end
  attr_reader :guardian, :params, :rendered
  def initialize(guardian, from: 1, to: 2)
    @guardian = guardian
    @params = { post_id: "42", from: from.to_s, to: to.to_s }
  end

  def render(view = nil, json: nil, **)
    @rendered = json || view
  end
end

module Arel
  def self.sql(value) = value
end

class Post
  class << self
    attr_accessor :record
    def transaction = yield
    def lock(*) = self
    def find_by(id:)
      record if record.id == id
    end
  end
end

class PostRevision
  Row = Struct.new(:post, :number, :hidden, :modifications, :created_at, :unlisted)
  class Rows < Array
    def order(*) = self
    def limit(*) = self
    def lock(*) = self
    def sum(*) = 0
    def to_a = self
    def index_by(&block) = to_h { |row| [block.call(row), row] }
  end
  class << self
    attr_accessor :records, :reads
    def where(post_id:, number: nil)
      self.reads += 1
      Rows.new(records.select { |row| row.post.id == post_id && (!number || number.cover?(row.number)) })
    end
  end
end

def permission_fixture
  Post.record = PostFixture.new(42, TopicFixture.new(8, "Synthetic document"), false, 3,
                                "C", "<p>C</p>", "/t/example/10/1", 100, 10)
  PostRevision.records = [[3, "B", "C"], [2, "A", "B"]].map do |number, old, current|
    PostRevision::Row.new(Post.record, number, false, { "raw" => [old, current] }, 100 + number, false)
  end
  PostRevision.reads = 0
  FakeGuardian.new
end

def action_response(guardian, action, **selection)
  request = DiscourseRedline::ComparisonsController.new(guardian, **selection)
  request.public_send(action)
  request.rendered
rescue Discourse::NotFound
  :not_found
rescue Discourse::InvalidAccess
  :forbidden
end
