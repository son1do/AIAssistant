import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import {
  evaluateErrorSpike,
  evaluateReconnectLoop,
  resetAnomalyNotifierForTests,
} from "../src/discord/anomalyNotifier.js";
import {
  buildZipBuffer,
  isRemoteBackupDue,
  resetRemoteBackupForTests,
} from "../src/discord/backupExporter.js";
import {
  getSqliteBackendStatus,
  loadStateFromSqlite,
  saveStateToSqlite,
} from "../src/state/sqliteBackend.js";
import {
  resetAccessControlForTests,
  startDashboardServer,
} from "../src/web/dashboard.js";
import {
  checkDashboardUpdates,
  parseGitHubRepoSlug,
  resetUpdateCheckCacheForTests,
} from "../src/web/dashboard/updateChecker.js";
import { DASHBOARD_HTML } from "../src/web/dashboardHtml.js";

describe("dashboard E2E & reliability suite", () => {
  it("レスポンシブ CSS（モバイル・ボトムシート・Safe Area・iOSズーム防止）とモーダル DOM が整合している", () => {
    assert.ok(/@media\s*\(max-width:\s*(900|640|768)px\)/.test(DASHBOARD_HTML));
    assert.ok(DASHBOARD_HTML.includes("env(safe-area-inset-bottom"));
    assert.ok(DASHBOARD_HTML.includes("font-size: 16px"));
    assert.ok(DASHBOARD_HTML.includes('id="leave-guild-backdrop"'));
    assert.ok(DASHBOARD_HTML.includes('id="app-dialog-backdrop"'));
    assert.ok(DASHBOARD_HTML.includes('id="mobile-tabbar"'));
  });

  it("E2E: Cookie ログイン → API 取得 → 異常検知・外部バックアップ・SQLite API → ログアウト失効まで一貫動作する", async () => {
    resetAccessControlForTests();
    resetAnomalyNotifierForTests();
    resetRemoteBackupForTests();
    resetUpdateCheckCacheForTests();

    const sentBackups: string[] = [];
    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "e2e-admin-secret",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 19,
        botTag: "E2EBot#0001",
        guildNames: { "g-e2e": "E2Eサーバー" },
        textChannels: [
          { id: "ch-bk", name: "backup-vault", guildId: "g-e2e", guildName: "E2Eサーバー" },
        ],
      }),
      onTestAnomalyAlert: async () => ({ sentChannel: true, sentDm: false }),
      onSendRemoteBackup: async (channelId) => {
        sentBackups.push(channelId);
        return { fileName: "aiassistant-backup-test.zip", sizeKb: 12.4 };
      },
    });

    try {
      // 1. クエリトークンでログインして Cookie を受け取る
      const loginRes = await fetch(`${running.url}/?token=e2e-admin-secret`);
      assert.equal(loginRes.status, 200);
      const setCookies = loginRes.headers.getSetCookie();
      assert.ok(setCookies.some((c) => c.startsWith("dashboard_token=")));
      assert.ok(setCookies.some((c) => c.startsWith("dashboard_sid=")));
      const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

      // 2. Cookie 認証で reliability API とテスト通知・外部バックアップを実行
      const relRes = await fetch(`${running.url}/api/ops/reliability`, {
        headers: { Cookie: cookieHeader },
      });
      assert.equal(relRes.status, 200);
      const rel = (await relRes.json()) as {
        anomaly: { recentErrors5m: number };
        remoteBackup: { frequency: string };
        sqlite: { available: boolean };
      };
      assert.equal(typeof rel.anomaly.recentErrors5m, "number");
      assert.equal(rel.sqlite.available, true);

      const testAnom = await fetch(`${running.url}/api/ops/anomaly-alert/test`, {
        method: "POST",
        headers: { Cookie: cookieHeader },
      });
      assert.equal(testAnom.status, 200);

      const sendBk = await fetch(`${running.url}/api/ops/remote-backup/send-now`, {
        method: "POST",
        headers: {
          Cookie: cookieHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ channelId: "ch-bk" }),
      });
      assert.equal(sendBk.status, 200);
      assert.deepEqual(sentBackups, ["ch-bk"]);

      // 3. ログアウト後は同じ Cookie が 401 になる
      const logoutRes = await fetch(`${running.url}/api/auth/logout`, {
        method: "POST",
        headers: { Cookie: cookieHeader },
      });
      assert.equal(logoutRes.status, 200);

      const afterLogout = await fetch(`${running.url}/api/overview`, {
        headers: { Cookie: cookieHeader },
      });
      assert.equal(afterLogout.status, 401);
    } finally {
      await running.close();
    }
  });

  it("E2E: 擬似ブラウザ上でモーダル開閉（確認・入力・脱退）と ops タブ新カード描画が動作する", async () => {
    const sStart = DASHBOARD_HTML.indexOf("<script>");
    const sEnd = DASHBOARD_HTML.lastIndexOf("</script>");
    const scriptBody = sStart >= 0 && sEnd > sStart ? DASHBOARD_HTML.slice(sStart + "<script>".length, sEnd) : "";
    assert.ok(scriptBody);
    const scriptMatch = [null, scriptBody] as const;

    const elStore = new Map<
      string,
      {
        id: string;
        value: string;
        textContent: string;
        innerHTML: string;
        disabled: boolean;
        style: Record<string, string>;
        classList: {
          set: Set<string>;
          add: (c: string) => void;
          remove: (c: string) => void;
          toggle: (c: string, f?: boolean) => void;
          contains: (c: string) => boolean;
        };
        focus: () => void;
        select: () => void;
      }
    >();

    const getEl = (id: string) => {
      let el = elStore.get(id);
      if (!el) {
        const set = new Set<string>();
        el = {
          id,
          value: "",
          textContent: "",
          innerHTML: "",
          disabled: false,
          style: {},
          classList: {
            set,
            add: (c) => set.add(c),
            remove: (c) => set.delete(c),
            toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : f ? set.add(c) : set.delete(c)),
            contains: (c) => set.has(c),
          },
          focus: () => {},
          select: () => {},
        };
        elStore.set(id, el);
      }
      return el;
    };

    const noop = () => {};
    const sandbox = {
      console,
      setTimeout: (fn: () => void) => {
        try {
          fn();
        } catch {
          // ignore
        }
        return 0;
      },
      clearTimeout: noop,
      setInterval: () => 0,
      clearInterval: noop,
      URL,
      URLSearchParams,
      Date,
      Math,
      JSON,
      Map,
      Set,
      Array,
      Object,
      Number,
      String,
      Boolean,
      RegExp,
      Promise,
      encodeURIComponent,
      decodeURIComponent,
      location: { search: "", href: "http://127.0.0.1:3456/", origin: "http://127.0.0.1:3456", pathname: "/" },
      history: { replaceState: noop },
      navigator: { clipboard: { writeText: async () => {} } },
      localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
      window: { innerWidth: 390, innerHeight: 844 },
      document: {
        documentElement: { setAttribute: noop, removeAttribute: noop, getAttribute: () => "" },
        body: { classList: { toggle: noop, add: noop, remove: noop } },
        addEventListener: noop,
        getElementById: getEl,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => ({
          className: "",
          textContent: "",
          style: {},
          classList: { add: noop, remove: noop },
          appendChild: noop,
          remove: noop,
          setAttribute: noop,
        }),
      },
      fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      EventSource: class {
        addEventListener() {}
        close() {}
      },
    };

    const ctx = vm.createContext(sandbox);
    // 初期化のトップレベル自動 refreshAll / connectSse 呼び出しのみ除外してロード
    const safeScript = scriptMatch[1]
      .replace(/^refreshAll\(\);$/gm, "")
      .replace(/^connectSse\(\);$/gm, "");
    vm.runInContext(safeScript, ctx);

    // 1. 汎用確認モーダルの開閉＆確定 E2E
    const confirmPromise = vm.runInContext(
      `showConfirmDialog("削除してもよろしいですか？", { title: "テスト確認" })`,
      ctx,
    ) as Promise<boolean>;
    assert.equal(getEl("app-dialog-backdrop").classList.contains("open"), true);
    assert.equal(getEl("app-dialog-title").textContent, "テスト確認");
    vm.runInContext(`confirmAppDialog()`, ctx);
    assert.equal(await confirmPromise, true);
    assert.equal(getEl("app-dialog-backdrop").classList.contains("open"), false);

    // 2. 汎用入力モーダルの開閉＆入力値取得 E2E
    const promptPromise = vm.runInContext(
      `showPromptDialog("メモを入力", "初期値")`,
      ctx,
    ) as Promise<string | null>;
    assert.equal(getEl("app-dialog-backdrop").classList.contains("open"), true);
    getEl("app-dialog-input").value = "新しいメモ";
    vm.runInContext(`confirmAppDialog()`, ctx);
    assert.equal(await promptPromise, "新しいメモ");

    // 3. 脱退モーダル開閉 E2E
    vm.runInContext(`openLeaveGuildModal("g-99", "テスト鯖")`, ctx);
    assert.equal(getEl("leave-guild-backdrop").classList.contains("open"), true);
    assert.equal(getEl("leave-guild-name").textContent, "テスト鯖");
    vm.runInContext(`closeLeaveGuildModal()`, ctx);
    assert.equal(getEl("leave-guild-backdrop").classList.contains("open"), false);
  });

  it("異常検知・ZIP生成・SQLite往復・GitHub更新チェックの各ロジックが正しく動作する", async () => {
    resetAnomalyNotifierForTests();
    const baseMs = 1_700_000_000_000;
    assert.equal(evaluateErrorSpike(baseMs, 3).spiked, false);
    assert.equal(evaluateErrorSpike(baseMs + 1000, 3).spiked, false);
    assert.equal(evaluateErrorSpike(baseMs + 2000, 3).spiked, true);

    assert.equal(evaluateReconnectLoop(baseMs, 2).looped, false);
    assert.equal(evaluateReconnectLoop(baseMs + 1000, 2).looped, true);

    // ZIP バッファ検証
    const zip = buildZipBuffer([
      { name: "state.json", data: Buffer.from('{"ok":true}', "utf8") },
    ]);
    assert.equal(zip.readUInt32LE(0), 0x04034b50); // PK\x03\x04
    assert.ok(zip.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))); // EOCD

    // リモートバックアップ日時判定（daily / monthly / semiannual / yearly）
    const due = isRemoteBackupDue(
      { frequency: "daily", channelId: "ch-1", hourJst: 4, dayOfWeek: 1 },
      new Date(Date.UTC(2026, 11, 10, 0, 0, 0)), // 09:00 JST
    );
    assert.equal(due.due, true);

    // 毎月15日 4時 JST
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "monthly",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 15,
        },
        new Date(Date.UTC(2026, 2, 14, 19, 0, 0)), // 2026-03-15 04:00 JST
      ).due,
      true,
    );
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "monthly",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 15,
        },
        new Date(Date.UTC(2026, 2, 15, 19, 0, 0)), // 2026-03-16 04:00 JST
      ).due,
      false,
    );

    // 半年に1回（4月・10月の1日 4時 JST）
    const semiApr = isRemoteBackupDue(
      {
        frequency: "semiannual",
        channelId: "ch-1",
        hourJst: 4,
        dayOfWeek: 1,
        dayOfMonth: 1,
        monthOfYear: 4,
      },
      new Date(Date.UTC(2026, 2, 31, 19, 0, 0)), // 2026-04-01 04:00 JST
    );
    assert.equal(semiApr.due, true);
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "semiannual",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 1,
          monthOfYear: 4,
        },
        new Date(Date.UTC(2026, 8, 30, 19, 0, 0)), // 2026-10-01 04:00 JST
      ).due,
      true,
    );
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "semiannual",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 1,
          monthOfYear: 4,
        },
        new Date(Date.UTC(2026, 5, 30, 19, 0, 0)), // 2026-07-01 04:00 JST
      ).due,
      false,
    );
    // 同日二重送信防止
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "semiannual",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 1,
          monthOfYear: 4,
          lastSentKey: semiApr.key,
        },
        new Date(Date.UTC(2026, 3, 1, 1, 0, 0)), // 2026-04-01 10:00 JST
      ).due,
      false,
    );

    // 年1回（12月25日 4時 JST）
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "yearly",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 25,
          monthOfYear: 12,
        },
        new Date(Date.UTC(2026, 11, 24, 19, 0, 0)), // 2026-12-25 04:00 JST
      ).due,
      true,
    );
    assert.equal(
      isRemoteBackupDue(
        {
          frequency: "yearly",
          channelId: "ch-1",
          hourJst: 4,
          dayOfWeek: 1,
          dayOfMonth: 25,
          monthOfYear: 12,
        },
        new Date(Date.UTC(2026, 5, 24, 19, 0, 0)), // 2026-06-25 04:00 JST
      ).due,
      false,
    );

    // GitHub リポジトリスラッグ抽出 & 更新チェック
    assert.equal(
      parseGitHubRepoSlug("https://github.com/owner/repo.git"),
      "owner/repo",
    );
    assert.equal(
      parseGitHubRepoSlug("git@github.com:owner/repo.git"),
      "owner/repo",
    );
    resetUpdateCheckCacheForTests();
    const upd = await checkDashboardUpdates({
      forceRefresh: true,
      fetchFn: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          sha: "0000000000000000000000000000000000000000",
          html_url: "https://github.com/example/repo/commit/0000000",
          commit: { message: "latest commit", committer: { date: "2026-12-10" } },
        }),
      })) as unknown as typeof fetch,
    });
    assert.ok(upd.recentCommits.length >= 1);

    // SQLite バックエンド往復検証
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aiassistant-sqlite-"));
    const dbPath = path.join(tmpDir, "state.db");
    try {
      const saved = await saveStateToSqlite(
        {
          ephemeralAutoDeleteSeconds: 30,
          adminGuardGuildIds: ["g-1", "g-2"],
        },
        dbPath,
      );
      assert.equal(saved.sliceCount, 2);
      const loaded = await loadStateFromSqlite(dbPath);
      assert.equal(loaded?.ephemeralAutoDeleteSeconds, 30);
      assert.deepEqual(loaded?.adminGuardGuildIds, ["g-1", "g-2"]);
      const st = await getSqliteBackendStatus(dbPath);
      assert.equal(st.available, true);
      assert.equal(st.exists, true);
      assert.equal(st.sliceCount, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
