# frozen_string_literal: true

module DiscourseRedline
  module Access
    def self.category_enabled?(category_id)
      return false unless SiteSetting.redline_enabled
      allowed = SiteSetting.redline_categories.to_s.split("|").map(&:to_i)
      allowed.empty? || allowed.include?(category_id)
    end

    # Check both boundaries as well as core's cumulative version rule. A hidden
    # transition may contain the selected state on its "before" side.
    def self.version_visible?(guardian, post, version, revisions)
      return false unless guardian.can_see?(post) && guardian.can_view_edit_history?(post)
      return false unless guardian.can_view_post_version?(post, version)
      [revisions[version], revisions[version + 1]].compact.all? do |revision|
        guardian.can_see_post_revision?(revision)
      end
    end
  end
end
