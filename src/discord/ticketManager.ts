import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  type Guild,
  MessageFlags,
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  SectionBuilder,
  type TextChannel,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import {
  getGuildAuditLogConfig,
  getGuildTicketConfig,
  incrementGuildTicketCounter,
} from "../state.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

export const TICKET_OPEN_BUTTON_ID = "ticket_open";
export const TICKET_CLOSE_BUTTON_PREFIX = "ticket_close_";
export const TICKET_CREATE_MODAL_ID = "ticket_modal_create";

export function buildTicketThreadName(
  ticketNumber: number,
  subject: string,
): string {
  const num = String(ticketNumber).padStart(4, "0");
  const safeSubject = subject
    .trim()
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, "-")
    .slice(0, 70);
  return `🎫-${num}-${safeSubject || "ticket"}`.slice(0, 100);
}

export interface TranscriptLineInput {
  timestampIso: string;
  authorTag: string;
  content: string;
  attachmentUrls?: string[];
}

export function formatTicketTranscript(
  threadName: string,
  closedByTag: string,
  lines: TranscriptLineInput[],
): string {
  const header = [
    `=== Ticket Transcript: ${threadName} ===`,
    `Closed By: ${closedByTag}`,
    `Closed At: ${new Date().toISOString()}`,
    `Messages: ${lines.length}`,
    "=".repeat(44),
    "",
  ];

  const body = lines.map((line) => {
    const att =
      line.attachmentUrls && line.attachmentUrls.length > 0
        ? ` [Attachments: ${line.attachmentUrls.join(", ")}]`
        : "";
    return `[${line.timestampIso}] ${line.authorTag}: ${line.content || "(添付/Embedのみ)"}${att}`;
  });

  return [...header, ...body].join("\n");
}

export function buildTicketPanelEmbed(
  title: string,
  description?: string,
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x4285f4)
    .setTitle(`🎫 ${title}`)
    .setDescription(
      description?.trim() ||
        "運営への問い合わせ・相談・目安箱はこちらから送信できます。\n下のボタンを押すと、**本人と管理者だけが見える専用プライベートスレッド**が自動作成されます。",
    )
    .setFooter({ text: "問い合わせ・目安箱チケット (/ticket)" });
}

export function buildTicketPanelComponents(): ActionRowBuilder<ButtonBuilder>[] {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(TICKET_OPEN_BUTTON_ID)
        .setLabel("🎫 問い合わせ・目安箱を開く")
        .setStyle(ButtonStyle.Primary),
    ),
  ];
}

/**
 * Components V2 による問い合わせチケットパネル（重複ゼロ・右横アクセサリボタン1つ）
 */
