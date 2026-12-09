import {
  type ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  addGuildKeywordTrigger,
  DEFAULT_TRIGGER_COOLDOWN_SEC,
} from "../discord/keywordTrigger.js";
import {
  type GuildTriggerMatchMode,
  getGuildKeywordTriggers,
  removeGuildKeywordTrigger,
  upsertGuildKeywordTrigger,
} from "../state.js";
import type { SlashCommand } from "./index.js";

const MATCH_MODE_LABELS: Record<GuildTriggerMatchMode, string> = {
  contains: "部分一致",
  exact: "完全一致",
  startsWith: "前方一致",
};

export const triggerCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("trigger")
    .setDescription(
      "キーワード自動リアクション・自動応答トリガー（「おはよう」「草」等に自動反応）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("add")
        .setDescription("新しいキーワードトリガーを追加します（要管理権限）")
        .addStringOption((opt) =>
          opt
            .setName("keyword")
            .setDescription("反応するワード（例: おはよう / 草 / お疲れ）")
            .setMaxLength(60)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("reaction")
            .setDescription(
              "自動リアクション絵文字（例: ☀️ / 🌿 / <:kusa:...>）",
            )
            .setMaxLength(80)
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("reply")
            .setDescription(
              "自動返信する一言（{user} で発言者名を展開・最大 300 文字）",
            )
            .setMaxLength(300)
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt
            .setName("match")
            .setDescription("一致条件（省略時は部分一致）")
            .addChoices(
              {
                name: "部分一致（メッセージに含まれれば反応）",
                value: "contains",
              },
              { name: "完全一致（そのワード単体のときのみ）", value: "exact" },
              {
                name: "前方一致（先頭が一致したときのみ）",
                value: "startsWith",
              },
            )
            .setRequired(false),
        )
        .addIntegerOption((opt) =>
          opt
            .setName("cooldown")
            .setDescription(
              `連打防止クールダウン秒数（0〜3600・省略時は ${DEFAULT_TRIGGER_COOLDOWN_SEC} 秒）`,
            )
            .setMinValue(0)
            .setMaxValue(3600)
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription(
          "このサーバーに登録されているキーワードトリガー一覧を表示します",
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("toggle")
        .setDescription(
          "指定 ID のトリガーを ON / OFF 切替します（要管理権限）",
        )
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("トリガー ID（/trigger list で確認）")
            .setMaxLength(16)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("指定 ID のトリガーを削除します（要管理権限）")
        .addStringOption((opt) =>
          opt
            .setName("id")
            .setDescription("トリガー ID（/trigger list で確認）")
            .setMaxLength(16)
            .setRequired(true),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "⚠️ `/trigger` はサーバー内のチャンネルで使用してください。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const hasAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    );

    if (sub === "list") {
      const list = getGuildKeywordTriggers(interaction.guildId);
      if (list.length === 0) {
        await interaction.reply({
          content:
            "📭 このサーバーにはまだキーワードトリガーがありません。`/trigger add` で登録できます！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const lines = list.slice(0, 25).map((t) => {
        const statusIcon = t.enabled ? "🟢" : "⏸️";
        const parts: string[] = [];
        if (t.reaction) parts.push(`リアクション: ${t.reaction}`);
        if (t.reply) {
          const preview =
            t.reply.length > 36 ? `${t.reply.slice(0, 36)}…` : t.reply;
          parts.push(`返信: 「${preview}」`);
        }
        return `${statusIcon} \`${t.id}\` **「${t.keyword}」** (${MATCH_MODE_LABELS[t.matchMode]} / CD:${t.cooldownSec}秒 / 発動${t.hitCount}回)\n　└ ${parts.join(" / ")}`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`⚡ キーワード自動反応トリガー一覧 (${list.length}件)`)
        .setDescription(lines.join("\n"))
        .setFooter({
          text: "ON/OFF: /trigger toggle ・ 削除: /trigger remove",
        });

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!hasAdmin) {
      await interaction.reply({
        content:
          "🔐 トリガーの追加・変更・削除にはサーバー管理権限が必要です。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "add") {
      const keyword = interaction.options.getString("keyword", true);
      const reaction = interaction.options.getString("reaction") ?? undefined;
      const reply = interaction.options.getString("reply") ?? undefined;
      const matchMode = (interaction.options.getString("match") ??
        "contains") as GuildTriggerMatchMode;
      const cooldown = interaction.options.getInteger("cooldown") ?? undefined;
      const actorName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;

      const res = addGuildKeywordTrigger({
        guildId: interaction.guildId,
        keyword,
        matchMode,
        reaction,
        reply,
        cooldownSec: cooldown,
        createdBy: actorName,
      });

      if (!res.ok) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const t = res.entry;
      await interaction.reply({
        content: [
          `✅ キーワードトリガーを登録しました！（ID: \`${t.id}\`）`,
          `• ワード: **「${t.keyword}」**（${MATCH_MODE_LABELS[t.matchMode]}）`,
          t.reaction ? `• 自動リアクション: ${t.reaction}` : "",
          t.reply ? `• 自動返信: ${t.reply}` : "",
          `• クールダウン: ${t.cooldownSec} 秒`,
        ]
          .filter(Boolean)
          .join("\n"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const id = interaction.options.getString("id", true).trim();

    if (sub === "toggle") {
      const target = getGuildKeywordTriggers(interaction.guildId).find(
        (t) => t.id === id,
      );
      if (!target) {
        await interaction.reply({
          content: `⚠️ トリガー ID \`${id}\` が見つかりませんでした。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const next = { ...target, enabled: !target.enabled };
      upsertGuildKeywordTrigger(next);
      await interaction.reply({
        content: next.enabled
          ? `🟢 トリガー \`${next.id}\`（「${next.keyword}」）を **ON（有効）** にしました。`
          : `⏸️ トリガー \`${next.id}\`（「${next.keyword}」）を **OFF（一時停止）** にしました。`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // remove
    const deleted = removeGuildKeywordTrigger(interaction.guildId, id);
    await interaction.reply({
      content: deleted
        ? `🗑️ トリガー ID \`${id}\` を削除しました。`
        : `⚠️ トリガー ID \`${id}\` が見つかりませんでした。`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
