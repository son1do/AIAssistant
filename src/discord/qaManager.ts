import crypto from "node:crypto";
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
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import {
  type GuildQaEntry,
  getGuildQaConfig,
  getGuildQaEntry,
  nextGuildQaNumber,
  upsertGuildQaEntry,
} from "../state.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

export const QA_BUTTON_PREFIX = "qa:";
export const QA_MODAL_PREFIX = "qa_modal:";

export function canAnswerQaEntry(
  entry: GuildQaEntry,
  userId: string,
  options?: { isAdmin?: boolean; defaultTargetId?: string },
): boolean {
  if (options?.isAdmin) return true;
  if (entry.targetUserId && entry.targetUserId === userId) return true;
  if (options?.defaultTargetId && options.defaultTargetId === userId) {
    return true;
  }
  return false;
}

export function createQaEntry(params: {
  guildId: string;
  channelId: string;
  question: string;
  targetUserId?: string;
  targetUserName?: string;
  now?: number;
}): GuildQaEntry {
  const num = nextGuildQaNumber(params.guildId, params.channelId);
  const entry: GuildQaEntry = {
    id: crypto.randomBytes(4).toString("hex"),
    number: num,
    guildId: params.guildId,
    channelId: params.channelId,
    question: params.question.trim().slice(0, 600),
    targetUserId: params.targetUserId,
    targetUserName: params.targetUserName,
    status: "open",
    createdAt: params.now ?? Date.now(),
  };
  upsertGuildQaEntry(entry);
  return entry;
}

export function answerQaEntry(
  entry: GuildQaEntry,
  answerText: string,
  answeredBy: string,
  now = Date.now(),
): GuildQaEntry {
  const updated: GuildQaEntry = {
    ...entry,
    status: "answered",
    answer: answerText.trim().slice(0, 1500),
    answeredBy,
    answeredAt: now,
  };
  upsertGuildQaEntry(updated);
  return updated;
}

export function dismissQaEntry(
  entry: GuildQaEntry,
  dismissedBy: string,
  now = Date.now(),
): GuildQaEntry {
  const updated: GuildQaEntry = {
    ...entry,
    status: "dismissed",
    answeredBy: dismissedBy,
    answeredAt: now,
  };
  upsertGuildQaEntry(updated);
  return updated;
}

export function buildQaPanelEmbed(params: {
  title?: string;
  description?: string;
  targetUserId?: string;
}): EmbedBuilder {
  const targetLine = params.targetUserId
    ? `\n🎯 回答担当: <@${params.targetUserId}>`
    : "";
  return new EmbedBuilder()
    .setColor(0xf472b6)
    .setTitle(params.title?.trim() || "🍡 匿名質問箱（マシュマロ）")
    .setDescription(
      (params.description?.trim() ||
        "聞きたいこと・相談・応援メッセージなどを **完全匿名** で送れます！\n下のボタンから送信すると、回答が付いたときに綺麗な Q&A カードとして公開されます。") +
        targetLine,
    )
    .setFooter({ text: "送信者の名前・IDは一切公開されません" });
}

