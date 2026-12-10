# frozen_string_literal: true

DiscourseRedline::Engine.routes.draw do
  get "/posts/:post_id/versions" => "comparisons#versions", defaults: { format: :json }
  get "/posts/:post_id/compare" => "comparisons#compare", defaults: { format: :json }
  get "/:post_id" => "comparisons#show"
end