export function buildTicketPanelV2Payload(
  title: string,
  description?: string,
  guild?: Pick<Guild, "emojis"> | null,
) {
  const emojis = resolveGuildUiEmojis(guild);
  const desc =
    description?.trim() ||
    "運営への問い合わせ・相談・目安箱はこちらから送信できます。\n右のボタンを押すと、**本人と管理者だけが見える専用プライベートスレッド**が自動作成されます。";

  const container = new ContainerBuilder()
    .setAccentColor(0x4285f4)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(`### 🎫 ${title}\n${desc}`),
        )
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(TICKET_OPEN_BUTTON_ID)
            .setLabel("問い合わせを開く")
            .setEmoji(emojis.quick)
            .setStyle(ButtonStyle.Primary),
        ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# 問い合わせ・目安箱チケット (/ticket)",
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export function buildTicketCloseComponents(
  creatorId: string,
  disabled = false,
): ActionRowBuilder<ButtonBuilder>[] {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${TICKET_CLOSE_BUTTON_PREFIX}${creatorId}`)
        .setLabel("🔒 解決済み・チケットを閉じる（ログ保存＆アーカイブ）")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(disabled),
    ),
  ];
}

export async function handleTicketButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (interaction.customId === TICKET_OPEN_BUTTON_ID) {
    if (!interaction.guild || !interaction.inGuild()) {
      await interaction.reply({
        content: "このボタンはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const modal = new ModalBuilder()
      .setCustomId(TICKET_CREATE_MODAL_ID)
      .setTitle("🎫 問い合わせ・目安箱の作成")
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("ticket_subject")
            .setLabel("件名（ひとことで）")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(80)
            .setPlaceholder("例: ロールについての相談 / トラブル報告")
            .setRequired(true),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("ticket_detail")
            .setLabel("詳細・相談内容")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(1000)
            .setPlaceholder(
              "具体的な内容をご記入ください（本人と管理者のみ閲覧できます）",
            )
            .setRequired(true),
        ),
      );

    await interaction.showModal(modal);
    return true;
  }

  if (!interaction.customId.startsWith(TICKET_CLOSE_BUTTON_PREFIX)) {
    return false;
  }

  if (!interaction.guild || !interaction.channel?.isThread()) {
    await interaction.reply({
      content: "このボタンはチケットスレッド内でのみ使用できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const creatorId = interaction.customId.slice(
    TICKET_CLOSE_BUTTON_PREFIX.length,
  );
  const cfg = getGuildTicketConfig(interaction.guild.id);
  const isCreator = interaction.user.id === creatorId;
  const isAdmin =
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageThreads) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const hasSupportRole =
    Boolean(cfg?.supportRoleId) &&
    interaction.member !== null &&
    "roles" in interaction.member &&
    "cache" in interaction.member.roles &&
    interaction.member.roles.cache.has(cfg!.supportRoleId!);

  if (!isCreator && !isAdmin && !hasSupportRole) {
    await interaction.reply({
      content:
        "チケットを閉じられるのは作成者本人・担当ロール・管理者のみです。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.deferReply();
  const thread = interaction.channel;

  try {
    // スレッド内の直近メッセージ（最大100件）を時系列順でログ化
    const fetched = await thread.messages.fetch({ limit: 100 });
    const ordered = [...fetched.values()].sort(
      (a, b) => a.createdTimestamp - b.createdTimestamp,
    );
    const transcript = formatTicketTranscript(
      thread.name,
      interaction.user.tag,
      ordered.map((m) => ({
        timestampIso: new Date(m.createdTimestamp).toISOString(),
        authorTag: m.author.tag,
        content: m.content,
        attachmentUrls:
          m.attachments.size > 0
            ? [...m.attachments.values()].map((a) => a.url)
            : undefined,
      })),
    );

    const fileName = `${thread.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "ticket"}_log.txt`;
    const fileAttachment = new AttachmentBuilder(
      Buffer.from(transcript, "utf8"),
      { name: fileName },
    );

    // ログ保存先チャンネル（/ticket 設定 → 未指定なら /audit チャンネル）へ送信
    const targetLogChannelId =
      cfg?.logChannelId ??
      getGuildAuditLogConfig(interaction.guild.id)?.logChannelId;
    let savedLogNotice = "";
    if (targetLogChannelId) {
      try {
        const logCh =
          await interaction.client.channels.fetch(targetLogChannelId);
        if (logCh && logCh.isTextBased() && "send" in logCh) {
          const logEmbed = new EmbedBuilder()
            .setColor(0x5f6368)
            .setTitle(`🔒 チケット解決ログ：${thread.name}`)
            .addFields(
              { name: "作成者", value: `<@${creatorId}>`, inline: true },
              {
                name: "クローズ実行者",
                value: `<@${interaction.user.id}>`,
                inline: true,
              },
              {
                name: "メッセージ数",
                value: `${ordered.length} 件`,
                inline: true,
              },
            )
            .setTimestamp();

          await logCh.send({
            embeds: [logEmbed],
            files: [
              new AttachmentBuilder(Buffer.from(transcript, "utf8"), {
                name: fileName,
              }),
            ],
            allowedMentions: { parse: [] },
          });
          savedLogNotice = `\n📁 会話ログを <#${targetLogChannelId}> へ保存しました。`;
        }
      } catch (logErr) {
        console.error("[Ticket] ログチャンネル送信エラー:", logErr);
      }
    }

    // クローズボタンを無効化
    await interaction.message
      .edit({ components: buildTicketCloseComponents(creatorId, true) })
      .catch(() => {});

    await interaction.editReply({
      content: `🔒 <@${interaction.user.id}> によってチケットがクローズされました。このスレッドはロック＆アーカイブされます。${savedLogNotice}`,
      files: [fileAttachment],
    });

    await thread
      .setLocked(true, `Ticket closed by ${interaction.user.tag}`)
      .catch(() => {});
    await thread
      .setArchived(true, `Ticket closed by ${interaction.user.tag}`)
      .catch(() => {});
  } catch (error) {
    console.error("[Ticket] クローズ処理エラー:", error);
    await interaction.editReply(
      "⚠️ チケットのクローズ処理中にエラーが発生しました。Bot の「スレッドの管理」権限を確認してください。",
    );
  }

  return true;
}

