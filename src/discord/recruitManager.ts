import crypto from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from "discord.js";
import {
  type GuildRecruitEntry,
  getGuildRecruit,
  upsertGuildRecruit,
} from "../state.js";

export const RECRUIT_BUTTON_PREFIX = "recruit:";
export const RECRUIT_MIN_NEED = 1;
export const RECRUIT_MAX_NEED = 20;

export type RecruitActionKind = "join" | "wait" | "leave" | "close";

export interface RecruitActionOutcome {
  ok: boolean;
  entry?: GuildRecruitEntry;
  ephemeralNotice: string;
  becameFull?: boolean;
  promotedUserId?: string;
}

export function createRecruitEntry(params: {
  guildId: string;
  channelId: string;
  title: string;
  need: number;
  note?: string;
  hostId: string;
  hostName: string;
  includeHost?: boolean;
  now?: number;
}): GuildRecruitEntry {
  const safeNeed = Math.min(
    RECRUIT_MAX_NEED,
    Math.max(RECRUIT_MIN_NEED, Math.floor(params.need)),
  );
  const includeHost = params.includeHost !== false;
  const slots = includeHost ? safeNeed + 1 : safeNeed;
  const entry: GuildRecruitEntry = {
    id: crypto.randomBytes(4).toString("hex"),
    guildId: params.guildId,
    channelId: params.channelId,
    title: params.title.trim().slice(0, 80),
    slots,
    note: params.note?.trim() ? params.note.trim().slice(0, 200) : undefined,
    hostId: params.hostId,
    hostName: params.hostName,
    members: includeHost ? [params.hostId] : [],
    waitlist: [],
    closed: false,
    fullNotified: false,
    createdAt: params.now ?? Date.now(),
  };
  upsertGuildRecruit(entry);
  return entry;
}

export function getRecruitRemainingSlots(entry: GuildRecruitEntry): number {
  return Math.max(0, entry.slots - entry.members.length);
}

export function applyRecruitAction(
  entry: GuildRecruitEntry,
  action: RecruitActionKind,
  userId: string,
  options?: { isAdmin?: boolean; now?: number },
): RecruitActionOutcome {
  if (action === "close") {
    if (entry.closed) {
      return {
        ok: false,
        ephemeralNotice: "🔒 この募集はすでに締め切られています。",
      };
    }
    if (userId !== entry.hostId && !options?.isAdmin) {
      return {
        ok: false,
        ephemeralNotice:
          "🔐 募集を締め切れるのは主催者またはサーバー管理者のみです。",
      };
    }
    const next: GuildRecruitEntry = {
      ...entry,
      closed: true,
      closedAt: options?.now ?? Date.now(),
    };
    upsertGuildRecruit(next);
    return {
      ok: true,
      entry: next,
      ephemeralNotice: `🔒 募集「${next.title}」を締め切りました。`,
    };
  }

  if (entry.closed) {
    return {
      ok: false,
      ephemeralNotice: "🔒 この募集はすでに締め切られています。",
    };
  }

  const members = [...entry.members];
  const waitlist = [...entry.waitlist];
  const inMembers = members.includes(userId);
  const inWaitlist = waitlist.includes(userId);

  if (action === "join") {
    if (inMembers) {
      return {
        ok: false,
        ephemeralNotice: "✅ すでに参加確定メンバーに入っています。",
      };
    }
    if (members.length >= entry.slots) {
      return {
        ok: false,
        ephemeralNotice:
          "⚠️ 現在満員です。「🕒 補欠」ボタンからキャンセル待ちに登録できます。",
      };
    }
    if (inWaitlist) {
      const idx = waitlist.indexOf(userId);
      if (idx >= 0) waitlist.splice(idx, 1);
    }
    members.push(userId);
    const isNowFull = members.length >= entry.slots;
    const becameFull = isNowFull && !entry.fullNotified;
    const next: GuildRecruitEntry = {
      ...entry,
      members,
      waitlist,
      fullNotified: isNowFull ? true : entry.fullNotified,
    };
    upsertGuildRecruit(next);
    const rem = getRecruitRemainingSlots(next);
    return {
      ok: true,
      entry: next,
      becameFull,
      ephemeralNotice: isNowFull
        ? `🎉 「${next.title}」に参加登録しました！（満員になりました！）`
        : `✅ 「${next.title}」に参加登録しました！（残り @${rem}）`,
    };
  }

  if (action === "wait") {
    if (inWaitlist) {
      return {
        ok: false,
        ephemeralNotice: "🕒 すでに補欠リストに入っています。",
      };
    }
    let promotedUserId: string | undefined;
    if (inMembers) {
      const idx = members.indexOf(userId);
      if (idx >= 0) members.splice(idx, 1);
      // 参加枠から抜けたので、他の補欠先頭がいれば自動繰り上げ
      if (members.length < entry.slots && waitlist.length > 0) {
        promotedUserId = waitlist.shift();
        if (promotedUserId) members.push(promotedUserId);
      }
    }
    waitlist.push(userId);
    const isNowFull = members.length >= entry.slots;
    const next: GuildRecruitEntry = {
      ...entry,
      members,
      waitlist,
      fullNotified: isNowFull ? entry.fullNotified : false,
    };
    upsertGuildRecruit(next);
    return {
      ok: true,
      entry: next,
      promotedUserId,
      ephemeralNotice: `🕒 「${next.title}」の補欠（${waitlist.length}番目）に登録しました。`,
    };
  }

  // leave (cancel)
  if (!inMembers && !inWaitlist) {
    return {
      ok: false,
      ephemeralNotice: "ℹ️ この募集にはまだ参加・補欠登録していません。",
    };
  }
  let promotedUserId: string | undefined;
  if (inMembers) {
    const idx = members.indexOf(userId);
    if (idx >= 0) members.splice(idx, 1);
    if (members.length < entry.slots && waitlist.length > 0) {
      promotedUserId = waitlist.shift();
      if (promotedUserId) members.push(promotedUserId);
    }
  } else if (inWaitlist) {
    const idx = waitlist.indexOf(userId);
    if (idx >= 0) waitlist.splice(idx, 1);
  }
  const isNowFull = members.length >= entry.slots;
  const next: GuildRecruitEntry = {
    ...entry,
    members,
    waitlist,
    fullNotified: isNowFull ? entry.fullNotified : false,
  };
  upsertGuildRecruit(next);
  return {
    ok: true,
    entry: next,
    promotedUserId,
    ephemeralNotice: `❌ 「${next.title}」の参加・補欠をキャンセルしました。`,
  };
}

