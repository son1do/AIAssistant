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
  PermissionFlagsBits,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from "discord.js";
import {
  getSchedulePoll,
  type ScheduleMark,
  type SchedulePollEntry,
  saveSchedulePoll,
} from "../state.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

const pollMessageIdMap = new Map<string, string>();

export function registerSchedulePollMessageId(
  pollId: string,
  messageId: string,
): void {
  pollMessageIdMap.set(pollId, messageId);
}

export function parseScheduleCandidates(raw: string): string[] {
  const items = raw
    .split(/[\r\n,、，;；|｜]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => s.slice(0, 50));
  return [...new Set(items)].slice(0, 10);
}

export function nextScheduleMark(
  current: ScheduleMark | undefined,
): ScheduleMark | undefined {
  if (!current) return "ok";
  if (current === "ok") return "maybe";
  if (current === "maybe") return "ng";
  return undefined;
}

export interface CandidateScore {
  index: number;
  label: string;
  okUsers: string[];
  maybeUsers: string[];
  ngUsers: string[];
  score: number;
  isAllOk: boolean;
  isBest: boolean;
}

export function evaluateScheduleCandidates(
  poll: SchedulePollEntry,
): CandidateScore[] {
  const respondents = Object.values(poll.responses);
  const respondentCount = respondents.length;

  const list: CandidateScore[] = poll.candidates.map((label, index) => {
    const key = String(index);
    const okUsers: string[] = [];
    const maybeUsers: string[] = [];
    const ngUsers: string[] = [];

    for (const r of respondents) {
      const mark = r.marks[key];
      if (mark === "ok") okUsers.push(r.name);
      else if (mark === "maybe") maybeUsers.push(r.name);
      else if (mark === "ng") ngUsers.push(r.name);
    }

    // 参加しやすさスコア: ○=+2, △=+1, ×=-3
    const score = okUsers.length * 2 + maybeUsers.length - ngUsers.length * 3;
    const isAllOk =
      respondentCount > 0 &&
      okUsers.length === respondentCount &&
      ngUsers.length === 0;

    return {
      index,
      label,
      okUsers,
      maybeUsers,
      ngUsers,
      score,
      isAllOk,
      isBest: false,
    };
  });

  if (respondentCount > 0) {
    const eligible = list.filter(
      (c) => c.okUsers.length + c.maybeUsers.length > 0,
    );
    if (eligible.length > 0) {
      const maxScore = Math.max(...eligible.map((c) => c.score));
      const maxOk = Math.max(
        ...eligible
          .filter((c) => c.score === maxScore)
          .map((c) => c.okUsers.length),
      );
      for (const c of eligible) {
        if (c.score === maxScore && c.okUsers.length === maxOk) {
          c.isBest = true;
        }
      }
    }
  }

  return list;
}

export function createSchedulePoll(options: {
  guildId?: string;
  channelId: string;
  creatorId: string;
  title: string;
  note?: string;
  candidates: string[];
}): SchedulePollEntry {
  const entry: SchedulePollEntry = {
    id: crypto.randomBytes(4).toString("hex"),
    guildId: options.guildId,
    channelId: options.channelId,
    creatorId: options.creatorId,
    title: options.title,
    note: options.note,
    candidates: options.candidates,
    responses: {},
    closed: false,
    createdAt: Date.now(),
  };
  saveSchedulePoll(entry);
  return entry;
}

