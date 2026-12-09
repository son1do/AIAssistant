import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  type Guild,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
  TextDisplayBuilder,
} from "discord.js";
import { getGuildSuggestion, upsertGuildSuggestion } from "../state.js";
import type {
  GuildSuggestionEntry,
  GuildSuggestStatus,
} from "../state/types.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

export const SUGGEST_BUTTON_PREFIX = "suggest:";
export const SUGGEST_SELECT_PREFIX = "suggest_select:";

export const SUGGEST_STATUS_META: Record<
  GuildSuggestStatus,
  { label: string; emoji: string; color: number }
> = {
  open: { label: "募集中", emoji: "💡", color: 0x5865f2 },
  reviewing: { label: "検討中", emoji: "🔎", color: 0xf1c40f },
  accepted: { label: "採用", emoji: "✅", color: 0x57f287 },
  declined: { label: "見送り", emoji: "❌", color: 0xed4245 },
};

export function toggleSuggestionVote(
  entry: GuildSuggestionEntry,
  userId: string,
  direction: "up" | "down",
): GuildSuggestionEntry {
  const upSet = new Set(entry.upvotes);
  const downSet = new Set(entry.downvotes);

  if (direction === "up") {
    if (upSet.has(userId)) {
      upSet.delete(userId);
    } else {
      upSet.add(userId);
      downSet.delete(userId);
    }
  } else {
    if (downSet.has(userId)) {
      downSet.delete(userId);
    } else {
      downSet.add(userId);
      upSet.delete(userId);
    }
  }

  return {
    ...entry,
    upvotes: [...upSet],
    downvotes: [...downSet],
  };
}

export function updateSuggestionStatus(
  entry: GuildSuggestionEntry,
  status: GuildSuggestStatus,
  reviewerName: string,
  now = Date.now(),
): GuildSuggestionEntry {
  return {
    ...entry,
    status,
    reviewedBy: reviewerName,
    reviewedAt: now,
  };
}

export function buildSuggestionEmbed(entry: GuildSuggestionEntry): EmbedBuilder {
  const meta = SUGGEST_STATUS_META[entry.status];
  const up = entry.upvotes.length;
  const down = entry.downvotes.length;
  const total = up + down;
  const score = up - down;
  const ratioText =
    total > 0 ? `（賛成率 ${Math.round((up / total) * 100)}%）` : "";
  const authorLabel = entry.anonymous
    ? "🕶️ 匿名メンバー"
    : `👤 ${entry.authorName}`;

  const fields = [
    {
      name: "📊 ステータス",
      value: `${meta.emoji} **${meta.label}**`,
      inline: true,
    },
    {
      name: "🗳️ 投票状況",
      value: `👍 **${up}** / 👎 **${down}**（スコア ${score >= 0 ? `+${score}` : score}）${ratioText}`,
      inline: true,
    },
    {
      name: "✍️ 投稿者",
      value: authorLabel,
      inline: true,
    },
  ];

  if ((entry.reviewedBy && entry.status !== "open") || entry.reviewNote) {
    const header =
      entry.reviewedBy && entry.status !== "open"
        ? `${meta.emoji} **${meta.label}**（更新: ${entry.reviewedBy}）`
        : `更新: ${entry.reviewedBy ?? "管理者"}`;
    const noteLine = entry.reviewNote ? `\n💬 ${entry.reviewNote}` : "";
    fields.push({
      name: "🛡️ 管理者判断・コメント",
      value: `${header}${noteLine}`.slice(0, 1024),
      inline: false,
    });
  }

  return new EmbedBuilder()
    .setColor(meta.color)
    .setTitle(`💡 提案 #${entry.number}: ${entry.title}`)
    .setDescription(entry.body.slice(0, 4000))
    .addFields(fields)
    .setFooter({
      text: "👍/👎 で投票・管理者は下のボタンで採用/検討中/見送りを更新できます",
    })
    .setTimestamp(entry.createdAt);
}

