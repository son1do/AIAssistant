import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { birthdayCommand } from "../src/commands/birthday.js";
import {
  buildBirthdayCelebrateEmbed,
  daysUntilBirthday,
  finalizeBirthdayCelebration,
  isBirthdayToday,
  isValidBirthdayDate,
  shouldCelebrateBirthday,
} from "../src/discord/birthdayManager.js";
import {
  getGuildBirthdayConfig,
  getGuildBirthdays,
  removeGuildBirthday,
  removeGuildBirthdayConfig,
  setGuildBirthday,
  setGuildBirthdayConfig,
} from "../src/state.js";

describe("birthdayManager", () => {
  it("有効・無効な月日とうるう年を含む当日判定・残り日数計算が正しく動く", () => {
    assert.equal(isValidBirthdayDate(1, 31), true);
    assert.equal(isValidBirthdayDate(2, 29), true);
    assert.equal(isValidBirthdayDate(2, 30), false);
    assert.equal(isValidBirthdayDate(4, 31), false);
    assert.equal(isValidBirthdayDate(13, 1), false);

    // 通常日
    assert.equal(
      isBirthdayToday({ month: 12, day: 7 }, new Date(2026, 11, 7)),
      true,
    );
    assert.equal(
      isBirthdayToday({ month: 12, day: 8 }, new Date(2026, 11, 7)),
      false,
    );

    // 2/29 生まれ：平年（2026）は 2/28 にお祝い、うるう年（2028）は 2/29
    assert.equal(
      isBirthdayToday({ month: 2, day: 29 }, new Date(2026, 1, 28)),
      true,
    );
    assert.equal(
      isBirthdayToday({ month: 2, day: 29 }, new Date(2028, 1, 28)),
      false,
    );
    assert.equal(
      isBirthdayToday({ month: 2, day: 29 }, new Date(2028, 1, 29)),
      true,
    );

    // 残り日数
    assert.equal(
      daysUntilBirthday({ month: 12, day: 7 }, new Date(2026, 11, 7)),
      0,
    );
    assert.equal(
      daysUntilBirthday({ month: 12, day: 10 }, new Date(2026, 11, 7)),
      3,
    );
    // 年跨ぎ（12/31 -> 1/2 は 2 日後）
    assert.equal(
      daysUntilBirthday({ month: 1, day: 2 }, new Date(2026, 11, 31)),
      2,
    );
  });

  it("お祝い Embed 構築と誕生日・サーバー設定の永続化が正しく動く", () => {
    const guildId = `__test_bday_guild_${Date.now()}__`;
    const userId = "u-bday-1";
    const entry = {
      userId,
      userName: "太郎",
      month: 5,
      day: 12,
      note: "ラーメンが好き",
      updatedAt: Date.now(),
    };

    const embed = buildBirthdayCelebrateEmbed(
      entry,
      "太郎さん、お誕生日おめでとうございます！",
    ).toJSON();
    assert.match(embed.title ?? "", /太郎/);
    assert.match(embed.description ?? "", /おめでとうございます/);

    try {
      setGuildBirthday(guildId, entry);
      setGuildBirthdayConfig({
        guildId,
        channelId: "ch-bday-1",
        hour: 9,
        updatedAt: Date.now(),
      });

      assert.equal(getGuildBirthdays(guildId).length, 1);
      assert.equal(getGuildBirthdayConfig(guildId)?.hour, 9);

      assert.equal(removeGuildBirthday(guildId, userId), true);
      assert.equal(getGuildBirthdays(guildId).length, 0);
      assert.equal(removeGuildBirthdayConfig(guildId), true);
      assert.equal(getGuildBirthdayConfig(guildId), undefined);
    } finally {
      removeGuildBirthday(guildId, userId);
      removeGuildBirthdayConfig(guildId);
    }
  });

  it("/birthday set / remove で他メンバー(user)やカスタム名(name)の誕生日を登録・削除できる", async () => {
    const json = birthdayCommand.data.toJSON() as {
      options?: Array<{ name: string; options?: Array<{ name: string }> }>;
    };
    const setSub = json.options?.find((o) => o.name === "set");
    const rmSub = json.options?.find((o) => o.name === "remove");
    assert.ok(setSub?.options?.some((o) => o.name === "user"));
    assert.ok(setSub?.options?.some((o) => o.name === "name"));
    assert.ok(rmSub?.options?.some((o) => o.name === "user"));
    assert.ok(rmSub?.options?.some((o) => o.name === "name"));

    const guildId = `__test_bday_other_${Date.now()}__`;
    const otherUserId = "123456789012345678";
    const replies: string[] = [];

    const makeInteraction = (params: {
      sub: "set" | "remove";
      month?: number;
      day?: number;
      user?: { id: string; username: string; displayName?: string } | null;
      name?: string | null;
      note?: string | null;
    }) =>
      ({
        guildId,
        guild: {
          members: {
            cache: new Map(),
            fetch: async () => null,
          },
        },
        user: { id: "999999999999999999", username: "caller", displayName: "Caller" },
        member: { displayName: "Caller" },
        options: {
          getSubcommand: () => params.sub,
          getInteger: (k: string) => (k === "month" ? params.month : params.day),
          getUser: () => params.user ?? null,
          getString: (k: string) => (k === "name" ? (params.name ?? null) : (params.note ?? null)),
        },
        reply: async (arg: { content?: string }) => {
          replies.push(arg.content ?? "");
        },
      }) as unknown as Parameters<typeof birthdayCommand.execute>[0];

    try {
      // 1) 別メンバー(user)を指定して登録
      await birthdayCommand.execute(
        makeInteraction({
          sub: "set",
          month: 8,
          day: 20,
          user: { id: otherUserId, username: "bob", displayName: "ボブ" },
          note: "カレー好き",
        }),
      );
      const list1 = getGuildBirthdays(guildId);
      assert.equal(list1.length, 1);
      assert.equal(list1[0]?.userId, otherUserId);
      assert.equal(list1[0]?.userName, "ボブ");

      // 2) Discord外の誰か(name)を指定して登録
      await birthdayCommand.execute(
        makeInteraction({
          sub: "set",
          month: 3,
          day: 9,
          name: "初音ミク",
        }),
      );
      const list2 = getGuildBirthdays(guildId);
      assert.equal(list2.length, 2);
      assert.ok(list2.some((e) => e.userId === "custom:初音ミク" && e.userName === "初音ミク"));

      // 3) 別メンバー・カスタム名それぞれ削除
      await birthdayCommand.execute(
        makeInteraction({
          sub: "remove",
          user: { id: otherUserId, username: "bob", displayName: "ボブ" },
        }),
      );
      await birthdayCommand.execute(
        makeInteraction({ sub: "remove", name: "初音ミク" }),
      );
      assert.equal(getGuildBirthdays(guildId).length, 0);
      assert.ok(replies.some((r) => r.includes("ボブ")));
      assert.ok(replies.some((r) => r.includes("初音ミク")));
    } finally {
      removeGuildBirthday(guildId, otherUserId);
      removeGuildBirthday(guildId, "custom:初音ミク");
    }
  });

  it("1回きり(once)と毎年(yearly)のお祝い判定・自動削除および /birthday set repeat オプションが正しく動く", async () => {
    const json = birthdayCommand.data.toJSON() as {
      options?: Array<{
        name: string;
        options?: Array<{ name: string; choices?: Array<{ value: string }> }>;
      }>;
    };
    const setSub = json.options?.find((o) => o.name === "set");
    const repeatOpt = setSub?.options?.find((o) => o.name === "repeat");
    assert.ok(repeatOpt);
    assert.deepEqual(
      repeatOpt.choices?.map((c) => c.value),
      ["yearly", "once"],
    );

    const today = new Date(2026, 11, 9); // 2026-12-09
    const nextYear = new Date(2027, 11, 9); // 2027-12-09

    // 毎年設定：今年は未祝いなら true、2026年お祝い後は 2026 は false・2027 は true
    assert.equal(
      shouldCelebrateBirthday({ month: 12, day: 9, repeat: "yearly" }, today),
      true,
    );
    assert.equal(
      shouldCelebrateBirthday(
        { month: 12, day: 9, repeat: "yearly", lastCelebratedYear: 2026 },
        today,
      ),
      false,
    );
    assert.equal(
      shouldCelebrateBirthday(
        { month: 12, day: 9, repeat: "yearly", lastCelebratedYear: 2026 },
        nextYear,
      ),
      true,
    );

    // 1回きり設定：未祝いなら true、一度祝ったら翌年以降も false
    assert.equal(
      shouldCelebrateBirthday({ month: 12, day: 9, repeat: "once" }, today),
      true,
    );
    assert.equal(
      shouldCelebrateBirthday(
        { month: 12, day: 9, repeat: "once", lastCelebratedYear: 2026 },
        nextYear,
      ),
      false,
    );

    // finalizeBirthdayCelebration: once は自動削除、yearly は lastCelebratedYear を更新して残る
    const guildId = `__test_bday_repeat_${Date.now()}__`;
    const onceEntry = {
      userId: "custom:ゲスト",
      userName: "ゲスト",
      month: 12,
      day: 9,
      repeat: "once" as const,
      updatedAt: Date.now(),
    };
    const yearlyEntry = {
      userId: "999999999999999999",
      userName: "花子",
      month: 12,
      day: 9,
      repeat: "yearly" as const,
      updatedAt: Date.now(),
    };

    try {
      setGuildBirthday(guildId, onceEntry);
      setGuildBirthday(guildId, yearlyEntry);

      assert.equal(finalizeBirthdayCelebration(guildId, onceEntry, 2026), "removed");
      assert.equal(finalizeBirthdayCelebration(guildId, yearlyEntry, 2026), "updated");

      const remaining = getGuildBirthdays(guildId);
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0]?.userId, yearlyEntry.userId);
      assert.equal(remaining[0]?.lastCelebratedYear, 2026);

      // /birthday set で repeat: "once" を登録できること
      const replies: string[] = [];
      const interaction = {
        guildId,
        guild: { members: { cache: new Map(), fetch: async () => null } },
        user: { id: "u-self", username: "self", displayName: "自分" },
        member: { displayName: "自分" },
        options: {
          getSubcommand: () => "set",
          getInteger: (k: string) => (k === "month" ? 1 : 15),
          getUser: () => null,
          getString: (k: string) => {
            if (k === "name") return "期間限定キャラ";
            if (k === "repeat") return "once";
            return null;
          },
        },
        reply: async (payload: { content?: string }) => {
          if (payload.content) replies.push(payload.content);
        },
      };
      await birthdayCommand.execute(interaction as never);
      const saved = getGuildBirthdays(guildId).find(
        (e) => e.userId === "custom:期間限定キャラ",
      );
      assert.equal(saved?.repeat, "once");
      assert.match(replies[0] ?? "", /1回きり/);
    } finally {
      removeGuildBirthday(guildId, onceEntry.userId);
      removeGuildBirthday(guildId, yearlyEntry.userId);
      removeGuildBirthday(guildId, "custom:期間限定キャラ");
    }
  });

  it("/birthday channel で既存時刻・ロールを維持したまま投稿チャンネルを変更でき、/birthday config も省略項目を維持する", async () => {
    const json = birthdayCommand.data.toJSON() as {
      options?: Array<{
        name: string;
        options?: Array<{ name: string; required?: boolean }>;
      }>;
    };
    const channelSub = json.options?.find((o) => o.name === "channel");
    assert.ok(channelSub);
    assert.equal(channelSub.options?.find((o) => o.name === "channel")?.required, true);

    const guildId = `__test_bday_ch_${Date.now()}__`;
    const replies: string[] = [];
    const makeAdminInteraction = (opts: {
      sub: "config" | "channel";
      channelId?: string | null;
      hour?: number | null;
      roleId?: string | null;
      clearRole?: boolean | null;
    }) => ({
      guildId,
      guild: {},
      channel: { id: "ch-fallback" },
      memberPermissions: { has: () => true },
      options: {
        getSubcommand: () => opts.sub,
        getChannel: () => (opts.channelId ? { id: opts.channelId } : null),
        getInteger: () => opts.hour ?? null,
        getRole: () => (opts.roleId ? { id: opts.roleId } : null),
        getBoolean: () => opts.clearRole ?? null,
      },
      reply: async (payload: { content?: string }) => {
        if (payload.content) replies.push(payload.content);
      },
    });

    try {
      // 1. 初期設定（ch-old, 9時, role-1）
      await birthdayCommand.execute(
        makeAdminInteraction({
          sub: "config",
          channelId: "ch-old",
          hour: 9,
          roleId: "role-1",
        }) as never,
      );
      let cfg = getGuildBirthdayConfig(guildId);
      assert.equal(cfg?.channelId, "ch-old");
      assert.equal(cfg?.hour, 9);
      assert.equal(cfg?.mentionRoleId, "role-1");

      // 2. /birthday channel で ch-new へ変更 → hour=9 と role-1 が維持される
      await birthdayCommand.execute(
        makeAdminInteraction({
          sub: "channel",
          channelId: "ch-new",
        }) as never,
      );
      cfg = getGuildBirthdayConfig(guildId);
      assert.equal(cfg?.channelId, "ch-new");
      assert.equal(cfg?.hour, 9);
      assert.equal(cfg?.mentionRoleId, "role-1");
      assert.match(replies[1] ?? "", /<#ch-old> → <#ch-new>/);

      // 3. /birthday config で channel のみ変更しても既存 hour / role は維持される
      await birthdayCommand.execute(
        makeAdminInteraction({
          sub: "config",
          channelId: "ch-third",
        }) as never,
      );
      cfg = getGuildBirthdayConfig(guildId);
      assert.equal(cfg?.channelId, "ch-third");
      assert.equal(cfg?.hour, 9);
      assert.equal(cfg?.mentionRoleId, "role-1");

      // 4. clear_role: true でロールのみ解除できる
      await birthdayCommand.execute(
        makeAdminInteraction({
          sub: "config",
          clearRole: true,
        }) as never,
      );
      cfg = getGuildBirthdayConfig(guildId);
      assert.equal(cfg?.channelId, "ch-third");
      assert.equal(cfg?.hour, 9);
      assert.equal(cfg?.mentionRoleId, undefined);
    } finally {
      removeGuildBirthdayConfig(guildId);
    }
  });
});