export function buildSchedulePollEmbed(poll: SchedulePollEntry): EmbedBuilder {
  const scores = evaluateScheduleCandidates(poll);
  const respondents = Object.values(poll.responses);
  const bestList = scores.filter((s) => s.isBest);

  const summaryHeader =
    respondents.length === 0
      ? "まだ回答はありません。下の **「📝 出欠を入力・変更」** ボタンから ○△× を選んでください！"
      : bestList.length > 0
        ? bestList.some((b) => b.isAllOk)
          ? `✨ **全員 OK の最適日**: ${bestList.map((b) => `**${b.label}**`).join(" / ")}（回答者 ${respondents.length}人）`
          : `👑 **現在のおすすめ候補**: ${bestList.map((b) => `**${b.label}**`).join(" / ")}（回答者 ${respondents.length}人）`
        : `回答者: **${respondents.length}人**`;

  const descriptionLines = [
    poll.note ? `> ${poll.note}\n` : "",
    poll.closed ? "🏁 **この日程調整は締め切られました**\n" : "",
    summaryHeader,
  ].filter(Boolean);

  const embed = new EmbedBuilder()
    .setColor(
      poll.closed
        ? 0x9e9e9e
        : bestList.some((b) => b.isAllOk)
          ? 0x34a853
          : 0x4285f4,
    )
    .setTitle(`🗓️ 日程調整：${poll.title}`)
    .setDescription(descriptionLines.join("\n"))
    .setFooter({
      text: poll.closed
        ? `ID: ${poll.id}｜締切済み`
        : `ID: ${poll.id}｜ボタンでいつでも回答・変更できます`,
    })
    .setTimestamp(poll.createdAt);

  for (const s of scores) {
    const badge = s.isAllOk ? " ✨ 全員OK！" : s.isBest ? " 👑 おすすめ" : "";
    const detailParts: string[] = [];
    if (s.okUsers.length > 0) detailParts.push(`⭕ ${s.okUsers.join(", ")}`);
    if (s.maybeUsers.length > 0)
      detailParts.push(`🔺 ${s.maybeUsers.join(", ")}`);
    if (s.ngUsers.length > 0) detailParts.push(`❌ ${s.ngUsers.join(", ")}`);

    embed.addFields({
      name: `${s.index + 1}. ${s.label}${badge}`,
      value: [
        `⭕ **${s.okUsers.length}**　🔺 **${s.maybeUsers.length}**　❌ **${s.ngUsers.length}**`,
        detailParts.length > 0
          ? detailParts.join(" / ").slice(0, 900)
          : "_（回答なし）_",
      ].join("\n"),
    });
  }

  return embed;
}

export function buildSchedulePollComponents(
  poll: SchedulePollEntry,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`sched_open_${poll.id}`)
      .setLabel("出欠を入力・変更")
      .setEmoji("📝")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(poll.closed),
    new ButtonBuilder()
      .setCustomId(`sched_refresh_${poll.id}`)
      .setLabel("最新に更新")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`sched_close_${poll.id}`)
      .setLabel("締切・確定")
      .setEmoji("🏁")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(poll.closed),
  );
  return [row];
}

/**
 * Components V2 による日程調整カード（右上にメインの「出欠を入力・変更」、下部は重複なしの「更新」「締切」のみ）
 */