export async function handleTicketModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== TICKET_CREATE_MODAL_ID) {
    return false;
  }

  if (!interaction.guild || !interaction.channel) {
    await interaction.reply({
      content: "この操作はサーバー内のテキストチャンネルでのみ実行できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (interaction.channel.type !== ChannelType.GuildText) {
    await interaction.reply({
      content: "チケットは通常のテキストチャンネルから作成してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const subject = interaction.fields.getTextInputValue("ticket_subject").trim();
  const detail = interaction.fields.getTextInputValue("ticket_detail").trim();
  const ticketNumber = incrementGuildTicketCounter(interaction.guild.id);
  const threadName = buildTicketThreadName(ticketNumber, subject);
  const cfg = getGuildTicketConfig(interaction.guild.id);

  try {
    const textChannel = interaction.channel as TextChannel;
    const thread = await textChannel.threads.create({
      name: threadName,
      type: ChannelType.PrivateThread,
      invitable: false,
      reason: `Ticket #${ticketNumber} created by ${interaction.user.tag}`,
    });

    await thread.members.add(interaction.user.id).catch(() => {});

    const welcomeEmbed = new EmbedBuilder()
      .setColor(0x4285f4)
      .setTitle(
        `🎫 チケット #${String(ticketNumber).padStart(4, "0")}：${subject}`,
      )
      .setDescription(detail)
      .addFields(
        {
          name: "作成者",
          value: `<@${interaction.user.id}> (${interaction.user.tag})`,
          inline: true,
        },
        {
          name: "担当ロール",
          value: cfg?.supportRoleId
            ? `<@&${cfg.supportRoleId}>`
            : "サーバー管理者",
          inline: true,
        },
      )
      .setFooter({
        text: "解決したら下のボタンでログ保存＆アーカイブできます",
      })
      .setTimestamp();

    const mentionLine = cfg?.supportRoleId
      ? `<@${interaction.user.id}> <@&${cfg.supportRoleId}>`
      : `<@${interaction.user.id}>`;

    await thread.send({
      content: `${mentionLine} 専用チケットを作成しました。こちらでやり取りしてください。`,
      embeds: [welcomeEmbed],
      components: buildTicketCloseComponents(interaction.user.id, false),
    });

    await interaction.editReply(
      `✅ 専用チケットスレッドを作成しました！ → <#${thread.id}>`,
    );
  } catch (error) {
    console.error("[Ticket] プライベートスレッド作成エラー:", error);
    await interaction.editReply(
      "⚠️ プライベートスレッドの作成に失敗しました。Bot に「プライベートスレッドの作成（Create Private Threads）」および「スレッドの管理（Manage Threads）」権限があるか確認してください。",
    );
  }

  return true;
}