export function buildRecruitEmbed(entry: GuildRecruitEntry): EmbedBuilder {
  const remaining = getRecruitRemainingSlots(entry);
  const isFull = remaining === 0;
  const statusTag = entry.closed
    ? "🔒 〆切"
    : isFull
      ? "✅ 満員"
      : `📢 @${remaining}`;
  const color = entry.closed ? 0x6b7280 : isFull ? 0x22c55e : 0x5865f2;

  const memberLines =
    entry.members.length > 0
      ? entry.members.map((id, i) => `${i + 1}. <@${id}>`).join("\n")
      : "（まだ参加者はいません）";
  const waitLines =
    entry.waitlist.length > 0
      ? entry.waitlist.map((id, i) => `${i + 1}. <@${id}>`).join("\n")
      : "なし";

  const filledBlocks = Math.min(entry.slots, entry.members.length);
  const progressIcons =
    "🟩".repeat(filledBlocks) +
    "⬜".repeat(Math.max(0, entry.slots - filledBlocks));

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`🎮 ${entry.title} 【${statusTag}】`)
    .setDescription(
      [
        entry.note ? `📝 ${entry.note}` : "",
        `定員: **${entry.members.length} / ${entry.slots} 人** ${entry.slots <= 10 ? progressIcons : ""}`,
        entry.closed
          ? "🔒 この募集は締め切られました。"
          : isFull
            ? "🎉 満員になりました！キャンセル待ちは「🕒 補欠」ボタンから登録できます。"
            : `あと **${remaining} 人** 募集中！下のボタンからワンタップで参加できます。`,
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .addFields(
      {
        name: `✅ 参加メンバー (${entry.members.length}/${entry.slots})`,
        value: memberLines,
        inline: true,
      },
      {
        name: `🕒 補欠・キャンセル待ち (${entry.waitlist.length})`,
        value: waitLines,
        inline: true,
      },
    )
    .setFooter({
      text: `主催: ${entry.hostName} / ID: ${entry.id}`,
    })
    .setTimestamp(entry.createdAt);

  return embed;
}

export function buildRecruitComponents(
  entry: GuildRecruitEntry,
): ActionRowBuilder<ButtonBuilder>[] {
  const remaining = getRecruitRemainingSlots(entry);
  const isFull = remaining === 0;
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}join:${entry.id}`)
        .setLabel(isFull ? "✅ 満員" : `✅ 参加 (@${remaining})`)
        .setStyle(ButtonStyle.Success)
        .setDisabled(entry.closed || isFull),
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}wait:${entry.id}`)
        .setLabel("🕒 補欠")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(entry.closed),
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}leave:${entry.id}`)
        .setLabel("❌ キャンセル")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(entry.closed),
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}close:${entry.id}`)
        .setLabel("🔒 〆切")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(entry.closed),
    ),
  ];
}

export async function handleRecruitButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(RECRUIT_BUTTON_PREFIX)) return false;
  const rest = interaction.customId.slice(RECRUIT_BUTTON_PREFIX.length);
  const [rawAction, recruitId] = rest.split(":");
  if (
    !recruitId ||
    (rawAction !== "join" &&
      rawAction !== "wait" &&
      rawAction !== "leave" &&
      rawAction !== "close")
  ) {
    return false;
  }

  const current = getGuildRecruit(recruitId);
  if (!current) {
    await interaction.reply({
      content: "⚠️ この募集パネルのデータが見つかりませんでした。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const isAdmin = Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
  );
  const outcome = applyRecruitAction(current, rawAction, interaction.user.id, {
    isAdmin,
  });

  if (!outcome.ok || !outcome.entry) {
    await interaction.reply({
      content: outcome.ephemeralNotice,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const updated = outcome.entry;
  await interaction.update({
    embeds: [buildRecruitEmbed(updated)],
    components: buildRecruitComponents(updated),
  });

  await interaction
    .followUp({
      content: outcome.ephemeralNotice,
      flags: MessageFlags.Ephemeral,
    })
    .catch(() => {});

  // 満員達成時の自動全員メンション通知
  if (outcome.becameFull && updated.members.length > 0) {
    const mentions = updated.members.map((id) => `<@${id}>`).join(" ");
    const ch = interaction.channel;
    if (ch?.isTextBased() && "send" in ch) {
      await ch
        .send({
          content: `🎉 **「${updated.title}」が満員（${updated.members.length}/${updated.slots}人）になりました！**\n${mentions}\n準備ができたら集合しましょう！`,
        })
        .catch(() => {});
    }
  }

  // 補欠からの自動繰り上げ通知
  if (outcome.promotedUserId) {
    const ch = interaction.channel;
    if (ch?.isTextBased() && "send" in ch) {
      await ch
        .send({
          content: `📣 <@${outcome.promotedUserId}> さん、**「${updated.title}」** に空きが出たため補欠から**参加確定**へ繰り上がりました！`,
        })
        .catch(() => {});
    }
  }

  return true;
}