export function buildQaPanelComponents(
  targetUserId?: string,
): ActionRowBuilder<ButtonBuilder>[] {
  const customId = targetUserId
    ? `${QA_BUTTON_PREFIX}ask:${targetUserId}`
    : `${QA_BUTTON_PREFIX}ask`;
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel("🍡 匿名で質問を送る")
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function buildQaQuestionEmbed(entry: GuildQaEntry): EmbedBuilder {
  const targetText = entry.targetUserId
    ? `<@${entry.targetUserId}> さん宛て`
    : "運営・回答者宛て";

  if (entry.status === "answered") {
    return new EmbedBuilder()
      .setColor(0xf472b6)
      .setTitle(`🍡 マシュマロ Q&A #${entry.number}`)
      .addFields(
        {
          name: "❓ 匿名の質問",
          value: `> ${entry.question.replace(/\n/g, "\n> ")}`,
        },
        {
          name: `💬 ${entry.answeredBy ?? "回答者"} の回答`,
          value: entry.answer || "（回答あり）",
        },
      )
      .setFooter({
        text: `匿名質問箱 #${entry.number} ・ 回答済み`,
      })
      .setTimestamp(entry.answeredAt ?? entry.createdAt);
  }

  if (entry.status === "dismissed") {
    return new EmbedBuilder()
      .setColor(0x6b7280)
      .setTitle(`🍡 匿名マシュマロ #${entry.number}（対応終了）`)
      .setDescription("この質問は非表示・対応終了とされました。")
      .setFooter({ text: `処理: ${entry.answeredBy ?? "管理者"}` })
      .setTimestamp(entry.answeredAt ?? entry.createdAt);
  }

  return new EmbedBuilder()
    .setColor(0xfbbf24)
    .setTitle(`🍡 新着マシュマロ #${entry.number}（回答待ち）`)
    .setDescription(
      [
        `🎯 **宛先**: ${targetText}`,
        "",
        `> ${entry.question.replace(/\n/g, "\n> ")}`,
      ].join("\n"),
    )
    .setFooter({
      text: `ID: ${entry.id} ・ 下のボタンから回答すると Q&A カードとして公開されます`,
    })
    .setTimestamp(entry.createdAt);
}

export function buildQaQuestionComponents(
  entry: GuildQaEntry,
): ActionRowBuilder<ButtonBuilder>[] {
  if (entry.status !== "open") return [];
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${QA_BUTTON_PREFIX}answer:${entry.id}`)
        .setLabel("✍️ 回答する")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`${QA_BUTTON_PREFIX}dismiss:${entry.id}`)
        .setLabel("🗑️ 非表示にする")
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

/**
 * Components V2 による匿名質問箱パネル（重複ゼロ・右横アクセサリボタン1つ）
 */
export function buildQaPanelV2Payload(
  params: {
    title?: string;
    description?: string;
    targetUserId?: string;
  },
  guild?: Pick<Guild, "emojis"> | null,
) {
  const emojis = resolveGuildUiEmojis(guild);
  const customId = params.targetUserId
    ? `${QA_BUTTON_PREFIX}ask:${params.targetUserId}`
    : `${QA_BUTTON_PREFIX}ask`;
  const lines = [
    `### ${params.title?.trim() || "🍡 匿名質問箱（マシュマロ）"}`,
    params.description?.trim() ||
      "聞きたいこと・相談・応援メッセージなどを **完全匿名** で送れます！\n回答が付くと綺麗な Q&A カードとして公開されます。",
    params.targetUserId ? `🎯 回答担当: <@${params.targetUserId}>` : "",
  ].filter(Boolean);

  const container = new ContainerBuilder()
    .setAccentColor(0xf472b6)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(lines.join("\n")),
        )
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(customId)
            .setLabel("匿名で質問を送る")
            .setEmoji(emojis.quick)
            .setStyle(ButtonStyle.Primary),
        ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# 送信者の名前・IDは一切公開されません",
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

/**
 * Components V2 による質問カード／回答済み Q&A 公開カード（重複ゼロ）
 */
export function buildQaQuestionV2Payload(
  entry: GuildQaEntry,
  options?: {
    mentionText?: string;
    guild?: Pick<Guild, "emojis"> | null;
  },
) {
  const emojis = resolveGuildUiEmojis(options?.guild);
  const targetText = entry.targetUserId
    ? `<@${entry.targetUserId}> さん宛て`
    : "運営・回答者宛て";

  let container: ContainerBuilder;
  if (entry.status === "answered") {
    container = new ContainerBuilder()
      .setAccentColor(0xf472b6)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          [
            `### 🍡 マシュマロ Q&A #${entry.number}`,
            `**❓ 匿名の質問**\n> ${entry.question.replace(/\n/g, "\n> ")}`,
          ].join("\n\n"),
        ),
      )
      .addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(true)
          .setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `**💬 ${entry.answeredBy ?? "回答者"} の回答**\n${entry.answer || "（回答あり）"}`,
        ),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `-# 匿名質問箱 #${entry.number} ・ 回答済み`,
        ),
      );
  } else if (entry.status === "dismissed") {
    container = new ContainerBuilder()
      .setAccentColor(0x6b7280)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `### 🍡 匿名マシュマロ #${entry.number}（対応終了）\nこの質問は非表示・対応終了とされました。\n-# 処理: ${entry.answeredBy ?? "管理者"}`,
        ),
      );
  } else {
    container = new ContainerBuilder()
      .setAccentColor(0xfbbf24)
      .addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
              [
                `### 🍡 新着マシュマロ #${entry.number}（回答待ち）`,
                `🎯 宛先: ${targetText}`,
                `> ${entry.question.replace(/\n/g, "\n> ")}`,
              ].join("\n"),
            ),
          )
          .setButtonAccessory(
            new ButtonBuilder()
              .setCustomId(`${QA_BUTTON_PREFIX}answer:${entry.id}`)
              .setLabel("回答する")
              .setEmoji(emojis.ok)
              .setStyle(ButtonStyle.Success),
          ),
      )
      .addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(true)
          .setSpacing(SeparatorSpacingSize.Small),
      )
      .addActionRowComponents(
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`${QA_BUTTON_PREFIX}dismiss:${entry.id}`)
            .setLabel("非表示にする")
            .setEmoji(emojis.cancel)
            .setStyle(ButtonStyle.Secondary),
        ),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `-# ID: \`${entry.id}\` ・ 回答すると Q&A カードとして公開されます`,
        ),
      );
  }

  const components: Array<TextDisplayBuilder | ContainerBuilder> = [];
  if (options?.mentionText && entry.status === "open") {
    components.push(new TextDisplayBuilder().setContent(options.mentionText));
  }
  components.push(container);

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components,
  };
}

