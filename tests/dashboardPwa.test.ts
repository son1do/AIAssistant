import assert from "node:assert/strict";
import test from "node:test";
import {
  DASHBOARD_MANIFEST_JSON,
  DASHBOARD_SERVICE_WORKER_JS,
} from "../src/web/dashboard/pwa.js";
import { DASHBOARD_LAYOUT } from "../src/web/ui/layout.js";

test("dashboardPwa: マニフェストのショートカット・standalone設定・SW・インストールボタンが揃っている", () => {
  const manifest = JSON.parse(DASHBOARD_MANIFEST_JSON) as {
    display?: string;
    shortcuts?: Array<{ name: string; url: string }>;
    icons?: Array<{ src: string; sizes: string }>;
  };
  assert.equal(manifest.display, "standalone");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 4);
  assert.ok(manifest.shortcuts.some((s) => s.url === "/?tab=webdj"));
  assert.ok(manifest.shortcuts.some((s) => s.url === "/?tab=ops"));
  assert.ok(DASHBOARD_SERVICE_WORKER_JS.includes("dashboard-pwa-v6"));
  assert.ok(DASHBOARD_LAYOUT.includes('id="pwa-install-btn"'));
});
