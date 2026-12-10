import crypto from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ChannelType,
  type ComponentEmojiResolvable,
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
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import {
  addTrackedTempVc,
  type GuildRecruitEntry,
  getGuildRecruit,
  getGuildTempVcConfig,
  upsertGuildRecruit,
} from "../state.js";

export const RECRUIT_BUTTON_PREFIX = "recruit:";
export const RECRUIT_SELECT_PREFIX = "recruit_select:";
export const RECRUIT_MODAL_PREFIX = "recruit_modal:";
export const RECRUIT_MIN_NEED = 1;
export const RECRUIT_MAX_NEED = 20;

export type RecruitActionKind = "join" | "wait" | "leave" | "close";
export type RecruitPanelTab = "members" | "waitlist" | "manage";

export interface RecruitButtonEmojis {
  quick: ComponentEmojiResolvable;
  join: ComponentEmojiResolvable;
  wait: ComponentEmojiResolvable;
  leave: ComponentEmojiResolvable;
  close: ComponentEmojiResolvable;
}

export interface RecruitActionOutcome {
  ok: boolean;
  entry?: GuildRecruitEntry;
  ephemeralNotice: string;
  becameFull?: boolean;
  promotedUserId?: string;
}

const DEFAULT_RECRUIT_EMOJIS: RecruitButtonEmojis = {
  quick: "⚡",
  join: "✅",
  wait: "🕒",
  leave: "✖️",
  close: "🔒",
};

/**
 * 募集パネルのボタンアイコンに標準 Unicode 絵文字を返す（サーバーカスタム絵文字は使用しない）。
 */
export function resolveRecruitButtonEmojis(
  _guild?: Pick<Guild, "emojis"> | null,
): RecruitButtonEmojis {
  return { ...DEFAULT_RECRUIT_EMOJIS };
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
  autoCreateVc?: boolean;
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
    autoCreateVc: Boolean(params.autoCreateVc),
    createdAt: params.now ?? Date.now(),
  };
  upsertGuildRecruit(entry);
  return entry;
}

export async function createRecruitVoiceChannel(
  guild: Guild,
  entry: GuildRecruitEntry,
): Promise<{ ok: true; channelId: string } | { ok: false; reason: string }> {
  if (entry.voiceChannelId) {
    const existing = guild.channels.cache.get(entry.voiceChannelId);
    if (existing) {
      return { ok: true, channelId: existing.id };
    }
  }
  const me =
    guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return {
      ok: false,
      reason: "⚠️ Bot に「チャンネルの管理」権限がないため専用VCを作成できません。",
    };
  }
  let parentId: string | undefined;
  const tempVcCfg = getGuildTempVcConfig(guild.id);
  if (tempVcCfg?.lobbyChannelId) {
    const lobby =
      guild.channels.cache.get(tempVcCfg.lobbyChannelId) ??
      (await guild.channels.fetch(tempVcCfg.lobbyChannelId).catch(() => null));
    if (lobby && "parentId" in lobby && lobby.parentId) {
      parentId = lobby.parentId;
    }
  }
  if (!parentId) {
    const textCh =
      guild.channels.cache.get(entry.channelId) ??
      (await guild.channels.fetch(entry.channelId).catch(() => null));
    if (textCh && "parentId" in textCh && textCh.parentId) {
      parentId = textCh.parentId;
    }
  }
  try {
    const vc = await guild.channels.create({
      name: `🔊 ${entry.title}`.slice(0, 96),
      type: ChannelType.GuildVoice,
      parent: parentId,
      userLimit: Math.min(99, Math.max(0, entry.slots)),
      reason: `募集「${entry.title}」(${entry.id}) の専用 TempVC 自動作成`,
    });
    addTrackedTempVc(vc.id, {
      guildId: guild.id,
      ownerId: entry.hostId,
      ownerName: entry.hostName,
      createdAt: Date.now(),
    });
    upsertGuildRecruit({
      ...entry,
      voiceChannelId: vc.id,
    });
    return { ok: true, channelId: vc.id };
  } catch (error) {
    console.error("[Recruit] 専用VC作成エラー:", error);
    return {
      ok: false,
      reason: "❌ 専用VCの作成に失敗しました（権限またはカテゴリ上限を確認してください）。",
    };
  }
}

