# frozen_string_literal: true

module DiscourseRedline
  class Engine < ::Rails::Engine
    engine_name PLUGIN_NAME
    isolate_namespace DiscourseRedline
  end
end
