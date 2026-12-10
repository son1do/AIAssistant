import crypto from "node:crypto";
import {
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  applyRecruitAction,
  buildRecruitV2Payload,
  createRecruitEntry,
  getRecruitRemainingSlots,
  RECRUIT_MAX_NEED,
  RECRUIT_MIN_NEED,
  resolveRecruitButtonEmojis,
} from "../discord/recruitManager.js";
import {
  findGuildRecruitTemplateByName,
  getGuildRecruit,
  getGuildRecruitsByGuild,
  getGuildRecruitTemplates,
  removeGuildRecruitTemplate,
  upsertGuildRecruit,
  upsertGuildRecruitTemplate,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const recruitCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("recruit")
    .setDescription(
      "ゲーム・作業募集パネルを作成（参加・補欠・キャンセル＆満員時に自動メンション通知）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription(
          "「Apex @2」「雑談VC @3」のような募集カードを作成します",
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription(
              "募集タイトル（例: Apex カジュアル / 雑談VC / もくもく作業）",
            )
            .setMaxLength(80)
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("need")
            .setDescription(
              `あと何人募集するか（@N・${RECRUIT_MIN_NEED}〜${RECRUIT_MAX_NEED}人）`,
            )
            .setMinValue(RECRUIT_MIN_NEED)
            .setMaxValue(RECRUIT_MAX_NEED)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("note")
            .setDescription("メモ・開始時刻・VC案内など（任意・最大200文字）")
            .setMaxLength(200)
            .setRequired(false),
        )
        .addRoleOption((opt) =>
          opt
            .setName("mention")
            .setDescription("募集開始時にメンションするロール（任意）")
            .setRequired(false),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("include_host")
            .setDescription("自分を参加メンバーに含める（省略時: ON）")
            .setRequired(false),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("auto_vc")
            .setDescription("満員時に専用 TempVC を自動作成する（省略時: OFF）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("quick")
        .setDescription("保存済みテンプレートからワンタップで募集を作成します")
        .addStringOption((opt) =>
          opt
            .setName("template")
            .setDescription("テンプレート名（/recruit template-list で確認）")
            .setMaxLength(40)
            .setRequired(true),
        )
        .addRoleOption((opt) =>
          opt
            .setName("mention")
            .setDescription("募集開始時にメンションするロール（任意）")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("template-save")
        .setDescription("よく遊ぶゲーム・作業構成を募集テンプレートとして保存します")
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("テンプレート呼び出し名（例: apex / valo / work）")
            .setMaxLength(40)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("title")
            .setDescription("募集タイトル（例: Apex カジュアル）")
            .setMaxLength(80)
            .setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("need")
            .setDescription(`あと何人募集するか（${RECRUIT_MIN_NEED}〜${RECRUIT_MAX_NEED}）`)
            .setMinValue(RECRUIT_MIN_NEED)
            .setMaxValue(RECRUIT_MAX_NEED)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("note")
            .setDescription("メモ・VC案内など（任意）")
            .setMaxLength(200)
            .setRequired(false),
        )
        .addBooleanOption((opt) =>
          opt
            .setName("auto_vc")
            .setDescription("満員時に専用 TempVC を自動作成する")
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("template-list")
        .setDescription("保存済みの募集テンプレート一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("template-delete")
        .setDescription("保存済みの募集テンプレートを削除します")
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("削除するテンプレート名または ID")
            .setMaxLength(40)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("このサーバーで現在募集中のパネル一覧を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("close")
        .setDescription("募集を締め切ります（ID省略時は自分の最新募集を〆切）")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("募集 ID（省略時は自分が作成した最新の募集）")
            .setMaxLength(16)
            .setRequired(false),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "⚠️ `/recruit` はサーバー内のチャンネルで使用してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "create") {
      const title = interaction.options.getString("title", true).trim();
      const need = interaction.options.getInteger("need", true);
      const note = interaction.options.getString("note") ?? undefined;
      const mentionRole = interaction.options.getRole("mention");
      const includeHost =
        interaction.options.getBoolean("include_host") ?? true;
      const autoCreateVc = interaction.options.getBoolean("auto_vc") ?? false;
      const hostName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;

      const entry = createRecruitEntry({
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        title,
        need,
        note,
        hostId: interaction.user.id,
        hostName,
        includeHost,
        autoCreateVc,
      });

      const mentionText = mentionRole
        ? `${mentionRole.toString()} 📢 **${entry.title} @${getRecruitRemainingSlots(entry)}** の募集が開始されました！`
        : undefined;
      const emojis = resolveRecruitButtonEmojis(interaction.guild);
      const payload = buildRecruitV2Payload(entry, {
        tab: "members",
        mentionText,
        emojis,
      });

      await interaction.reply({
        flags: payload.flags,
        components: payload.components,
      });

      const sent = await interaction.fetchReply().catch(() => null);
      if (sent) {
        upsertGuildRecruit({
          ...entry,
          messageId: sent.id,
        });
      }
      return;
    }

    if (sub === "quick") {
      const tplName = interaction.options.getString("template", true).trim();
      const tpl = findGuildRecruitTemplateByName(interaction.guildId, tplName);
      if (!tpl) {
        await interaction.reply({
          content: `⚠️ テンプレート「${tplName}」が見つかりません。\`/recruit template-list\` で一覧を確認してください。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const mentionRole = interaction.options.getRole("mention");
      const hostName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;
      const entry = createRecruitEntry({
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        title: tpl.title,
        need: tpl.need,
        note: tpl.note,
        hostId: interaction.user.id,
        hostName,
        includeHost: true,
        autoCreateVc: tpl.autoCreateVc,
      });
      const mentionText = mentionRole
        ? `${mentionRole.toString()} 📢 **${entry.title} @${getRecruitRemainingSlots(entry)}** の募集が開始されました！`
        : undefined;
      const emojis = resolveRecruitButtonEmojis(interaction.guild);
      const payload = buildRecruitV2Payload(entry, {
        tab: "members",
        mentionText,
        emojis,
      });
      await interaction.reply({
        flags: payload.flags,
        components: payload.components,
      });
      const sent = await interaction.fetchReply().catch(() => null);
      if (sent) {
        upsertGuildRecruit({ ...entry, messageId: sent.id });
      }
      return;
    }

    if (sub === "template-save") {
      const name = interaction.options.getString("name", true).trim();
      const title = interaction.options.getString("title", true).trim();
      const need = interaction.options.getInteger("need", true);
      const note = interaction.options.getString("note") ?? undefined;
      const autoCreateVc = interaction.options.getBoolean("auto_vc") ?? false;
      const existing = findGuildRecruitTemplateByName(
        interaction.guildId,
        name,
      );
      const id = existing?.id ?? `rtpl_${crypto.randomBytes(4).toString("hex")}`;
      upsertGuildRecruitTemplate({
        id,
        guildId: interaction.guildId,
        name: name.slice(0, 40),
        title: title.slice(0, 80),
        need,
        note: note?.trim() ? note.trim().slice(0, 200) : undefined,
        autoCreateVc,
        createdAt: Date.now(),
      });
      await interaction.reply({
        content: `✅ 募集テンプレート **「${name}」** を保存しました！（\`${title} @${need}\`${autoCreateVc ? " / 🔊 満員時自動VC" : ""}）\n次回は \`/recruit quick template:${name}\` でワンタップ募集できます。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "template-list") {
      const list = getGuildRecruitTemplates(interaction.guildId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "📭 保存済みの募集テンプレートはありません。`/recruit template-save` で登録できます。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const lines = list.map(
        (t) =>
          `• **${t.name}** — ${t.title} (@${t.need})${t.autoCreateVc ? " 🔊自動VC" : ""}${t.note ? ` / ${t.note}` : ""}`,
      );
      await interaction.reply({
        content: `📋 **保存済み募集テンプレート (${list.length}件)**\n${lines.join("\n")}\n\n-# \`/recruit quick template:<名前>\` で即座に募集を作成できます。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "template-delete") {
      const name = interaction.options.getString("name", true).trim();
      const removed = removeGuildRecruitTemplate(interaction.guildId, name);
      await interaction.reply({
        content: removed
          ? `🗑️ テンプレート「${name}」を削除しました。`
          : `⚠️ テンプレート「${name}」は見つかりませんでした。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "list") {
      const openList = getGuildRecruitsByGuild(interaction.guildId).filter(
        (r) => !r.closed,
      );
      if (openList.length === 0) {
        await interaction.reply({
          content:
            "📭 現在募集中のパネルはありません。`/recruit create` で新しい募集を作成できます！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = openList.slice(0, 15).map((r) => {
        const rem = getRecruitRemainingSlots(r);
        const tag = rem === 0 ? "✅ 満員" : `📢 @${rem}`;
        const link = r.messageId
          ? ` — [パネルへ移動](https://discord.com/channels/${r.guildId}/${r.channelId}/${r.messageId})`
          : "";
        return `• \`${r.id}\` **${r.title}** 【${tag}】 (${r.members.length}/${r.slots}人 / 補欠${r.waitlist.length}人 / 主催: ${r.hostName})${link}`;
      });

      await interaction.reply({
        content: `🎮 **現在募集中のパネル（${openList.length}件）**\n${lines.join("\n")}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // close
    const idArg = interaction.options.getString("id")?.trim();
    const target = idArg
      ? getGuildRecruit(idArg)
      : getGuildRecruitsByGuild(interaction.guildId).find(
          (r) => !r.closed && r.hostId === interaction.user.id,
        );

    if (!target || target.guildId !== interaction.guildId) {
      await interaction.reply({
        content: idArg
          ? `⚠️ 募集 ID \`${idArg}\` が見つかりませんでした。`
          : "⚠️ 締め切る対象の募集中パネルが見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const isAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    );
    const outcome = applyRecruitAction(target, "close", interaction.user.id, {
      isAdmin,
    });
    if (!outcome.ok || !outcome.entry) {
      await interaction.reply({
        content: outcome.ephemeralNotice,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const updated = outcome.entry;
    if (updated.messageId) {
      try {
        const ch = await interaction.client.channels.fetch(updated.channelId);
        if (ch?.isTextBased() && "messages" in ch) {
          const msg = await ch.messages.fetch(updated.messageId);
          const emojis = resolveRecruitButtonEmojis(interaction.guild);
          const payload = buildRecruitV2Payload(updated, {
            tab: "members",
            emojis,
          });
          await msg.edit({
            components: payload.components,
          });
        }
      } catch {
        // 元メッセージが削除済みでも状態更新は成功
      }
    }

    await interaction.reply({
      content: outcome.ephemeralNotice,
      flags: MessageFlags.Ephemeral,
    });
  },
};
