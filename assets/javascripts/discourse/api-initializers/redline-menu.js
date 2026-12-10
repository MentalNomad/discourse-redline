import { apiInitializer } from "discourse/lib/api";
import RedlinePostButton from "../components/redline-post-button.gjs";

export default apiInitializer((api) => {
  api.registerValueTransformer("post-menu-buttons", ({ value }) => {
    value.add("redline", RedlinePostButton, { before: "reply" });
  });
});
