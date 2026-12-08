import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PermissionFlagsBits, type ChatInputCommandInteraction } from "discord.js";
import { geminiCommand } from "../src/commands/gemini.js";
import { formatErrorMessage } from "../src/discord/stream.js";
import { evaluateAndApplyBudgetAutoStop } from "../src/discord/usage.js";
import {
  GeminiApiDisabledError,
  assertGeminiBillingEnabled,
  generateWithRetry,
  streamWithRetry,
} from "../src/gemini/core.js";
import {
  clearUsageBudgetConfig,
  getGeminiBillingConfig,
  getUsageBudgetConfig,
  isGeminiBillingEnabled,
  recordGeminiUsage,
  setGeminiBillingConfig,
  setUsageBudgetConfig,
} from "../src/state.js";

function createMockInteraction(params: {
  subcommand: "on" | "off" | "status";
  reason?: string | null;
  isAdmin?: boolean;
}) {
  const replies: unknown[] = [];
  const interaction = {
    user: { id: "user-1", tag: "tester#0001" },
    guild: { ownerId: "owner-999" },
    client: { application: { owner: null } },
    memberPermissions: {
      has: (bit: bigint) =>
        Boolean(
          params.isAdmin &&
            (bit === PermissionFlagsBits.Administrator ||
              bit === PermissionFlagsBits.ManageGuild),
        ),
    },
    options: {
      getSubcommand: () => params.subcommand,
      getString: (name: string) =>
        name === "reason" ? (params.reason ?? null) : null,
    },
    reply: async (payload: unknown) => {
      replies.push(payload);
    },
  } as unknown as ChatInputCommandInteraction;

  return { interaction, replies };
}

describe("geminiBilling toggle", () => {
  it("無効化すると generateWithRetry / streamWithRetry が API 呼び出し前に GeminiApiDisabledError を投げる", async () => {
    const original = getGeminiBillingConfig();
    try {
      setGeminiBillingConfig({
        enabled: false,
        reason: "今月の予算上限のため一時停止",
        updatedAt: Date.now(),
        updatedBy: "tester",
      });

      assert.equal(isGeminiBillingEnabled(), false);
      assert.throws(() => assertGeminiBillingEnabled(), GeminiApiDisabledError);

      await assert.rejects(
        () =>
          generateWithRetry([{ role: "user", parts: [{ text: "hello" }] }], {
            label: "test",
          }),
        (err: unknown) =>
          err instanceof GeminiApiDisabledError &&
          err.reason === "今月の予算上限のため一時停止",
      );

      await assert.rejects(
        () =>
          streamWithRetry([{ role: "user", parts: [{ text: "hello" }] }], {
            label: "test-stream",
          }),
        (err: unknown) => err instanceof GeminiApiDisabledError,
      );

      const formattedWithReason = formatErrorMessage(
        new GeminiApiDisabledError("予算節約中"),
      );
      assert.match(formattedWithReason, /予算節約中/);
      assert.match(formattedWithReason, /\/gemini on/);

      const formattedNoReason = formatErrorMessage(
        new GeminiApiDisabledError(),
      );
      assert.match(formattedNoReason, /停止されています/);
      assert.doesNotMatch(formattedNoReason, /理由:/);
    } finally {
      setGeminiBillingConfig(original);
    }
  });

  it("/gemini コマンドで権限チェックおよび off / status / on の切替が正しく動作する", async () => {
    const json = geminiCommand.data.toJSON() as {
      name: string;
      options?: Array<{ name: string; options?: Array<{ name: string }> }>;
    };
    assert.equal(json.name, "gemini");
    assert.ok(json.options?.some((o) => o.name === "on"));
    const offSub = json.options?.find((o) => o.name === "off");
    assert.ok(offSub?.options?.some((o) => o.name === "reason"));
    assert.ok(json.options?.some((o) => o.name === "status"));

    const original = getGeminiBillingConfig();
    try {
      setGeminiBillingConfig({ enabled: true });

      // 権限なしユーザーは off を実行できない
      const nonAdmin = createMockInteraction({
        subcommand: "off",
        reason: "勝手な停止",
        isAdmin: false,
      });
      await geminiCommand.execute(nonAdmin.interaction);
      assert.equal(isGeminiBillingEnabled(), true);
      assert.match(
        JSON.stringify(nonAdmin.replies[0]),
        /管理者のみ実行できます/,
      );

      // 管理者が off を実行すると無効化される
      const adminOff = createMockInteraction({
        subcommand: "off",
        reason: "メンテナンス中",
        isAdmin: true,
      });
      await geminiCommand.execute(adminOff.interaction);
      assert.equal(isGeminiBillingEnabled(), false);
      assert.equal(getGeminiBillingConfig().reason, "メンテナンス中");
      assert.match(JSON.stringify(adminOff.replies[0]), /無効化しました/);

      // 誰でも status で現在の停止状態と理由を確認できる
      const statusCheck = createMockInteraction({
        subcommand: "status",
        isAdmin: false,
      });
      await geminiCommand.execute(statusCheck.interaction);
      assert.match(JSON.stringify(statusCheck.replies[0]), /停止中/);
      assert.match(JSON.stringify(statusCheck.replies[0]), /メンテナンス中/);

      // 管理者が on を実行すると再び有効化される
      const adminOn = createMockInteraction({
        subcommand: "on",
        isAdmin: true,
      });
      await geminiCommand.execute(adminOn.interaction);
      assert.equal(isGeminiBillingEnabled(), true);
      assert.equal(getGeminiBillingConfig().reason, undefined);
      assert.match(JSON.stringify(adminOn.replies[0]), /有効化しました/);
    } finally {
      setGeminiBillingConfig(original);
    }
  });

  it("autoStopOnBudget100 が有効かつ月間予算100%到達時に自動で Gemini API を停止する", () => {
    const originalBilling = getGeminiBillingConfig();
    const originalBudget = getUsageBudgetConfig();
    const testDate = new Date(2099, 5, 15); // 2099-06（他テストと衝突しない未来月）

    try {
      // 予算1円を設定し、2099-06 にコストが1円以上になる使用量を記録
      setUsageBudgetConfig(1);
      recordGeminiUsage(
        "gemini-pro",
        {
          promptTokenCount: 100_000,
          candidatesTokenCount: 100_000,
          totalTokenCount: 200_000,
        },
        "test-autostop",
        undefined,
        testDate,
      );

      // オートストップ OFF の場合は停止しない
      setGeminiBillingConfig({ enabled: true, autoStopOnBudget100: false });
      assert.equal(evaluateAndApplyBudgetAutoStop(testDate), null);
      assert.equal(isGeminiBillingEnabled(), true);

      // オートストップ ON の場合は自動で停止し、理由と更新者が記録される
      setGeminiBillingConfig({ enabled: true, autoStopOnBudget100: true });
      const res = evaluateAndApplyBudgetAutoStop(testDate);
      assert.ok(res?.triggered);
      assert.equal(isGeminiBillingEnabled(), false);
      assert.match(getGeminiBillingConfig().reason ?? "", /月間予算100%到達/);
      assert.equal(getGeminiBillingConfig().updatedBy, "AutoStop (Budget 100%)");
    } finally {
      setGeminiBillingConfig(originalBilling);
      if (originalBudget) {
        setUsageBudgetConfig(originalBudget.monthlyBudgetJpy);
      } else {
        clearUsageBudgetConfig();
      }
    }
  });
});
