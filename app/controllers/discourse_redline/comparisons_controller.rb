# frozen_string_literal: true

class DiscourseRedline::ComparisonsController < ::ApplicationController
  requires_plugin DiscourseRedline::PLUGIN_NAME
  before_action :private_response

  rescue_from DiscourseRedline::History::Unavailable do |error|
    render json: { errors: [error.message] }, status: :unprocessable_entity
  end

  def show
    with_history do
      @api_base = "#{Discourse.base_path}/redline/posts/#{@post.id}"
      @asset_base = "#{Discourse.base_path}/plugins/discourse-redline"
      @post_url = @post.url
      @title = @post.topic.title
    end
    render "discourse_redline/comparisons/show", layout: false
  end

  def versions
    with_history do
      before = integer_param(:before, default: @post.version + 1)
      visible = (@history.floor..@post.version).to_a.reverse.select do |number|
        next false if number >= before
        revision = @by_number[number]
        next false if revision&.unlisted && !guardian.can_navigate_unlisted_post_revisions?
        DiscourseRedline::Access.version_visible?(guardian, @post, number, @by_number)
      end
      page = visible.first(50)
      render json: {
        title: @post.topic.title, post_id: @post.id, post_url: @post.url,
        versions: page.map { |number| { version: number, created_at: @by_number[number]&.created_at || @post.created_at } },
        next_before: visible.size > 50 ? page.last : nil,
        incomplete_history: @history.floor > 1,
      }
    end
  end

  def compare
    from = integer_param(:from)
    to = integer_param(:to)
    with_history do
      [from, to].each do |number|
        raise Discourse::NotFound unless number.between?(@history.floor, @post.version)
        unless DiscourseRedline::Access.version_visible?(guardian, @post, number, @by_number)
          raise Discourse::NotFound
        end
      end
      before, after = @history.snapshots([from, to])
      render json: {
        post_id: @post.id, topic_id: @post.topic_id, title: @post.topic.title,
        post_url: @post.url, before: before, after: after,
      }
    end
  end

  private

  def private_response
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
  end

  def integer_param(name, default: nil)
    value = params[name]
    return default if value.nil? && !default.nil?
    unless value.is_a?(String) && /\A[1-9][0-9]{0,8}\z/.match?(value)
      raise Discourse::InvalidParameters.new(name)
    end
    value.to_i
  end

  def with_history
    id = integer_param(:post_id)
    # Post edits update the post before revision data. Shared row locks prevent
    # a pair from straddling a concurrent edit, and protect loaded boundaries.
    Post.transaction do
      @post = Post.lock("FOR SHARE").find_by(id: id)
      raise Discourse::NotFound unless @post && guardian.can_see?(@post) && guardian.can_see?(@post.topic)
      raise Discourse::NotFound unless DiscourseRedline::Access.category_enabled?(@post.topic.category_id)
      raise Discourse::InvalidAccess unless guardian.can_view_edit_history?(@post)
      scope = PostRevision.where(post_id: id)
      if scope.sum(Arel.sql("octet_length(modifications)")) > DiscourseRedline::History::MAX_HISTORY_BYTES
        raise DiscourseRedline::History::Unavailable, "Revision history exceeds the draft's size limit."
      end
      rows = scope.order(number: :desc).limit(DiscourseRedline::History::MAX_ROWS + 1).lock("FOR SHARE").to_a
      @by_number = rows.index_by(&:number)
      @history = DiscourseRedline::History.new(
        version: @post.version, raw: @post.raw, cooked: @post.cooked,
        revisions: rows.map { |r| { number: r.number, modifications: r.modifications } },
      )
      yield
    end
  end
end
