import { randomBytes } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  addGuildCoins,
  getGuildBetEvent,
  upsertGuildBetEvent,
  type GuildBetEvent,
} from "../state.js";
import { getOrCreateCoinProfile, refundCoinAmount } from "./coinManager.js";

export const BET_BUTTON_PREFIX = "bet:";
export const BET_MODAL_PREFIX = "betmodal:";
export const BET_SELECT_PREFIX = "betresolve:";
export const BET_MIN_WAGER = 10;
export const BET_MAX_WAGER = 50_000;

const OPTION_EMOJIS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣"];

export function createBetEvent(input: {
  guildId: string;
  channelId: string;
  title: string;
  options: string[];
  creatorId: string;
  creatorName: string;
  now?: number;
}): GuildBetEvent {
  const cleanOptions = input.options
    .map((o) => o.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (cleanOptions.length < 2) {
    throw new Error("選択肢は 2 つ以上指定してください。");
  }
  const entry: GuildBetEvent = {
    id: randomBytes(4).toString("hex"),
    guildId: input.guildId,
    channelId: input.channelId,
    title: input.title.trim().slice(0, 120),
    options: cleanOptions,
    creatorId: input.creatorId,
    creatorName: input.creatorName,
    status: "open",
    bets: {},
    createdAt: input.now ?? Date.now(),
  };
  upsertGuildBetEvent(entry);
  return entry;
}

export function attachBetMessageId(betId: string, messageId: string): void {
  const ev = getGuildBetEvent(betId);
  if (!ev) return;
  ev.messageId = messageId;
  upsertGuildBetEvent(ev);
}

export interface PlaceBetResult {
  ok: boolean;
  reason?: string;
  event?: GuildBetEvent;
  newTotalWager?: number;
  balanceAfter?: number;
}

export function placeBetWager(input: {
  betId: string;
  userId: string;
  userName: string;
  optionIndex: number;
  amount: number;
  now?: number;
}): PlaceBetResult {
  const now = input.now ?? Date.now();
  const ev = getGuildBetEvent(input.betId);
  if (!ev) return { ok: false, reason: "指定された予想イベントが見つかりません。" };
  if (ev.status !== "open") {
    return { ok: false, reason: "この予想イベントはすでに受付終了しています。" };
  }
  if (input.optionIndex < 0 || input.optionIndex >= ev.options.length) {
    return { ok: false, reason: "不正な選択肢です。" };
  }
  const amount = Math.floor(input.amount);
  if (!Number.isFinite(amount) || amount < BET_MIN_WAGER || amount > BET_MAX_WAGER) {
    return {
      ok: false,
      reason: `掛け金は **${BET_MIN_WAGER.toLocaleString()}〜${BET_MAX_WAGER.toLocaleString()} コイン** で指定してください。`,
    };
  }

  const prev = ev.bets[input.userId];
  if (prev && prev.optionIndex !== input.optionIndex) {
    return {
      ok: false,
      reason: `すでに「**${ev.options[prev.optionIndex]}**」へベット済みです（同じ選択肢への追加ベットのみ可能）。`,
    };
  }

  const profile = getOrCreateCoinProfile(ev.guildId, input.userId, input.userName, now);
  if (profile.balance < amount) {
    return {
      ok: false,
      reason: `コインが足りません（現在 **${profile.balance.toLocaleString()} C** / 必要 **${amount.toLocaleString()} C**）。`,
    };
  }

  const after = addGuildCoins(ev.guildId, input.userId, input.userName, -amount, now);
  const nextTotal = (prev?.amount ?? 0) + amount;
  ev.bets[input.userId] = {
    userId: input.userId,
    userName: input.userName,
    optionIndex: input.optionIndex,
    amount: nextTotal,
    placedAt: now,
  };
  upsertGuildBetEvent(ev);

  return {
    ok: true,
    event: ev,
    newTotalWager: nextTotal,
    balanceAfter: after.balance,
  };
}

export function lockBetEvent(betId: string): { ok: boolean; reason?: string; event?: GuildBetEvent } {
  const ev = getGuildBetEvent(betId);
  if (!ev) return { ok: false, reason: "予想イベントが見つかりません。" };
  if (ev.status !== "open") {
    return { ok: false, reason: "すでに受付締切済みまたは終了しています。" };
  }
  ev.status = "locked";
  upsertGuildBetEvent(ev);
  return { ok: true, event: ev };
}

export interface BetPayoutEntry {
  userId: string;
  userName: string;
  wager: number;
  payout: number;
}

export interface ResolveBetResult {
  ok: boolean;
  reason?: string;
  event?: GuildBetEvent;
  totalPool: number;
  payouts: BetPayoutEntry[];
  refundedAll: boolean;
}

export function resolveBetEvent(
  betId: string,
  winnerIndex: number,
  now = Date.now(),
): ResolveBetResult {
  const ev = getGuildBetEvent(betId);
  if (!ev) {
    return { ok: false, reason: "予想イベントが見つかりません。", totalPool: 0, payouts: [], refundedAll: false };
  }
  if (ev.status === "resolved" || ev.status === "cancelled") {
    return { ok: false, reason: "この予想イベントはすでに終了しています。", totalPool: 0, payouts: [], refundedAll: false };
  }
  if (winnerIndex < 0 || winnerIndex >= ev.options.length) {
    return { ok: false, reason: "不正な勝者インデックスです。", totalPool: 0, payouts: [], refundedAll: false };
  }

  const allBets = Object.values(ev.bets);
  const totalPool = allBets.reduce((s, b) => s + b.amount, 0);
  const winners = allBets.filter((b) => b.optionIndex === winnerIndex);
  const winningPool = winners.reduce((s, b) => s + b.amount, 0);

  const payouts: BetPayoutEntry[] = [];
  let refundedAll = false;

  if (winners.length === 0) {
    // 的中者が誰もいない場合は全員に全額返金
    refundedAll = true;
    for (const b of allBets) {
      refundCoinAmount(ev.guildId, b.userId, b.userName, b.amount, now);
      payouts.push({
        userId: b.userId,
        userName: b.userName,
        wager: b.amount,
        payout: b.amount,
      });
    }
  } else {
    for (const w of winners) {
      const share = Math.max(
        w.amount,
        Math.floor((w.amount / winningPool) * totalPool),
      );
      addGuildCoins(ev.guildId, w.userId, w.userName, share, now);
      payouts.push({
        userId: w.userId,
        userName: w.userName,
        wager: w.amount,
        payout: share,
      });
    }
  }

  ev.status = "resolved";
  ev.winnerIndex = winnerIndex;
  ev.resolvedAt = now;
  upsertGuildBetEvent(ev);

  return { ok: true, event: ev, totalPool, payouts, refundedAll };
}

export function cancelBetEvent(
  betId: string,
  now = Date.now(),
): { ok: boolean; reason?: string; event?: GuildBetEvent; refundedCount: number; refundedTotal: number } {
  const ev = getGuildBetEvent(betId);
  if (!ev) {
    return { ok: false, reason: "予想イベントが見つかりません。", refundedCount: 0, refundedTotal: 0 };
  }
  if (ev.status === "resolved" || ev.status === "cancelled") {
    return { ok: false, reason: "この予想イベントはすでに終了しています。", refundedCount: 0, refundedTotal: 0 };
  }

  const allBets = Object.values(ev.bets);
  let refundedTotal = 0;
  for (const b of allBets) {
    refundCoinAmount(ev.guildId, b.userId, b.userName, b.amount, now);
    refundedTotal += b.amount;
  }

  ev.status = "cancelled";
  ev.resolvedAt = now;
  upsertGuildBetEvent(ev);
  return {
    ok: true,
    event: ev,
    refundedCount: allBets.length,
    refundedTotal,
  };
}

export function computeBetPoolStats(ev: GuildBetEvent): {
  totalPool: number;
  totalBettors: number;
  perOption: Array<{ count: number; pool: number; ratioPct: number; odds: number | null }>;
} {
  const allBets = Object.values(ev.bets);
  const totalPool = allBets.reduce((s, b) => s + b.amount, 0);
  const perOption = ev.options.map((_, idx) => {
    const list = allBets.filter((b) => b.optionIndex === idx);
    const pool = list.reduce((s, b) => s + b.amount, 0);
    const ratioPct = totalPool > 0 ? Math.round((pool / totalPool) * 100) : 0;
    const odds = pool > 0 ? Number((totalPool / pool).toFixed(2)) : null;
    return { count: list.length, pool, ratioPct, odds };
  });
  return { totalPool, totalBettors: allBets.length, perOption };
}

function buildMiniBar(pct: number): string {
  const filled = Math.round((Math.max(0, Math.min(100, pct)) / 100) * 10);
  return "🟦".repeat(filled) + "⬜".repeat(10 - filled);
}

export function buildBetV2Payload(ev: GuildBetEvent) {
  const stats = computeBetPoolStats(ev);
  const statusLabel =
    ev.status === "open"
      ? "🟢 ベット受付中"
      : ev.status === "locked"
        ? "🔒 受付締切（結果待ち）"
        : ev.status === "resolved"
          ? `🏆 決着（勝者: ${ev.options[ev.winnerIndex ?? 0] ?? "-"}）`
          : "↩️ 中止（全額返金済み）";

  const accent =
    ev.status === "open"
      ? 0x34d399
      : ev.status === "locked"
        ? 0xf59e0b
        : ev.status === "resolved"
          ? 0xf1c40f
          : 0x64748b;

  const optionLines = ev.options.map((opt, idx) => {
    const st = stats.perOption[idx];
    const winMark = ev.status === "resolved" && ev.winnerIndex === idx ? " 👑 **WIN!**" : "";
    const oddsText = st.odds !== null ? `**${st.odds.toFixed(2)}倍**` : "-";
    return [
      `${OPTION_EMOJIS[idx] ?? "•"} **${opt}**${winMark}`,
      `${buildMiniBar(st.ratioPct)} **${st.ratioPct}%** ・ ${st.pool.toLocaleString()} C（${st.count}人 / 予想倍率 ${oddsText}）`,
    ].join("\n");
  });

  const container = new ContainerBuilder()
    .setAccentColor(accent)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### 🎲 勝敗予想: ${ev.title}\n${statusLabel} ・ 総プール: **${stats.totalPool.toLocaleString()} C**（${stats.totalBettors}人参加）`,
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(optionLines.join("\n\n")),
    );

  if (ev.status === "open") {
    const betButtons = ev.options.map((opt, idx) =>
      new ButtonBuilder()
        .setCustomId(`${BET_BUTTON_PREFIX}wager:${ev.id}:${idx}`)
        .setLabel(`${OPTION_EMOJIS[idx] ?? ""} ${opt}`.slice(0, 80))
        .setStyle(ButtonStyle.Success),
    );
    container.addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
    );
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(...betButtons),
    );
  }

  if (ev.status === "open" || ev.status === "locked") {
    const adminBtns: ButtonBuilder[] = [];
    if (ev.status === "open") {
      adminBtns.push(
        new ButtonBuilder()
          .setCustomId(`${BET_BUTTON_PREFIX}lock:${ev.id}`)
          .setLabel("🔒 受付締切")
          .setStyle(ButtonStyle.Secondary),
      );
    }
    adminBtns.push(
      new ButtonBuilder()
        .setCustomId(`${BET_BUTTON_PREFIX}cancel:${ev.id}`)
        .setLabel("↩️ 中止＆全額返金")
        .setStyle(ButtonStyle.Danger),
    );
    const resolveSelect = new StringSelectMenuBuilder()
      .setCustomId(`${BET_SELECT_PREFIX}${ev.id}`)
      .setPlaceholder("🏆 主催者/管理者: 勝者を選んで結果確定＆配当...")
      .addOptions(
        ev.options.map((opt, idx) => ({
          label: `${idx + 1}. ${opt}`.slice(0, 100),
          value: String(idx),
          description: `「${opt}」を勝者として配当を実行`.slice(0, 100),
        })),
      );

    container.addActionRowComponents(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(resolveSelect),
    );
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(...adminBtns),
    );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `-# 主催: ${ev.creatorName} ・ ID: \`${ev.id}\` ・ 的中者で総プールを山分け`,
    ),
  );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
  };
}

