import Component from "@glimmer/component";
import getURL from "discourse/lib/get-url";
import { i18n } from "discourse-i18n";

export default class RedlineHistory extends Component {
  get href() {
    const revision = this.args.outletArgs.model;
    const current = Number(revision.current_revision);
    return getURL(`/redline/${Number(revision.post_id)}?from=${Math.max(1, current - 1)}&to=${current}`);
  }

  <template>
    {{#if @outletArgs.model.redline_available}}
      <a class="btn btn-default" href={{this.href}} target="_blank" rel="noopener noreferrer">
        {{i18n "redline.compare"}}
      </a>
    {{/if}}
  </template>
}