export function buildSuggestionComponents(
  entry: GuildSuggestionEntry,
): ActionRowBuilder<ButtonBuilder>[] {
  const voteRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${SUGGEST_BUTTON_PREFIX}up:${entry.id}`)
      .setLabel(`👍 賛成 (${entry.upvotes.length})`)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${SUGGEST_BUTTON_PREFIX}down:${entry.id}`)
      .setLabel(`👎 反対 (${entry.downvotes.length})`)
      .setStyle(ButtonStyle.Danger),
  );

  const adminRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${SUGGEST_BUTTON_PREFIX}status:accepted:${entry.id}`)
      .setLabel("✅ 採用")
      .setStyle(ButtonStyle.Success)
      .setDisabled(entry.status === "accepted"),
    new ButtonBuilder()
      .setCustomId(`${SUGGEST_BUTTON_PREFIX}status:reviewing:${entry.id}`)
      .setLabel("🔎 検討中")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(entry.status === "reviewing"),
    new ButtonBuilder()
      .setCustomId(`${SUGGEST_BUTTON_PREFIX}status:declined:${entry.id}`)
      .setLabel("❌ 見送り")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(entry.status === "declined"),
  );

  return [voteRow, adminRow];
}

/**
 * Components V2 による意見箱投票カード（賛成ボタン1つ＋反対ボタン1つ＋管理者セレクトメニューに集約、重複ゼロ）
 */
export function buildSuggestionV2Payload(
  entry: GuildSuggestionEntry,
  guild?: Pick<Guild, "emojis"> | null,
) {
  const meta = SUGGEST_STATUS_META[entry.status];
  const emojis = resolveGuildUiEmojis(guild);
  const up = entry.upvotes.length;
  const down = entry.downvotes.length;
  const score = up - down;
  const total = up + down;
  const ratioText =
    total > 0 ? `（賛成率 ${Math.round((up / total) * 100)}%）` : "";
  const authorLabel = entry.anonymous
    ? "🕶️ 匿名メンバー"
    : `👤 ${entry.authorName}`;

  const headerText = [
    `### 💡 提案 #${entry.number}: ${entry.title}`,
    entry.body.slice(0, 2500),
    `📊 **${meta.emoji} ${meta.label}** ・ 🗳️ 👍 **${up}** / 👎 **${down}**（スコア ${score >= 0 ? `+${score}` : score}）${ratioText} ・ ${authorLabel}`,
  ].join("\n\n");

  const container = new ContainerBuilder()
    .setAccentColor(meta.color)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText))
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(`${SUGGEST_BUTTON_PREFIX}up:${entry.id}`)
            .setLabel(`賛成 (${up})`)
            .setEmoji(emojis.ok)
            .setStyle(ButtonStyle.Success),
        ),
    );

  if ((entry.reviewedBy && entry.status !== "open") || entry.reviewNote) {
    const revHead =
      entry.reviewedBy && entry.status !== "open"
        ? `${meta.emoji} **${meta.label}**（更新: ${entry.reviewedBy}）`
        : `更新: ${entry.reviewedBy ?? "管理者"}`;
    const noteLine = entry.reviewNote ? `\n💬 ${entry.reviewNote}` : "";
    container
      .addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(true)
          .setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `**🛡️ 管理者判断・コメント**\n${revHead}${noteLine}`.slice(0, 1024),
        ),
      );
  }

  container
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${SUGGEST_BUTTON_PREFIX}down:${entry.id}`)
          .setLabel(`反対 (${down})`)
          .setEmoji(emojis.cancel)
          .setStyle(ButtonStyle.Danger),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${SUGGEST_SELECT_PREFIX}${entry.id}`)
          .setPlaceholder("🛡️ 管理者ステータス変更（採用 / 検討中 / 見送り）")
          .addOptions(
            {
              label: "採用にする",
              value: "accepted",
              emoji: "✅",
              default: entry.status === "accepted",
            },
            {
              label: "検討中にする",
              value: "reviewing",
              emoji: "🔎",
              default: entry.status === "reviewing",
            },
            {
              label: "見送りにする",
              value: "declined",
              emoji: "❌",
              default: entry.status === "declined",
            },
            {
              label: "募集中に戻す",
              value: "open",
              emoji: "💡",
              default: entry.status === "open",
            },
          ),
      ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# 提案 #${entry.number} ・ 賛成／反対ボタンで投票（管理者はメニューからステータス更新）`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function handleSuggestButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(SUGGEST_BUTTON_PREFIX)) return false;

  const rest = interaction.customId.slice(SUGGEST_BUTTON_PREFIX.length);
  const parts = rest.split(":");

  if (parts[0] === "up" || parts[0] === "down") {
    const suggestionId = parts.slice(1).join(":");
    const entry = getGuildSuggestion(suggestionId);
    if (!entry) {
      await interaction.reply({
        content: "⚠️ この提案データが見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const updated = toggleSuggestionVote(entry, interaction.user.id, parts[0]);
    upsertGuildSuggestion(updated);
    const payload = buildSuggestionV2Payload(updated, interaction.guild);
    await interaction.update({
      embeds: [],
      components: payload.components,
    });
    return true;
  }

  if (parts[0] === "status" && parts.length >= 3) {
    const nextStatus = parts[1] as GuildSuggestStatus;
    const suggestionId = parts.slice(2).join(":");

    const hasAdmin =
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!hasAdmin) {
      await interaction.reply({
        content:
          "🔐 提案のステータス更新（採用／検討中／見送り）はサーバー管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const entry = getGuildSuggestion(suggestionId);
    if (!entry) {
      await interaction.reply({
        content: "⚠️ この提案データが見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const reviewerName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;

    const updated = updateSuggestionStatus(entry, nextStatus, reviewerName);
    upsertGuildSuggestion(updated);
    const payload = buildSuggestionV2Payload(updated, interaction.guild);
    await interaction.update({
      embeds: [],
      components: payload.components,
    });
    return true;
  }

  return true;
}

export async function handleSuggestSelectMenu(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(SUGGEST_SELECT_PREFIX)) return false;
  const suggestionId = interaction.customId.slice(SUGGEST_SELECT_PREFIX.length);
  const nextStatus = interaction.values[0] as GuildSuggestStatus;

  const hasAdmin =
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
  if (!hasAdmin) {
    await interaction.reply({
      content:
        "🔐 提案のステータス更新（採用／検討中／見送り）はサーバー管理者のみ実行できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const entry = getGuildSuggestion(suggestionId);
  if (!entry) {
    await interaction.reply({
      content: "⚠️ この提案データが見つかりませんでした。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const reviewerName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  const updated = updateSuggestionStatus(entry, nextStatus, reviewerName);
  upsertGuildSuggestion(updated);
  const payload = buildSuggestionV2Payload(updated, interaction.guild);
  await interaction.update({
    embeds: [],
    components: payload.components,
  });
  return true;
}