export function buildSchedulePollV2Payload(
  poll: SchedulePollEntry,
  guild?: Pick<Guild, "emojis"> | null,
) {
  const emojis = resolveGuildUiEmojis(guild);
  const scores = evaluateScheduleCandidates(poll);
  const respondents = Object.values(poll.responses);
  const bestList = scores.filter((s) => s.isBest);

  const summaryHeader =
    respondents.length === 0
      ? "まだ回答はありません。右の **「出欠を入力・変更」** ボタンから ○△× を選んでください！"
      : bestList.length > 0
        ? bestList.some((b) => b.isAllOk)
          ? `✨ **全員 OK の最適日**: ${bestList.map((b) => `**${b.label}**`).join(" / ")}（回答者 ${respondents.length}人）`
          : `👑 **現在のおすすめ候補**: ${bestList.map((b) => `**${b.label}**`).join(" / ")}（回答者 ${respondents.length}人）`
        : `回答者: **${respondents.length}人**`;

  const headerLines = [
    `### 🗓️ 日程調整：${poll.title}${poll.closed ? " 【🔒 締切】" : ""}`,
    poll.note ? `> ${poll.note}` : "",
    summaryHeader,
  ].filter(Boolean);

  const candidateLines = scores.map((s) => {
    const badge = s.isAllOk ? " ✨ 全員OK！" : s.isBest ? " 👑 おすすめ" : "";
    const detailParts: string[] = [];
    if (s.okUsers.length > 0) detailParts.push(`⭕ ${s.okUsers.join(", ")}`);
    if (s.maybeUsers.length > 0)
      detailParts.push(`🔺 ${s.maybeUsers.join(", ")}`);
    if (s.ngUsers.length > 0) detailParts.push(`❌ ${s.ngUsers.join(", ")}`);
    const voters =
      detailParts.length > 0
        ? `\n　${detailParts.join(" / ").slice(0, 260)}`
        : "";
    return `**${s.index + 1}. ${s.label}**${badge} — ⭕**${s.okUsers.length}** 🔺**${s.maybeUsers.length}** ❌**${s.ngUsers.length}**${voters}`;
  });

  const accentColor = poll.closed
    ? 0x6b7280
    : bestList.some((b) => b.isAllOk)
      ? 0x22c55e
      : 0x5865f2;

  const container = new ContainerBuilder()
    .setAccentColor(accentColor)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(headerLines.join("\n")),
        )
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(`sched_open_${poll.id}`)
            .setLabel(poll.closed ? "締切済" : "出欠を入力・変更")
            .setEmoji(poll.closed ? emojis.lock : emojis.quick)
            .setStyle(poll.closed ? ButtonStyle.Secondary : ButtonStyle.Primary)
            .setDisabled(poll.closed),
        ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        candidateLines.join("\n").slice(0, 3800) || "候補日なし",
      ),
    );

  // 下部操作行（右上の「出欠を入力・変更」と重複させない）
  const subBtns: ButtonBuilder[] = [
    new ButtonBuilder()
      .setCustomId(`sched_refresh_${poll.id}`)
      .setLabel("最新に更新")
      .setEmoji(emojis.wait)
      .setStyle(ButtonStyle.Secondary),
  ];
  if (!poll.closed) {
    subBtns.push(
      new ButtonBuilder()
        .setCustomId(`sched_close_${poll.id}`)
        .setLabel("締切・確定")
        .setEmoji(emojis.lock)
        .setStyle(ButtonStyle.Danger),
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
        ...subBtns,
      ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        poll.closed
          ? `-# ID: \`${poll.id}\` ・ 締切済み`
          : `-# ID: \`${poll.id}\` ・ 右上ボタンでいつでも回答・変更できます`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

function buildUserVotePanel(
  poll: SchedulePollEntry,
  userId: string,
): {
  content: string;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const marks = poll.responses[userId]?.marks ?? {};
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];

  for (let i = 0; i < poll.candidates.length; i += 5) {
    const slice = poll.candidates.slice(i, i + 5);
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (let j = 0; j < slice.length; j++) {
      const idx = i + j;
      const mark = marks[String(idx)];
      const emoji =
        mark === "ok"
          ? "⭕"
          : mark === "maybe"
            ? "🔺"
            : mark === "ng"
              ? "❌"
              : "⬜";
      const style =
        mark === "ok"
          ? ButtonStyle.Success
          : mark === "maybe"
            ? ButtonStyle.Primary
            : mark === "ng"
              ? ButtonStyle.Danger
              : ButtonStyle.Secondary;

      const label = `${idx + 1}. ${slice[j]}`.slice(0, 75);
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`sched_toggle_${poll.id}_${idx}`)
          .setLabel(label)
          .setEmoji(emoji)
          .setStyle(style),
      );
    }
    rows.push(row);
  }

  const lines = poll.candidates.map((c, idx) => {
    const m = marks[String(idx)];
    const tag =
      m === "ok"
        ? "⭕ OK"
        : m === "maybe"
          ? "🔺 調整可"
          : m === "ng"
            ? "❌ NG"
            : "⬜ 未回答";
    return `• **${idx + 1}. ${c}**: ${tag}`;
  });

  return {
    content: [
      `📝 **${poll.title}** の出欠入力パネル`,
      "各候補日ボタンを押すたびに **`⬜ 未回答 → ⭕ OK → 🔺 調整可 → ❌ NG`** と切り替わり、即座に集計へ反映されます！",
      "",
      ...lines,
    ].join("\n"),
    components: rows,
  };
}