export function getRecruitRemainingSlots(entry: GuildRecruitEntry): number {
  return Math.max(0, entry.slots - entry.members.length);
}

export function updateRecruitSlots(
  entry: GuildRecruitEntry,
  delta: number,
): RecruitActionOutcome {
  if (entry.closed) {
    return {
      ok: false,
      ephemeralNotice: "🔒 締め切られた募集の定員は変更できません。",
    };
  }
  const minSlots = Math.max(1, entry.members.length);
  const maxSlots = RECRUIT_MAX_NEED + 1;
  const nextSlots = Math.min(maxSlots, Math.max(minSlots, entry.slots + delta));
  if (nextSlots === entry.slots) {
    return {
      ok: false,
      ephemeralNotice:
        delta < 0
          ? `⚠️ 現在の参加人数（${entry.members.length}人）より少なくはできません。`
          : `⚠️ 定員の上限（${maxSlots}人）に達しています。`,
    };
  }
  const members = [...entry.members];
  const waitlist = [...entry.waitlist];
  let promotedUserId: string | undefined;
  // 枠が増えたときに補欠がいれば自動繰り上げ
  if (
    nextSlots > entry.slots &&
    waitlist.length > 0 &&
    members.length < nextSlots
  ) {
    promotedUserId = waitlist.shift();
    if (promotedUserId) members.push(promotedUserId);
  }
  const isNowFull = members.length >= nextSlots;
  const next: GuildRecruitEntry = {
    ...entry,
    slots: nextSlots,
    members,
    waitlist,
    fullNotified: isNowFull ? entry.fullNotified : false,
  };
  upsertGuildRecruit(next);
  return {
    ok: true,
    entry: next,
    promotedUserId,
    ephemeralNotice: `👥 定員を **${entry.slots}人 → ${nextSlots}人** に変更しました（残り @${getRecruitRemainingSlots(next)}）。`,
  };
}

