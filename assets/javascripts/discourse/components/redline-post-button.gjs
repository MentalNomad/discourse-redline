import Component from "@glimmer/component";
import getURL from "discourse/lib/get-url";
import { i18n } from "discourse-i18n";

export default class RedlinePostButton extends Component {
  static shouldRender(args) {
    return !!args.post.redline_available;
  }

  get href() {
    return getURL(`/redline/${Number(this.args.post.id)}`);
  }

  <template>
    <a class="btn-flat post-action-menu__redline" href={{this.href}} target="_blank" rel="noopener noreferrer" ...attributes>
      {{i18n "redline.compare"}}
    </a>
  </template>
}
