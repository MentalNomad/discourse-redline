import { snapshotHash } from "../client/src/export.js";

const before = {
  raw: "## Governance policy\n\nThe board shall give written notice within 30 days of receipt.\n\nRecords shall be retained for seven years after the final decision.\n\nAppeals must be filed with the secretary and include the grounds for review.\n\n| Provision | Period |\n| --- | --- |\n| Notice | 30 days |\n| Appeal | 10 days |\n| Retention | 7 years |\n\n4. The board may approve.\n5. The secretary records.\n\nSee [the policy](/policy/2025).",
  cooked: '<h2>Governance policy</h2><p>The board shall give written notice within 30 days of receipt.</p><p>Records shall be retained for seven years after the final decision.</p><p>Appeals must be filed with the secretary and include the grounds for review.</p><table><tr><th>Provision</th><th>Period</th></tr><tr><td>Notice</td><td>30 days</td></tr><tr><td>Appeal</td><td>10 days</td></tr><tr><td>Retention</td><td>7 years</td></tr></table><ol start="4"><li>The board may approve.</li><li>The secretary records.</li></ol><p>See <a href="/policy/2025">the policy</a>.</p>',
};
const after = {
  raw: "## Governance policy\n\nRecords shall be retained for seven years after the final decision.\n\nAppeals must be filed with the secretary and include the grounds for review.\n\nThe board shall give written notice within 45 days of receipt.\n\n| Provision | Period |\n| --- | --- |\n| Notice | 45 days |\n| Retention | 7 years |\n\n6. The board **may** approve.\n7. The secretary records.\n\nSee [the policy](/policy/2026).",
  cooked: '<h2>Governance policy</h2><p>Records shall be retained for seven years after the final decision.</p><p>Appeals must be filed with the secretary and include the grounds for review.</p><p>The board shall give written notice within 45 days of receipt.</p><table><tr><th>Provision</th><th>Period</th></tr><tr><td>Notice</td><td>45 days</td></tr><tr><td>Retention</td><td>7 years</td></tr></table><ol start="6"><li>The board <strong>may</strong> approve.</li><li>The secretary records.</li></ol><p>See <a href="/policy/2026">the policy</a>.</p>',
};
export async function demoSnapshots() {
  const versions = [before, { raw: before.raw.replaceAll("30 days", "45 days"), cooked: before.cooked.replaceAll("30 days", "45 days") }, after];
  return Promise.all(versions.map(async (body, i) => ({ ...body, version: i + 1, sha256: await snapshotHash(body), rendering_fallback: false })));
}
