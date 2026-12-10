import { compareSnapshots } from "./compare.js";

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ id: data.id, result: compareSnapshots(data.before, data.after, data.options) });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