export async function handleQaButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(QA_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const rest = interaction.customId.slice(QA_BUTTON_PREFIX.length);
  const parts = rest.split(":");
  const action = parts[0];

  if (action === "ask") {
    const targetUserId = parts[1] || "";
    const modal = new ModalBuilder()
      .setCustomId(
        targetUserId
          ? `${QA_MODAL_PREFIX}ask:${targetUserId}`
          : `${QA_MODAL_PREFIX}ask`,
      )
      .setTitle("🍡 匿名で質問を送る（マシュマロ）");
    const input = new TextInputBuilder()
      .setCustomId("qa_question")
      .setLabel("質問内容（完全匿名・最大 600 文字）")
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder("聞きたいことやメッセージを入力してください...")
      .setMaxLength(600)
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  const qaId = parts[1];
  if (!qaId) return false;
  const entry = getGuildQaEntry(qaId);
  if (!entry) {
    await interaction.reply({
      content: "⚠️ この質問データが見つかりませんでした。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const cfg = getGuildQaConfig(interaction.guildId);
  const isAdmin = Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
  );
  if (
    !canAnswerQaEntry(entry, interaction.user.id, {
      isAdmin,
      defaultTargetId: cfg?.defaultTargetId,
    })
  ) {
    await interaction.reply({
      content:
        "🔐 この質問に回答・操作できるのは宛先本人またはサーバー管理者のみです。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (entry.status !== "open") {
    await interaction.reply({
      content: "ℹ️ この質問はすでに処理済みです。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "answer") {
    const modal = new ModalBuilder()
      .setCustomId(`${QA_MODAL_PREFIX}answer:${entry.id}`)
      .setTitle(`✍️ マシュマロ #${entry.number} に回答`);
    const input = new TextInputBuilder()
      .setCustomId("qa_answer")
      .setLabel("回答内容（最大 1500 文字）")
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder("質問への回答を入力してください...")
      .setMaxLength(1500)
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (action === "dismiss") {
    const actorName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const updated = dismissQaEntry(entry, actorName);
    const payload = buildQaQuestionV2Payload(updated, {
      guild: interaction.guild,
    });
    await interaction.update({
      embeds: [],
      components: payload.components,
    });
    return true;
  }

  return false;
}

export async function handleQaModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(QA_MODAL_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const rest = interaction.customId.slice(QA_MODAL_PREFIX.length);
  const parts = rest.split(":");
  const action = parts[0];

  if (action === "ask") {
    const question = interaction.fields.getTextInputValue("qa_question").trim();
    if (!question) {
      await interaction.reply({
        content: "⚠️ 質問内容を入力してください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const cfg = getGuildQaConfig(interaction.guildId);
    const targetChannelId = cfg?.channelId ?? interaction.channelId ?? "";
    const targetUserId = parts[1] || cfg?.defaultTargetId;

    const entry = createQaEntry({
      guildId: interaction.guildId,
      channelId: targetChannelId,
      question,
      targetUserId,
    });

    const targetCh = targetChannelId
      ? await interaction.client.channels
          .fetch(targetChannelId)
          .catch(() => null)
      : interaction.channel;

    if (!targetCh?.isTextBased() || !("send" in targetCh)) {
      await interaction.reply({
        content:
          "⚠️ 質問の投稿先チャンネルが見つかりませんでした。`/qa setup` で設定してください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const payload = buildQaQuestionV2Payload(entry, {
      mentionText: entry.targetUserId
        ? `<@${entry.targetUserId}> 🍡 新しい匿名マシュマロが届きました！`
        : undefined,
      guild: interaction.guild,
    });
    const sent = await targetCh.send({
      flags: payload.flags,
      components: payload.components,
    });
    upsertGuildQaEntry({ ...entry, messageId: sent.id });

    await interaction.reply({
      content: `🍡 匿名マシュマロ **#${entry.number}** を送信しました！（送信者は一切公開されません）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "answer") {
    const qaId = parts[1];
    if (!qaId) return false;
    const entry = getGuildQaEntry(qaId);
    if (!entry) {
      await interaction.reply({
        content: "⚠️ この質問データが見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const answerText = interaction.fields.getTextInputValue("qa_answer").trim();
    if (!answerText) {
      await interaction.reply({
        content: "⚠️ 回答内容を入力してください。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const actorName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const updated = answerQaEntry(entry, answerText, actorName);

    if (updated.messageId) {
      try {
        const ch = await interaction.client.channels.fetch(updated.channelId);
        if (ch?.isTextBased() && "messages" in ch) {
          const msg = await ch.messages.fetch(updated.messageId);
          const payload = buildQaQuestionV2Payload(updated, {
            guild: interaction.guild,
          });
          await msg.edit({
            embeds: [],
            components: payload.components,
          });
        }
      } catch {
        // 元メッセージ編集に失敗した場合は新規投稿でフォールバック
      }
    }

    await interaction.reply({
      content: `✅ マシュマロ **#${updated.number}** に回答を公開しました！`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  return false;
}
