# frozen_string_literal: true

# name: discourse-redline
# about: Compare selected post versions with detailed redlines, sharing, and export.
# version: 0.1.0-draft.1
# authors: Discourse Redline contributors

enabled_site_setting :redline_enabled

module ::DiscourseRedline
  PLUGIN_NAME = "discourse-redline"
end

require_relative "lib/discourse_redline/engine"

after_initialize do
  require_relative "lib/discourse_redline/history"
  require_relative "lib/discourse_redline/access"
  require_relative "app/controllers/discourse_redline/comparisons_controller"

  Discourse::Application.routes.append { mount ::DiscourseRedline::Engine, at: "/redline" }

  add_to_serializer(:post_revision, :redline_available) do
    DiscourseRedline::Access.category_enabled?(object.post.topic.category_id) &&
      scope.can_see?(object.post) && scope.can_view_edit_history?(object.post)
  end

  add_to_serializer(:post, :redline_available) do
    DiscourseRedline::Access.category_enabled?(object.topic.category_id) &&
      scope.can_see?(object) && scope.can_view_edit_history?(object)
  end
end