function canManageBet(
  userId: string,
  hasAdminPerm: boolean,
  ev: GuildBetEvent,
): boolean {
  return userId === ev.creatorId || hasAdminPerm;
}

export async function handleBetButtonInteraction(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(BET_BUTTON_PREFIX)) return false;
  const parts = interaction.customId.slice(BET_BUTTON_PREFIX.length).split(":");
  const action = parts[0];
  const betId = parts[1];
  const ev = betId ? getGuildBetEvent(betId) : undefined;
  if (!ev) {
    await interaction.reply({
      content: "⚠️ この予想イベントは見つかりませんでした。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "wager") {
    const optIdx = Number(parts[2]);
    if (ev.status !== "open") {
      await interaction.reply({
        content: "⚠️ この予想はすでに受付締切済みです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const optLabel = ev.options[optIdx] ?? "";
    const modal = new ModalBuilder()
      .setCustomId(`${BET_MODAL_PREFIX}${ev.id}:${optIdx}`)
      .setTitle(`🎲 「${optLabel.slice(0, 28)}」にベット`);
    const amountInput = new TextInputBuilder()
      .setCustomId("amount")
      .setLabel(`賭けるコイン数 (${BET_MIN_WAGER}〜${BET_MAX_WAGER.toLocaleString()} C)`)
      .setPlaceholder("例: 100")
      .setStyle(TextInputStyle.Short)
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(amountInput),
    );
    await interaction.showModal(modal);
    return true;
  }

  const isAdmin = Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
  );
  if (!canManageBet(interaction.user.id, isAdmin, ev)) {
    await interaction.reply({
      content: "⚠️ この操作は主催者またはサーバー管理者のみ実行できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "lock") {
    const res = lockBetEvent(ev.id);
    if (!res.ok || !res.event) {
      await interaction.reply({
        content: `⚠️ ${res.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.update(buildBetV2Payload(res.event));
    return true;
  }

  if (action === "cancel") {
    const res = cancelBetEvent(ev.id);
    if (!res.ok || !res.event) {
      await interaction.reply({
        content: `⚠️ ${res.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await interaction.update(buildBetV2Payload(res.event));
    await interaction.followUp({
      content: `↩️ 予想「**${res.event.title}**」を中止し、${res.refundedCount} 名へ合計 **${res.refundedTotal.toLocaleString()} C** を全額返金しました。`,
    });
    return true;
  }

  return false;
}

export async function handleBetModalSubmit(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(BET_MODAL_PREFIX)) return false;
  const [betId, optIdxRaw] = interaction.customId
    .slice(BET_MODAL_PREFIX.length)
    .split(":");
  const optIdx = Number(optIdxRaw);
  const amountRaw = interaction.fields.getTextInputValue("amount").trim();
  const amount = Number(amountRaw.replace(/,/g, ""));

  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  const res = placeBetWager({
    betId,
    userId: interaction.user.id,
    userName,
    optionIndex: optIdx,
    amount,
  });

  if (!res.ok || !res.event) {
    await interaction.reply({
      content: `⚠️ ${res.reason}`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.reply({
    content: `🎲 「**${res.event.options[optIdx]}**」へ **${Math.floor(amount).toLocaleString()} C** ベットしました！（合計ベット: **${res.newTotalWager?.toLocaleString()} C** / 残高: **${res.balanceAfter?.toLocaleString()} C**）`,
    flags: MessageFlags.Ephemeral,
  });

  // 元のパネルメッセージを更新
  if (res.event.messageId && interaction.channel?.isTextBased()) {
    const msg = await interaction.channel.messages
      .fetch(res.event.messageId)
      .catch(() => null);
    if (msg) {
      await msg.edit(buildBetV2Payload(res.event)).catch(() => {});
    }
  }
  return true;
}

export async function handleBetSelectInteraction(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(BET_SELECT_PREFIX)) return false;
  const betId = interaction.customId.slice(BET_SELECT_PREFIX.length);
  const ev = getGuildBetEvent(betId);
  if (!ev) {
    await interaction.reply({
      content: "⚠️ 予想イベントが見つかりません。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  const isAdmin = Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild),
  );
  if (!canManageBet(interaction.user.id, isAdmin, ev)) {
    await interaction.reply({
      content: "⚠️ 結果確定は主催者またはサーバー管理者のみ実行できます。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const winnerIndex = Number(interaction.values[0]);
  const res = resolveBetEvent(ev.id, winnerIndex);
  if (!res.ok || !res.event) {
    await interaction.reply({
      content: `⚠️ ${res.reason}`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.update(buildBetV2Payload(res.event));

  const payoutLines = res.refundedAll
    ? "的中者がいなかったため、全員へ掛け金を全額返金しました。"
    : res.payouts
        .sort((a, b) => b.payout - a.payout)
        .slice(0, 10)
        .map(
          (p) =>
            `• <@${p.userId}>: **+${p.payout.toLocaleString()} C**（賭け ${p.wager.toLocaleString()} C）`,
        )
        .join("\n");

  await interaction.followUp({
    content:
      `🏆 **「${res.event.title}」結果確定！**\n` +
      `勝者: **${res.event.options[winnerIndex]}**（総プール: **${res.totalPool.toLocaleString()} C**）\n` +
      payoutLines,
  });
  return true;
}
