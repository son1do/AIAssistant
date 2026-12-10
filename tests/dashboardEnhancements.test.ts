import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { MessageFlags } from "discord.js";
import { buildAnnouncementPayload } from "../src/discord/scheduledAnnouncements.js";
import {
  buildVapidAuthHeader,
  encryptWebPushPayload,
  resetAccessControlForTests,
  resetWebPushForTests,
  startDashboardServer,
} from "../src/web/dashboard.js";
import {
  parseTailscaleDnsName,
  parseTailscaleServeStatus,
} from "../src/web/dashboard/http.js";
import { DASHBOARD_HTML } from "../src/web/dashboardHtml.js";

describe("dashboard enhancements (modals, undo, readonly tokens, compare, v2 builder, web push)", () => {
  it("DASHBOARD_HTML が汎用確認モーダル・Undoトーストを含み、ネイティブ confirm/prompt を残さない", () => {
    assert.ok(DASHBOARD_HTML.includes('id="app-dialog-backdrop"'));
    assert.ok(DASHBOARD_HTML.includes("function showConfirmDialog("));
    assert.ok(DASHBOARD_HTML.includes("function showPromptDialog("));
    assert.ok(DASHBOARD_HTML.includes("toast-undo-btn"));
    assert.ok(!/\bconfirm\(/.test(DASHBOARD_HTML));
    assert.ok(!/\bprompt\(/.test(DASHBOARD_HTML));
    assert.equal(
      parseTailscaleDnsName(
        JSON.stringify({ Self: { DNSName: "my-box.tail1234.ts.net." } }),
      ),
      "my-box.tail1234.ts.net",
    );
    assert.deepEqual(
      parseTailscaleServeStatus(
        JSON.stringify({ AllowFunnel: { "my-box.tail1234.ts.net:443": true } }),
      ),
      { funnelActive: true, serveActive: true },
    );
  });

  it("buildAnnouncementPayload が Components V2 モードで IsComponentsV2 コンテナとリンクボタンを生成する", () => {
    const payload = buildAnnouncementPayload({
      content: "重要なお知らせ",
      embed: {
        mode: "v2",
        title: "アップデート案内",
        description: "新機能を追加しました",
        color: "#5865f2",
        footer: "運営チーム",
        buttons: [{ label: "詳細を見る", url: "https://example.com/news" }],
      },
    });
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);
    assert.equal(payload.components?.length, 1);
    const json = payload.components?.[0].toJSON() as {
      type: number;
      components?: unknown[];
    };
    assert.ok(Array.isArray(json.components));
    assert.ok((json.components?.length ?? 0) >= 3);
  });

  it("閲覧専用トークン・セッション管理・サーバー比較・V2投稿編集・Web Push APIが動作する", async () => {
    resetAccessControlForTests();
    resetWebPushForTests();
    const sentCalls: Array<{ channelId: string; title?: string }> = [];
    const editedCalls: Array<{
      channelId: string;
      messageId: string;
      title?: string;
    }> = [];

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "admin-secret-token",
      getClientStats: () => ({
        guilds: 2,
        pingMs: 28,
        botTag: "TestBot#0001",
        guildNames: { "g-1": "メイン鯖", "g-2": "サブ鯖" },
        permissionChecks: [
          { guildId: "g-1", guildName: "メイン鯖", missing: [] },
          { guildId: "g-2", guildName: "サブ鯖", missing: ["ManageRoles"] },
        ],
        textChannels: [
          { id: "ch-1", name: "general", guildId: "g-1", guildName: "メイン鯖" },
        ],
      }),
      onSendAnnouncement: async ({ channelId, embed }) => {
        sentCalls.push({ channelId, title: embed?.title });
        return { messageId: "msg-v2-100" };
      },
      onEditAnnouncement: async ({ channelId, messageId, embed }) => {
        editedCalls.push({ channelId, messageId, title: embed?.title });
      },
    });

    try {
      const adminHeaders = {
        Authorization: "Bearer admin-secret-token",
        "Content-Type": "application/json",
      };

      // 1. 閲覧専用トークン発行
      const issueRes = await fetch(`${running.url}/api/auth/readonly-tokens`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ label: "モデレーター閲覧", expiresInDays: 7 }),
      });
      assert.equal(issueRes.status, 200);
      const issued = (await issueRes.json()) as {
        ok: boolean;
        token: string;
        record: { id: string; label: string };
      };
      assert.equal(issued.ok, true);
      assert.ok(issued.token.startsWith("ro_"));

      // 閲覧専用トークンで GET は許可される
      const roOverviewRes = await fetch(`${running.url}/api/overview`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      });
      assert.equal(roOverviewRes.status, 200);
      const roOverview = (await roOverviewRes.json()) as {
        auth: { role: string };
        guildComparison: { guilds: Array<{ guildId: string }> };
      };
      assert.equal(roOverview.auth.role, "readonly");
      assert.equal(roOverview.guildComparison.guilds.length, 2);

      // 閲覧専用トークンで POST 変更は 403
      const roWriteRes = await fetch(`${running.url}/api/ops/presence`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${issued.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mode: "auto" }),
      });
      assert.equal(roWriteRes.status, 403);

      // 閲覧専用トークンで機密エクスポート / バックアップ DL も 403
      const roDlRes = await fetch(
        `${running.url}/api/ops/backup/download?file=state.json`,
        { headers: { Authorization: `Bearer ${issued.token}` } },
      );
      assert.equal(roDlRes.status, 403);

      // 同一ブラウザ想定: 管理者ログイン済み Cookie を持った状態で /?token=ro_... を開くと readonly Cookie へ上書きされる
      const roPageRes = await fetch(
        `${running.url}/?token=${encodeURIComponent(issued.token)}`,
        { headers: { Cookie: "dashboard_token=admin-secret-token; dashboard_sid=sess_ad_old" } },
      );
      assert.equal(roPageRes.status, 200);
      const roCookies = roPageRes.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
      assert.ok(roCookies.includes("dashboard_sid=sess_ro_"));
      const roCookieWrite = await fetch(`${running.url}/api/ops/presence`, {
        method: "POST",
        headers: { Cookie: roCookies, "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "auto" }),
      });
      assert.equal(roCookieWrite.status, 403);

      // トークン失効後は 401
      const revRes = await fetch(
        `${running.url}/api/auth/readonly-tokens/${encodeURIComponent(issued.record.id)}`,
        { method: "DELETE", headers: adminHeaders },
      );
      assert.equal(revRes.status, 200);
      const afterRev = await fetch(`${running.url}/api/overview`, {
        headers: { Authorization: `Bearer ${issued.token}` },
      });
      assert.equal(afterRev.status, 401);

      // 2. 複数サーバー比較専用エンドポイント
      const cmpRes = await fetch(`${running.url}/api/guilds/compare`, {
        headers: adminHeaders,
      });
      assert.equal(cmpRes.status, 200);
      const cmpData = (await cmpRes.json()) as {
        guilds: Array<{ guildId: string; missingPermissions: number }>;
      };
      const subGuild = cmpData.guilds.find((g) => g.guildId === "g-2");
      assert.equal(subGuild?.missingPermissions, 1);

      // 3. Components V2 即時投稿 → 投稿済みメッセージ事後編集
      const annRes = await fetch(`${running.url}/api/ops/announce`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          channelId: "ch-1",
          embed: {
            mode: "v2",
            title: "初回タイトル",
            description: "本文テスト",
            buttons: [{ label: "リンク", url: "https://example.com" }],
          },
        }),
      });
      assert.equal(annRes.status, 200);
      const annJson = (await annRes.json()) as {
        ok: boolean;
        messageId: string;
        postedId: string;
      };
      assert.equal(annJson.messageId, "msg-v2-100");
      assert.ok(annJson.postedId);
      assert.equal(sentCalls.length, 1);

      const editRes = await fetch(
        `${running.url}/api/ops/announcements/posted/${encodeURIComponent(annJson.postedId)}`,
        {
          method: "PATCH",
          headers: adminHeaders,
          body: JSON.stringify({
            embed: {
              mode: "v2",
              title: "編集後タイトル",
              description: "更新済み本文",
            },
          }),
        },
      );
      assert.equal(editRes.status, 200);
      assert.equal(editedCalls.length, 1);
      assert.equal(editedCalls[0].messageId, "msg-v2-100");
      assert.equal(editedCalls[0].title, "編集後タイトル");

      // 4. PWA Web Push 設定・購読・暗号化・SW 検証
      const swRes = await fetch(`${running.url}/sw.js`);
      assert.equal(swRes.status, 200);
      const swText = await swRes.text();
      assert.ok(swText.includes('addEventListener("push"'));
      assert.ok(swText.includes('addEventListener("notificationclick"'));

      const pushCfgRes = await fetch(`${running.url}/api/push/config`, {
        headers: adminHeaders,
      });
      assert.equal(pushCfgRes.status, 200);
      const pushCfg = (await pushCfgRes.json()) as {
        vapidPublicKey: string;
        subscriptionCount: number;
      };
      assert.ok(pushCfg.vapidPublicKey.length > 40);

      // 擬似 P-256 購読キーで登録・暗号化確認
      const clientEcdh = crypto.createECDH("prime256v1");
      clientEcdh.generateKeys();
      const p256dh = clientEcdh.getPublicKey().toString("base64url");
      const auth = crypto.randomBytes(16).toString("base64url");

      const subRes = await fetch(`${running.url}/api/push/subscribe`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          endpoint: "https://fcm.googleapis.com/fcm/send/test-sub-1",
          keys: { p256dh, auth },
        }),
      });
      assert.equal(subRes.status, 200);

      const encrypted = encryptWebPushPayload(
        Buffer.from(JSON.stringify({ title: "Test", body: "Hello" })),
        p256dh,
        auth,
      );
      assert.ok(encrypted.length > 86);

      const { privateKey } = crypto.generateKeyPairSync("ec", {
        namedCurve: "prime256v1",
      });
      const vapidHeader = buildVapidAuthHeader(
        "https://fcm.googleapis.com/fcm/send/test-sub-1",
        pushCfg.vapidPublicKey,
        privateKey.export({ format: "pem", type: "pkcs8" }) as string,
        "mailto:admin@localhost",
      );
      assert.ok(vapidHeader.startsWith("vapid t="));
      assert.ok(vapidHeader.includes(`, k=${pushCfg.vapidPublicKey}`));
    } finally {
      await running.close();
    }
  });
});