export function updateRecruitMeta(
  entry: GuildRecruitEntry,
  title: string,
  note?: string,
): RecruitActionOutcome {
  const cleanTitle = title.trim().slice(0, 80);
  if (!cleanTitle) {
    return { ok: false, ephemeralNotice: "⚠️ タイトルを入力してください。" };
  }
  const next: GuildRecruitEntry = {
    ...entry,
    title: cleanTitle,
    note: note?.trim() ? note.trim().slice(0, 200) : undefined,
  };
  upsertGuildRecruit(next);
  return {
    ok: true,
    entry: next,
    ephemeralNotice: `✏️ 募集「${next.title}」の内容を更新しました。`,
  };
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

/**
 * Components V2（Container + Section + Tab Buttons + SelectMenu）によるリッチ募集カードを構築する。
 */
export function buildRecruitV2Payload(
  entry: GuildRecruitEntry,
  options?: {
    tab?: RecruitPanelTab;
    mentionText?: string;
    emojis?: RecruitButtonEmojis;
  },
) {
  const tab: RecruitPanelTab = options?.tab ?? "members";
  const emojis = options?.emojis ?? DEFAULT_RECRUIT_EMOJIS;
  const remaining = getRecruitRemainingSlots(entry);
  const isFull = remaining === 0;
  const accentColor = entry.closed ? 0x6b7280 : isFull ? 0x22c55e : 0x5865f2;
  const statusTag = entry.closed
    ? "🔒 〆切"
    : isFull
      ? "✅ 満員"
      : `📢 @${remaining}`;

  const filledBlocks = Math.min(entry.slots, entry.members.length);
  const progressBar =
    entry.slots <= 10
      ? `${"🟩".repeat(filledBlocks)}${"⬜".repeat(Math.max(0, entry.slots - filledBlocks))}`
      : `${Math.round((entry.members.length / Math.max(1, entry.slots)) * 100)}%`;

  // 1) ヘッダー Section（左: タイトル＋進捗 / 右: アクセサリボタン）
  const headerLines = [
    `### 🎮 ${entry.title} 【${statusTag}】`,
    `定員: **${entry.members.length} / ${entry.slots} 人**　${progressBar}`,
    entry.note ? `📝 ${entry.note}` : "",
  ].filter(Boolean);

  const accessoryBtn = entry.closed
    ? new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}join:${entry.id}:acc`)
        .setLabel("〆切済")
        .setEmoji(emojis.close)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)
    : isFull
      ? new ButtonBuilder()
          .setCustomId(`${RECRUIT_BUTTON_PREFIX}wait:${entry.id}:acc`)
          .setLabel("補欠に入る")
          .setEmoji(emojis.wait)
          .setStyle(ButtonStyle.Primary)
      : new ButtonBuilder()
          .setCustomId(`${RECRUIT_BUTTON_PREFIX}join:${entry.id}:acc`)
          .setLabel(`参加 (@${remaining})`)
          .setEmoji(emojis.quick)
          .setStyle(ButtonStyle.Success);

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(headerLines.join("\n")),
    )
    .setButtonAccessory(accessoryBtn);

  // 2) アプリ風タブ切替行（閲覧切替のみ・アクションと被らないラベル）
  const tabRow =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}tab:members:${entry.id}`)
        .setLabel(`メンバー (${entry.members.length}/${entry.slots})`)
        .setEmoji("👥")
        .setStyle(
          tab === "members" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        ),
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}tab:waitlist:${entry.id}`)
        .setLabel(`補欠リスト (${entry.waitlist.length})`)
        .setEmoji("📋")
        .setStyle(
          tab === "waitlist" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        ),
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}tab:manage:${entry.id}`)
        .setLabel("主催者管理")
        .setEmoji("⚙️")
        .setStyle(
          tab === "manage" ? ButtonStyle.Primary : ButtonStyle.Secondary,
        ),
    );

  // 3) タブ別コンテンツ
  let tabBodyText = "";
  if (tab === "members") {
    const memberLines =
      entry.members.length > 0
        ? entry.members
            .map(
              (id, i) =>
                `${i + 1}. <@${id}>${id === entry.hostId ? " *(主催)*" : ""}`,
            )
            .join("\n")
        : "*まだ参加者はいません。右上の「参加」ボタンからどうぞ！*";
    const statusNote = entry.closed
      ? "🔒 この募集は締め切られました。"
      : isFull
        ? "🎉 **満員になりました！** キャンセルが出ると補欠の先頭が自動繰り上げされます。"
        : `📢 あと **${remaining} 人** 募集中！（満員になると全員へ自動メンション通知）`;
    const vcLine = entry.voiceChannelId
      ? `\n🔊 **専用VC**: <#${entry.voiceChannelId}>（全員退出で自動削除）`
      : entry.autoCreateVc
        ? "\n🔊 *満員になると専用VCを自動作成します*"
        : "";
    tabBodyText = `**✅ 参加確定メンバー**\n${memberLines}\n\n${statusNote}${vcLine}`;
  } else if (tab === "waitlist") {
    const waitLines =
      entry.waitlist.length > 0
        ? entry.waitlist.map((id, i) => `${i + 1}番目: <@${id}>`).join("\n")
        : "*現在キャンセル待ちはいません。*";
    tabBodyText = `**📋 補欠・キャンセル待ちリスト**\n${waitLines}\n\n-# 参加メンバーがキャンセルすると、1番目から自動で参加確定へ繰り上がりメンション通知されます。`;
  } else {
    const createdUnix = Math.floor(entry.createdAt / 1000);
    tabBodyText = [
      "**⚙️ 主催者・管理者メニュー**",
      `• 主催者: <@${entry.hostId}> (${entry.hostName}) ・ 作成: <t:${createdUnix}:R>`,
      `• 定員枠: **${entry.slots} 人**（参加 ${entry.members.length} / 補欠 ${entry.waitlist.length}）`,
      entry.closed
        ? "• 状態: 🔒 〆切済み"
        : "• 下のメニューから編集・定員変更・集合メンション・〆切を行えます。",
    ].join("\n");
  }

  // 4) サブ操作ボタン行（右上アクセサリ・主催者管理メニューと重複させない）
  const subActionButtons: ButtonBuilder[] = [];
  if (!entry.closed) {
    if (!isFull) {
      subActionButtons.push(
        new ButtonBuilder()
          .setCustomId(`${RECRUIT_BUTTON_PREFIX}wait:${entry.id}`)
          .setLabel("補欠で待機")
          .setEmoji(emojis.wait)
          .setStyle(ButtonStyle.Secondary),
      );
    }
    subActionButtons.push(
      new ButtonBuilder()
        .setCustomId(`${RECRUIT_BUTTON_PREFIX}leave:${entry.id}`)
        .setLabel("参加キャンセル")
        .setEmoji(emojis.leave)
        .setStyle(ButtonStyle.Secondary),
    );
    if (!entry.voiceChannelId) {
      subActionButtons.push(
        new ButtonBuilder()
          .setCustomId(`${RECRUIT_BUTTON_PREFIX}createvc:${entry.id}`)
          .setLabel("専用VC作成")
          .setEmoji("🔊")
          .setStyle(ButtonStyle.Secondary),
      );
    }
  }

  // 5) コンテナ組み立て
  const container = new ContainerBuilder()
    .setAccentColor(accentColor)
    .addSectionComponents(headerSection)
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(tabRow)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(tabBodyText));

  // 主催者管理タブ表示中＆募集中ならセレクトメニューを追加（編集・定員変更・集合通知・〆切を一本化）
  if (tab === "manage" && !entry.closed) {
    const manageMenu =
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`${RECRUIT_SELECT_PREFIX}${entry.id}`)
          .setPlaceholder("⚙️ 主催者・管理者操作を選択...")
          .addOptions(
            {
              label: "タイトル・メモを編集",
              value: "edit",
              emoji: "✏️",
              description: "募集タイトルや開始時刻メモをその場で変更",
            },
            {
              label: "募集枠を +1 人増やす",
              value: "slot_plus",
              emoji: "➕",
              description: `現在の定員 ${entry.slots} 人 → ${entry.slots + 1} 人へ拡張`,
            },
            {
              label: "募集枠を -1 人減らす",
              value: "slot_minus",
              emoji: "➖",
              description: `現在の定員 ${entry.slots} 人 → ${Math.max(1, entry.slots - 1)} 人へ縮小`,
            },
            {
              label: "参加メンバー全員へ集合メンション",
              value: "ping",
              emoji: "📣",
              description: `参加確定 ${entry.members.length} 人へ集合通知を送信`,
            },
            {
              label: "この募集を締め切る",
              value: "close",
              emoji: "🔒",
              description: "受付を終了してすべての操作をロック",
            },
          ),
      );
    container.addActionRowComponents(manageMenu);
  }

  if (subActionButtons.length > 0) {
    container
      .addSeparatorComponents(
        new SeparatorBuilder()
          .setDivider(true)
          .setSpacing(SeparatorSpacingSize.Small),
      )
      .addActionRowComponents(
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
          ...subActionButtons,
        ),
      );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `-# 主催: ${entry.hostName} ・ ID: \`${entry.id}\` ・ 満員時に自動で全員へメンション通知`,
    ),
  );

  const components: Array<TextDisplayBuilder | ContainerBuilder> = [];
  if (options?.mentionText) {
    components.push(new TextDisplayBuilder().setContent(options.mentionText));
  }
  components.push(container);

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components,
  };
}

