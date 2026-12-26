# frozen_string_literal: true

module DiscourseRedline
  module Access
    def self.category_enabled?(category_id)
      return false unless SiteSetting.redline_enabled
      allowed = SiteSetting.redline_categories.to_s.split("|").map(&:to_i)
      allowed.empty? || allowed.include?(category_id)
    end

    # PostsController#revisions and #latest_revision have a separate check for
    # moderation-hidden posts. Being able to read one's own post is insufficient.
    def self.history_access(guardian, post)
      return :not_found unless post && post.topic && category_enabled?(post.topic.category_id)
      return :not_found unless guardian.can_see?(post) && guardian.can_see?(post.topic)
      return :not_found if post.hidden && !guardian.can_view_hidden_post_revisions?
      return :forbidden unless guardian.can_view_edit_history?(post)
      :allowed
    end

    def self.history_visible?(guardian, post)
      history_access(guardian, post) == :allowed
    end

    # The history connector links a specific pair. Its availability must also
    # reflect the two selected versions, including an adjacent hidden revision.
    def self.transition_visible?(guardian, revision)
      post = revision.post
      return false unless history_visible?(guardian, post)
      number = revision.number
      return false unless number.between?(2, post.version)
      rows = PostRevision.where(post_id: post.id, number: (number - 1)..(number + 1)).index_by(&:number)
      return false unless rows.key?(number)
      rows.each_value { |row| row.post = post }
      [number - 1, number].all? { |n| version_visible?(guardian, post, n, rows) }
    end

    # Check both boundaries as well as core's cumulative version rule. A hidden
    # transition may contain the selected state on its "before" side.
    def self.version_visible?(guardian, post, version, revisions)
      return false unless history_visible?(guardian, post)
      return false unless guardian.can_view_post_version?(post, version)
      [revisions[version], revisions[version + 1]].compact.all? do |revision|
        guardian.can_see_post_revision?(revision)
      end
    end
  end
end
