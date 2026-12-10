# frozen_string_literal: true

require "digest"
require "json"
require "cgi"

module DiscourseRedline
  # Pure Ruby reconstruction, independent of ActiveRecord and the revision serializer.
  # A record numbered N stores the transition from state N-1 to state N.
  class History
    class Unavailable < StandardError; end
    MAX_ROWS = 2_000
    MAX_HISTORY_BYTES = 16_000_000
    MAX_SNAPSHOT_BYTES = 1_200_000

    attr_reader :floor

    def initialize(version:, raw:, cooked:, revisions:)
      raise Unavailable, "Too many retained revisions for this draft." if revisions.size > MAX_ROWS
      @version = Integer(version)
      @current = { "raw" => raw, "cooked" => cooked }
      @revisions = revisions.sort_by { |r| -r.fetch(:number) }
      raise Unavailable, "Revision numbers are inconsistent." if @revisions.map { |r| r[:number] }.uniq.size != @revisions.size
      raise Unavailable, "Revision numbers are inconsistent." if @revisions.any? { |r| r[:number] > @version || r[:number] < 2 }
      @bytes = @revisions.sum { |r| JSON.generate(r.fetch(:modifications)).bytesize }
      raise Unavailable, "Revision history exceeds the draft's size limit." if @bytes > MAX_HISTORY_BYTES
      @floor = @version
      @revisions.each do |revision|
        break unless revision[:number] == @floor
        @floor -= 1
      end
    end

    def snapshots(versions)
      requested = versions.map { |v| Integer(v) }.uniq
      unless requested.all? { |v| v.between?(@floor, @version) }
        raise Unavailable, "A selected version cannot be reconstructed from retained history."
      end
      state = @current.dup
      found = {}
      found[@version] = snapshot(@version, state) if requested.include?(@version)
      @revisions.each do |revision|
        break if revision[:number] <= requested.min
        mods = revision.fetch(:modifications).transform_keys(&:to_s)
        if mods["raw"].is_a?(Array) && mods["raw"].size == 2 && mods["raw"][1] != state["raw"]
          raise Unavailable, "Retained revision wording is inconsistent with the next version."
        end
        %w[raw cooked].each do |field|
          next unless mods.key?(field)
          values = mods[field]
          unless values.is_a?(Array) && values.size == 2 && (values[0].nil? || values[0].is_a?(String))
            raise Unavailable, "Malformed revision data."
          end
          state[field] = values[0]
        end
        # Never reuse a later rendering for different historical wording.
        state["cooked"] = nil if mods.key?("raw") && !mods.key?("cooked")
        number = revision[:number] - 1
        found[number] = snapshot(number, state) if requested.include?(number)
      end
      versions.map { |v| found.fetch(Integer(v)) }
    end

    private

    def snapshot(number, state)
      raw = state["raw"]
      raise Unavailable, "Historical source text is unavailable." unless raw.is_a?(String)
      fallback = !state["cooked"].is_a?(String)
      cooked = fallback ? "<pre>#{CGI.escapeHTML(raw)}</pre>" : state["cooked"]
      raise Unavailable, "Selected document exceeds the size limit." if raw.bytesize + cooked.bytesize > MAX_SNAPSHOT_BYTES
      {
        version: number,
        raw: raw,
        cooked: cooked,
        rendering_fallback: fallback,
        sha256: Digest::SHA256.hexdigest(JSON.generate([raw, cooked])),
      }
    end
  end
end