/** 後方互換: 既存 Embed 生成 */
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

  return new EmbedBuilder()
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
}

/** 後方互換: 既存ボタン行生成 */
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
  const parts = rest.split(":");
  const rawAction = parts[0];
  const emojis = resolveRecruitButtonEmojis(interaction.guild);

  // 専用VC作成 (recruit:createvc:<id>)
  if (rawAction === "createvc") {
    const recruitId = parts[1];
    if (!recruitId || !interaction.guild) return false;
    const entry = getGuildRecruit(recruitId);
    if (!entry) {
      await interaction.reply({
        content: "⚠️ この募集はすでに削除されています。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const isAdmin = Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
    );
    const canCreate =
      entry.hostId === interaction.user.id ||
      entry.members.includes(interaction.user.id) ||
      isAdmin;
    if (!canCreate) {
      await interaction.reply({
        content: "⚠️ 専用VCの作成は参加メンバー・主催者・管理者のみ行えます。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const vcRes = await createRecruitVoiceChannel(interaction.guild, entry);
    if (!vcRes.ok) {
      await interaction.reply({
        content: vcRes.reason,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const refreshed = getGuildRecruit(recruitId) ?? {
      ...entry,
      voiceChannelId: vcRes.channelId,
    };
    const v2Payload = buildRecruitV2Payload(refreshed, {
      tab: "members",
      emojis,
    });
    await interaction.update({
      flags: v2Payload.flags,
      components: v2Payload.components,
    });
    await interaction.followUp({
      content: `🔊 **「${refreshed.title}」** の専用VCを作成しました！ → <#${vcRes.channelId}>（全員退出すると自動削除されます）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // タブ切替 (recruit:tab:<members|waitlist|manage>:<id>)
  if (rawAction === "tab") {
    const tab = parts[1] as RecruitPanelTab;
    const recruitId = parts[2];
    if (
      !recruitId ||
      (tab !== "members" && tab !== "waitlist" && tab !== "manage")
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
    const payload = buildRecruitV2Payload(current, { tab, emojis });
    await interaction.update({ components: payload.components });
    return true;
  }

  const recruitId = parts[1];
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
  const nextTab: RecruitPanelTab =
    rawAction === "wait" ? "waitlist" : "members";
  const payload = buildRecruitV2Payload(updated, { tab: nextTab, emojis });
  await interaction.update({ components: payload.components });

  await interaction
    .followUp({
      content: outcome.ephemeralNotice,
      flags: MessageFlags.Ephemeral,
    })
    .catch(() => {});

  // 満員達成時の自動全員メンション通知
  if (outcome.becameFull && updated.members.length > 0) {
    let autoVcMention = "";
    if (updated.autoCreateVc && !updated.voiceChannelId && interaction.guild) {
      const vcRes = await createRecruitVoiceChannel(interaction.guild, updated);
      if (vcRes.ok) {
        autoVcMention = `\n🔊 専用VCを自動作成しました: <#${vcRes.channelId}>`;
      }
    }
    const mentions = updated.members.map((id) => `<@${id}>`).join(" ");
    const ch = interaction.channel;
    if (ch?.isTextBased() && "send" in ch) {
      await ch
        .send({
          content: `🎉 **「${updated.title}」が満員（${updated.members.length}/${updated.slots}人）になりました！**\n${mentions}\n準備ができたら集合しましょう！${autoVcMention}`,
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

export async function handleRecruitSelectMenu(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(RECRUIT_SELECT_PREFIX)) return false;
  const recruitId = interaction.customId.slice(RECRUIT_SELECT_PREFIX.length);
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
  if (interaction.user.id !== current.hostId && !isAdmin) {
    await interaction.reply({
      content:
        "🔐 管理メニューを操作できるのは主催者またはサーバー管理者のみです。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const choice = interaction.values[0];
  const emojis = resolveRecruitButtonEmojis(interaction.guild);

  if (choice === "edit") {
    const modal = new ModalBuilder()
      .setCustomId(`${RECRUIT_MODAL_PREFIX}edit:${current.id}`)
      .setTitle("✏️ 募集内容を編集");
    const titleInput = new TextInputBuilder()
      .setCustomId("recruit_title")
      .setLabel("募集タイトル（最大 80 文字）")
      .setStyle(TextInputStyle.Short)
      .setValue(current.title)
      .setMaxLength(80)
      .setRequired(true);
    const noteInput = new TextInputBuilder()
      .setCustomId("recruit_note")
      .setLabel("メモ・開始時刻・VC案内（任意・最大 200 文字）")
      .setStyle(TextInputStyle.Paragraph)
      .setValue(current.note ?? "")
      .setMaxLength(200)
      .setRequired(false);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(titleInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(noteInput),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (choice === "slot_plus" || choice === "slot_minus") {
    const res = updateRecruitSlots(current, choice === "slot_plus" ? 1 : -1);
    if (!res.ok || !res.entry) {
      await interaction.reply({
        content: res.ephemeralNotice,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const payload = buildRecruitV2Payload(res.entry, { tab: "manage", emojis });
    await interaction.update({ components: payload.components });
    await interaction
      .followUp({ content: res.ephemeralNotice, flags: MessageFlags.Ephemeral })
      .catch(() => {});
    if (res.promotedUserId) {
      const ch = interaction.channel;
      if (ch?.isTextBased() && "send" in ch) {
        await ch
          .send({
            content: `📣 <@${res.promotedUserId}> さん、**「${res.entry.title}」** の枠が拡張されたため補欠から**参加確定**へ繰り上がりました！`,
          })
          .catch(() => {});
      }
    }
    return true;
  }

  if (choice === "ping") {
    if (current.members.length === 0) {
      await interaction.reply({
        content: "ℹ️ まだ参加確定メンバーがいません。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const mentions = current.members.map((id) => `<@${id}>`).join(" ");
    const ch = interaction.channel;
    if (ch?.isTextBased() && "send" in ch) {
      await ch
        .send({
          content: `📣 **「${current.title}」集合のお知らせ！**\n${mentions}\n主催者から集合の呼びかけがありました！`,
        })
        .catch(() => {});
    }
    await interaction.reply({
      content: `📣 参加メンバー ${current.members.length} 人へ集合メンションを送信しました。`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (choice === "close") {
    const res = applyRecruitAction(current, "close", interaction.user.id, {
      isAdmin,
    });
    if (!res.ok || !res.entry) {
      await interaction.reply({
        content: res.ephemeralNotice,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const payload = buildRecruitV2Payload(res.entry, {
      tab: "members",
      emojis,
    });
    await interaction.update({ components: payload.components });
    await interaction
      .followUp({ content: res.ephemeralNotice, flags: MessageFlags.Ephemeral })
      .catch(() => {});
    return true;
  }

  return false;
}

export async function handleRecruitModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(RECRUIT_MODAL_PREFIX)) return false;
  const rest = interaction.customId.slice(RECRUIT_MODAL_PREFIX.length);
  const [action, recruitId] = rest.split(":");
  if (action !== "edit" || !recruitId) return false;

  const current = getGuildRecruit(recruitId);
  if (!current) {
    await interaction.reply({
      content: "⚠️ この募集パネルのデータが見つかりませんでした。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const nextTitle = interaction.fields.getTextInputValue("recruit_title");
  const nextNote = interaction.fields.getTextInputValue("recruit_note");
  const res = updateRecruitMeta(current, nextTitle, nextNote);
  if (!res.ok || !res.entry) {
    await interaction.reply({
      content: res.ephemeralNotice,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const updated = res.entry;
  const emojis = resolveRecruitButtonEmojis(interaction.guild);
  if (updated.messageId) {
    try {
      const ch = await interaction.client.channels.fetch(updated.channelId);
      if (ch?.isTextBased() && "messages" in ch) {
        const msg = await ch.messages.fetch(updated.messageId);
        const payload = buildRecruitV2Payload(updated, {
          tab: "members",
          emojis,
        });
        await msg.edit({ components: payload.components });
      }
    } catch {
      // 元メッセージが削除済みでも保存は完了
    }
  }

  await interaction.reply({
    content: res.ephemeralNotice,
    flags: MessageFlags.Ephemeral,
  });
  return true;
}