async function syncMainPollMessage(
  interaction: ButtonInteraction,
  poll: SchedulePollEntry,
): Promise<void> {
  const messageId = pollMessageIdMap.get(poll.id);
  if (!messageId || !interaction.channel) return;
  try {
    const msg = await interaction.channel.messages.fetch(messageId);
    const payload = buildSchedulePollV2Payload(poll, interaction.guild);
    await msg.edit({
      embeds: [],
      components: payload.components,
    });
  } catch {
    // 取得・更新できない場合は「最新に更新」ボタンで反映可能
  }
}

export async function handleScheduleButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("sched_")) return false;

  const openMatch = /^sched_open_([a-f0-9]+)$/.exec(interaction.customId);
  if (openMatch) {
    const poll = getSchedulePoll(openMatch[1]);
    if (!poll) {
      await interaction.reply({
        content: "この日程調整は見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (poll.closed) {
      await interaction.reply({
        content: "この日程調整はすでに締め切られています。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    registerSchedulePollMessageId(poll.id, interaction.message.id);
    const panel = buildUserVotePanel(poll, interaction.user.id);
    await interaction.reply({
      ...panel,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const toggleMatch = /^sched_toggle_([a-f0-9]+)_(\d+)$/.exec(
    interaction.customId,
  );
  if (toggleMatch) {
    const pollId = toggleMatch[1];
    const idx = Number(toggleMatch[2]);
    const poll = getSchedulePoll(pollId);
    if (!poll || poll.closed || idx < 0 || idx >= poll.candidates.length) {
      await interaction.reply({
        content: "この日程調整は終了しているか無効です。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const userName = interaction.user.displayName || interaction.user.username;
    const currentResp = poll.responses[interaction.user.id] ?? {
      name: userName,
      marks: {},
    };
    currentResp.name = userName;

    const key = String(idx);
    const next = nextScheduleMark(currentResp.marks[key]);
    if (next) {
      currentResp.marks[key] = next;
    } else {
      delete currentResp.marks[key];
    }

    if (Object.keys(currentResp.marks).length === 0) {
      delete poll.responses[interaction.user.id];
    } else {
      poll.responses[interaction.user.id] = currentResp;
    }

    saveSchedulePoll(poll);
    const panel = buildUserVotePanel(poll, interaction.user.id);
    await interaction.update(panel);
    await syncMainPollMessage(interaction, poll);
    return true;
  }

  const refreshMatch = /^sched_refresh_([a-f0-9]+)$/.exec(interaction.customId);
  if (refreshMatch) {
    const poll = getSchedulePoll(refreshMatch[1]);
    if (!poll) {
      await interaction.reply({
        content: "この日程調整は見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    registerSchedulePollMessageId(poll.id, interaction.message.id);
    const payload = buildSchedulePollV2Payload(poll, interaction.guild);
    await interaction.update({
      embeds: [],
      components: payload.components,
    });
    return true;
  }

  const closeMatch = /^sched_close_([a-f0-9]+)$/.exec(interaction.customId);
  if (closeMatch) {
    const poll = getSchedulePoll(closeMatch[1]);
    if (!poll) {
      await interaction.reply({
        content: "この日程調整は見つかりませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const canClose =
      interaction.user.id === poll.creatorId ||
      Boolean(
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages),
      );
    if (!canClose) {
      await interaction.reply({
        content: "日程調整の締切は作成者または管理者のみ実行できます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    poll.closed = true;
    saveSchedulePoll(poll);
    const payload = buildSchedulePollV2Payload(poll, interaction.guild);
    await interaction.update({
      embeds: [],
      components: payload.components,
    });
    return true;
  }

  return false;
}
