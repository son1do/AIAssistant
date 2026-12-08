import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import { getGuildPetHallOfFame, setGuildPet } from "../../state.js";
import type {
  GuildPetAccessory,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetFrame,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetState,
} from "../../state/types.js";
import { findWeatherArea } from "../weatherAlert.js";
import { renderPetCardGif, type PetEffectKind } from "./renderer/index.js";
import { evaluatePetAchievements } from "./care.js";
import {
  clampStat,
  determinePetEvolutionRoute,
  determinePetPersonality,
  getNextEvolutionLevel,
  getPetLevelFromXp,
  getPetPersonalityScores,
  getPetStageInfo,
  getXpForPetLevel,
  PET_ACCESSORY_LABELS,
  PET_ADVENTURE_COURSES,
  PET_BUDDY_LABELS,
  PET_BUTTON_PREFIX,
  PET_COLOR_LABELS,
  PET_DECOR_LABELS,
  PET_EVOLUTION_ROUTE_INFO,
  PET_FRAME_LABELS,
  PET_GRADUATE_MIN_LEVEL,
  PET_PERSONALITY_INFO,
  PET_ROOM_LABELS,
  PET_SEASON_LABELS,
  PET_SELECT_PREFIX,
  PET_SPECIES_LABELS,
  PET_WEATHER_INFO,
} from "./constants.js";

function buildGauge(value: number, width = 10): string {
  const safe = clampStat(value);
  const filled = Math.round((safe / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)} ${String(safe).padStart(3)}/100`;
}

export function getPetMoodMessage(pet: GuildPetState): string {
  const stage = getPetStageInfo(pet.species, pet.level);
  if (stage.stage === 0) {
    return "「……ピキッ！ タマゴがあたたかく揺れている（Lv.3 で孵化！）」";
  }
  if (pet.isSick) {
    return "「ごほっ…ちょっと風邪ひいちゃったみたい… 💊 `/pet heal` か下のボタンでお薬ちょうだい…」";
  }
  if (pet.hunger < 25) {
    return "「ぐぅ〜……お腹ぺこぺこだよぉ… 🍖 ちょうだい！」";
  }
  if (pet.cleanliness < 25) {
    return "「うぅ、お部屋がちょっぴり散らかってきたかも… 🧹」";
  }
  if (pet.happiness < 25) {
    return "「むぅ…最近かまってくれなくて拗ねてるよ… 🎾 遊ぼう！」";
  }
  if (pet.hunger >= 80 && pet.happiness >= 80 && pet.cleanliness >= 80) {
    return "「絶好調だよ！！ みんなありがとう〜！✨」";
  }
  return "「のんびり元気にしてるよ！よかったらお世話してね🐾」";
}

export function buildPetEmbed(
  pet: GuildPetState,
  notice?: string,
): EmbedBuilder {
  const stage = getPetStageInfo(pet.species, pet.level, pet.evolutionRoute);
  const nextEvoLv = getNextEvolutionLevel(pet.species, pet.level);
  const curLvXp = getXpForPetLevel(pet.level);
  const nextLvXp = getXpForPetLevel(pet.level + 1);
  const xpProgress = Math.max(0, pet.xp - curLvXp);
  const xpNeeded = Math.max(1, nextLvXp - curLvXp);
  const xpRatio = Math.min(100, Math.round((xpProgress / xpNeeded) * 100));

  const topCarers = Object.values(pet.careCounts)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const medals = ["🥇", "🥈", "🥉"];
  const carerText =
    topCarers.length > 0
      ? topCarers
          .map((c, i) => `${medals[i]} **${c.name}** (${c.count}回)`)
          .join(" / ")
      : "まだ記録がありません";

  const routeMeta = pet.evolutionRoute
    ? PET_EVOLUTION_ROUTE_INFO[pet.evolutionRoute]
    : null;
  const predictedRoute =
    stage.stage < 3
      ? PET_EVOLUTION_ROUTE_INFO[determinePetEvolutionRoute(pet)]
      : null;
  const evoText = nextEvoLv
    ? `次の進化: **Lv.${nextEvoLv}**`
    : routeMeta
      ? `${routeMeta.emoji} **最終進化（${routeMeta.name}）**`
      : "🌟 **最終進化達成！**";
  const lastActionLine =
    pet.lastActionBy && pet.lastActionText
      ? `• 最後のお世話: **${pet.lastActionBy}** さん（${pet.lastActionText}）`
      : "• まだお世話されていません。下のボタンでかわいがってね！";

  const color = pet.isSick
    ? 0x9b59b6
    : pet.hunger < 25 || pet.happiness < 25 || pet.cleanliness < 25
      ? 0xe67e22
      : stage.stage === 3
        ? (routeMeta?.color ?? 0xf1c40f)
        : 0x57f287;

  const personality = determinePetPersonality(pet);
  const personalityMeta = PET_PERSONALITY_INFO[personality];
  const shinyBadge = pet.isShiny ? " ✨色違い" : "";
  const sickBadge = pet.isSick ? " 🤒風邪気味" : "";
  const routeBadge =
    stage.stage === 3 && routeMeta
      ? ` ${routeMeta.emoji}${routeMeta.name}`
      : "";
  const routeLine =
    stage.stage === 3 && routeMeta
      ? `• **進化ルート**: ${routeMeta.emoji} **${routeMeta.name}**（${routeMeta.description}）`
      : predictedRoute
        ? `• **Lv.15 進化傾向**: 🔮 ${predictedRoute.emoji} **${predictedRoute.name}** 寄り（お世話＝☀️太陽 / ミニゲーム＝🌙月 / 冒険・万能＝🌟伝説）`
        : "";
  const personalityLine = `• **性格**: ${personalityMeta.emoji} **${personalityMeta.name}**（${personalityMeta.bonusSummary}・\`/pet personality\`）`;
  const weatherLine = pet.weatherCondition
    ? (() => {
        const w = PET_WEATHER_INFO[pet.weatherCondition];
        const areaName = pet.weatherAreaKey
          ? (findWeatherArea(pet.weatherAreaKey)?.name ?? pet.weatherAreaKey)
          : "連動地域";
        return `• **天気連動**: ${w.emoji} **${w.label}**（${areaName}）— ${w.bonusSummary}`;
      })()
    : "";
  const alumniLine =
    pet.visitingAlumni && Date.now() < pet.visitingAlumni.endsAt
      ? `• **🏡 お里帰り中**: 殿堂入り **第${pet.visitingAlumni.generation}世代 ${pet.visitingAlumni.name}** が隣に遊びに来ています！（<t:${Math.floor(pet.visitingAlumni.endsAt / 1000)}:R> まで滞在）`
      : "";
  const colorBadge =
    pet.colorVariant && pet.colorVariant !== "default"
      ? ` / ${PET_COLOR_LABELS[pet.colorVariant]}`
      : "";
  const roomLabel = PET_ROOM_LABELS[pet.roomTheme ?? "default"];
  const accLabel = PET_ACCESSORY_LABELS[pet.accessory ?? "none"];
  const decorLabel = PET_DECOR_LABELS[pet.decor ?? "none"];
  const seasonLabel = PET_SEASON_LABELS[pet.season ?? "auto"];
  const buddyLabel = PET_BUDDY_LABELS[pet.buddy ?? "none"];
  const souvenirTotal = Object.keys(pet.souvenirs ?? {}).length;
  const advLine = pet.activeAdventure
    ? (() => {
        const c = PET_ADVENTURE_COURSES[pet.activeAdventure.course];
        const unix = Math.floor(pet.activeAdventure.endsAt / 1000);
        const ready = Date.now() >= pet.activeAdventure.endsAt;
        return ready
          ? `• **🎒 冒険ステータス**: **${c.emoji} ${c.name}から帰還済み！** 下の「🎁 帰還を受け取る」ボタンを押してください`
          : `• **🎒 冒険中**: ${c.emoji} ${c.name}（帰還予定: <t:${unix}:R>）`;
      })()
    : `• **🎒 冒険記録**: 累計 **${pet.adventureCount ?? 0} 回** / お土産 **${souvenirTotal} 種**（\`/pet adventure\` で出発）`;

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(`${stage.emoji} ${pet.name}（${stage.title}）${routeBadge}${shinyBadge}${sickBadge}`)
    .setDescription(
      [
        notice ? `> ${notice}\n` : "",
        getPetMoodMessage(pet),
        "",
        `• **種族**: ${PET_SPECIES_LABELS[pet.species]}${shinyBadge}${colorBadge} / **Lv.${pet.level}**（${evoText}）`,
        personalityLine,
        routeLine,
        weatherLine,
        alumniLine,
        `• **お部屋**: ${roomLabel} / **家具**: ${decorLabel}`,
        `• **装備**: ${accLabel} / **おともだち**: ${buddyLabel} / **季節**: ${seasonLabel}`,
        `• **成長XP**: \`${buildGauge(xpRatio, 10).slice(0, 10)}\` ${pet.xp} XP（次まであと ${Math.max(0, nextLvXp - pet.xp)} XP）`,
        advLine,
        lastActionLine,
      ]
        .filter((line, idx) => !(idx === 0 && line === "") && line !== "")
        .join("\n"),
    )
    .addFields(
      {
        name: "📊 コンディション",
        value: [
          `\`\`\`text`,
          `🍖 満腹度 : ${buildGauge(pet.hunger)}`,
          `🎾 ご機嫌 : ${buildGauge(pet.happiness)}`,
          `🧹 清潔さ : ${buildGauge(pet.cleanliness)}`,
          `\`\`\``,
        ].join("\n"),
      },
      {
        name: "🏅 お世話ランキング Top 3",
        value: carerText,
      },
    )
    .setFooter({
      text: "みんなで交代でお世話しよう！（1人あたり30秒クールダウン）",
    })
    .setImage("attachment://pet.gif")
    .setTimestamp();
}

export function buildPetMessagePayload(
  pet: GuildPetState,
  notice?: string,
  effect?: PetEffectKind,
): {
  embeds: EmbedBuilder[];
  files: AttachmentBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const gif = renderPetCardGif(pet, effect);
  const file = new AttachmentBuilder(gif, { name: "pet.gif" });
  return {
    embeds: [buildPetEmbed(pet, notice)],
    files: [file],
    components: buildPetComponents(pet),
  };
}

export function rememberPetPanelMessage(
  pet: GuildPetState,
  channelId: string,
  messageId: string,
): GuildPetState {
  if (pet.panelChannelId === channelId && pet.panelMessageId === messageId) {
    return pet;
  }
  const updated: GuildPetState = {
    ...pet,
    panelChannelId: channelId,
    panelMessageId: messageId,
  };
  setGuildPet(updated);
  return updated;
}

export async function replyOrUpdatePetPanel(
  interaction: ChatInputCommandInteraction,
  pet: GuildPetState,
  notice?: string,
  effect?: PetEffectKind,
  customComponents?: ActionRowBuilder<ButtonBuilder>[],
): Promise<{ updatedExisting: boolean; pet: GuildPetState }> {
  const basePayload = buildPetMessagePayload(pet, notice, effect);
  const payload = customComponents
    ? { ...basePayload, components: customComponents }
    : basePayload;

  if (pet.panelChannelId && pet.panelMessageId) {
    try {
      const channel = await interaction.client.channels.fetch(
        pet.panelChannelId,
      );
      if (channel && channel.isTextBased() && "messages" in channel) {
        const existingMsg = await channel.messages.fetch(pet.panelMessageId);
        await existingMsg.edit({
          ...payload,
          attachments: [],
        });
        const replyContent = notice
          ? `${notice}\n*(既存のペット画面を更新しました)*`
          : "✨ 既存のペット画面を更新しました！";
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: replyContent });
        } else {
          await interaction.reply({
            content: replyContent,
            flags: MessageFlags.Ephemeral,
          });
        }
        return { updatedExisting: true, pet };
      }
    } catch {
      // 既存メッセージが削除済み・権限なし等の場合は新規返信にフォールバック
    }
  }

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply(payload);
  }
  const sent = await interaction.fetchReply().catch(() => null);
  if (sent) {
    const saved = rememberPetPanelMessage(pet, sent.channelId, sent.id);
    return { updatedExisting: false, pet: saved };
  }
  return { updatedExisting: false, pet };
}


export function buildPetGalleryEmbed(
  guildName: string,
  guildId: string,
  currentPet?: GuildPetState,
): EmbedBuilder {
  const list = getGuildPetHallOfFame(guildId);
  const currentGen = list.length + 1;

  const lines =
    list.length > 0
      ? [...list]
          .reverse()
          .slice(0, 12)
          .map((e) => {
            const shiny = e.isShiny ? " ✨色違い" : "";
            const routeTag = e.evolutionRoute
              ? ` ${PET_EVOLUTION_ROUTE_INFO[e.evolutionRoute].emoji}${PET_EVOLUTION_ROUTE_INFO[e.evolutionRoute].name}`
              : "";
            const mvp = e.mvpCarerName
              ? ` / MVP: **${e.mvpCarerName}**(${e.mvpCarerCount ?? 0}回)`
              : "";
            const gradUnix = Math.floor(e.graduatedAt / 1000);
            return `🏆 **第${e.generation}世代** ${e.stageEmoji} **${e.name}**（${e.stageTitle}${routeTag}${shiny}）\n　└ Lv.${e.level} / ${e.daysTogether}日間 / お世話 ${e.totalCare}回 / 冒険 ${e.adventureCount}回${mvp}・<t:${gradUnix}:D>卒業`;
          })
      : [
          "まだ殿堂入りしたペットはいません。",
          `現在のペットを最終進化（**Lv.${PET_GRADUATE_MIN_LEVEL}**）まで育てると、\`/pet graduate\` で殿堂入り＆2代目へバトンタッチできます！`,
        ];

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏛️ ${guildName} 歴代ペット殿堂入りギャラリー（全 ${list.length} 世代）`)
    .setDescription(lines.join("\n\n").slice(0, 4000))
    .setTimestamp();

  if (currentPet) {
    const stage = getPetStageInfo(currentPet.species, currentPet.level);
    embed.addFields({
      name: `🐾 現在育成中（第${currentGen}世代）`,
      value: `${stage.emoji} **${currentPet.name}**（${stage.title}${currentPet.isShiny ? " ✨色違い" : ""} / **Lv.${currentPet.level}**・${currentPet.xp} XP）`,
    });
  } else {
    embed.addFields({
      name: `🥚 次の世代（第${currentGen}世代）`,
      value: "`/pet adopt` で新しいタマゴをお迎えできます！",
    });
  }

  return embed;
}


export function buildPetPersonalityEmbed(pet: GuildPetState): EmbedBuilder {
  const personality = determinePetPersonality(pet);
  const meta = PET_PERSONALITY_INFO[personality];
  const scores = getPetPersonalityScores(pet);
  const maxScore = Math.max(
    5,
    scores.gourmet,
    scores.playful,
    scores.neat,
    scores.adventurer,
    scores.affectionate,
  );
  const bar = (val: number) => {
    const pct = Math.round((val / maxScore) * 100);
    const filled = Math.round((pct / 100) * 10);
    return `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${String(val).padStart(3)}pt`;
  };

  return new EmbedBuilder()
    .setColor(meta.color)
    .setTitle(`${meta.emoji} ${pet.name} の性格・気質：${meta.name}`)
    .setDescription(
      [
        `• **得意ボーナス**: ${meta.bonusSummary}`,
        `• **AIおしゃべり口調**: ${meta.talkStyle}`,
        `• **なりやすい育て方**: ${meta.triggerHint}`,
        "",
        "お世話や遊びの傾向（3pt 以上で最大項目）に応じて性格が自動で変化します！",
      ].join("\n"),
    )
    .addFields({
      name: "📊 育成傾向パラメータ",
      value: [
        "```text",
        `🍖 くいしんぼう (餌/おやつ) : ${bar(scores.gourmet)}`,
        `🎾 やんちゃ　　 (遊ぶ/ゲーム): ${bar(scores.playful)}`,
        `✨ きれい好き　 (掃除/看病) : ${bar(scores.neat)}`,
        `🧭 ぼうけんか　 (冒険)　　　: ${bar(scores.adventurer)}`,
        `💕 あまえんぼう (ギフト/会話): ${bar(scores.affectionate)}`,
        "```",
      ].join("\n"),
    })
    .setFooter({ text: "いろんなお世話でペットの個性を育てよう！" })
    .setTimestamp();
}

export function buildPetAchievementsEmbed(
  pet: GuildPetState,
  now = Date.now(),
): EmbedBuilder {
  const stage = getPetStageInfo(pet.species, pet.level, pet.evolutionRoute);
  const achievements = evaluatePetAchievements(pet);
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const pct = Math.round((unlockedCount / achievements.length) * 100);

  const totalCare = Object.values(pet.careCounts).reduce(
    (sum, c) => sum + c.count,
    0,
  );
  const sortedCarers = Object.values(pet.careCounts).sort(
    (a, b) => b.count - a.count,
  );
  const mvpText =
    sortedCarers.length > 0
      ? `🥇 **${sortedCarers[0].name}**（${sortedCarers[0].count}回）`
      : "まだいません";

  const daysTogether = Math.max(
    1,
    Math.floor((now - pet.createdAt) / (24 * 60 * 60 * 1000)) + 1,
  );
  const adoptedUnix = Math.floor(pet.createdAt / 1000);

  const souvenirEntries = Object.entries(pet.souvenirs ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const souvenirText =
    souvenirEntries.length > 0
      ? souvenirEntries.map(([name, cnt]) => `${name} ×${cnt}`).join(" / ")
      : "まだありません（`/pet adventure` で集めよう！）";

  const badgeLines = achievements.map((a) =>
    a.unlocked
      ? `✅ ${a.emoji} **${a.title}** — ${a.condition}`
      : `🔒 ${a.emoji} ~~${a.title}~~ — ${a.condition}`,
  );

  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`🏅 ${pet.name} の成長アルバム＆サーバー実績`)
    .setDescription(
      [
        `• **現在**: ${stage.emoji} **${stage.title}**（${PET_SPECIES_LABELS[pet.species]}${pet.isShiny ? " ✨色違い" : ""} / **Lv.${pet.level}**・${pet.xp} XP）`,
        `• **お迎え日**: <t:${adoptedUnix}:D>（一緒に過ごして **${daysTogether} 日目**）`,
        `• **実績達成率**: \`${buildGauge(pct, 10).slice(0, 10)}\` **${unlockedCount} / ${achievements.length}**（${pct}%）`,
      ].join("\n"),
    )
    .addFields(
      {
        name: "📔 育成ヒストリー",
        value: [
          `• **総お世話回数**: **${totalCare} 回** / **高級おやつ**: **${pet.treatCount ?? 0} 回** / **冒険帰還**: **${pet.adventureCount ?? 0} 回**`,
          `• **MVP 飼育員**: ${mvpText}`,
          `• **思い出のお土産**: ${souvenirText}`,
        ]
          .join("\n")
          .slice(0, 1020),
      },
      {
        name: `🎖️ サーバー実績バッジ（${unlockedCount}/${achievements.length}）`,
        value: badgeLines.join("\n").slice(0, 1020),
      },
    )
    .setFooter({ text: "みんなで育てて全 10 個の実績コンプリートを目指そう！" })
    .setTimestamp();
}

export function buildPetComponents(
  pet?: GuildPetState,
): ActionRowBuilder<ButtonBuilder>[] {
  const onAdventure = Boolean(pet?.activeAdventure);

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}feed`)
      .setLabel("🍖 餌やり")
      .setStyle(ButtonStyle.Success)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}play`)
      .setLabel("🎾 遊ぶ")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}clean`)
      .setLabel("🧹 お掃除")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}refresh`)
      .setLabel("🔄 更新")
      .setStyle(ButtonStyle.Secondary),
  );

  const advReady = Boolean(
    pet?.activeAdventure && Date.now() >= pet.activeAdventure.endsAt,
  );
  const advButton = advReady
    ? new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}claim_adv`)
        .setLabel("🎁 帰還受取")
        .setStyle(ButtonStyle.Success)
    : onAdventure
      ? new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}adv_quick`)
          .setLabel("🎒 冒険中")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true)
      : new ButtonBuilder()
          .setCustomId(`${PET_BUTTON_PREFIX}adv_quick`)
          .setLabel("🎒 冒険へ")
          .setStyle(ButtonStyle.Primary);

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}gift`)
      .setLabel("🎁 毎日ギフト")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(onAdventure),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}game`)
      .setLabel("🎲 ミニゲーム")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(onAdventure),
    advButton,
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}talk_modal`)
      .setLabel("💬 おしゃべり")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}achievements`)
      .setLabel("🏅 実績")
      .setStyle(ButtonStyle.Secondary),
  );

  const row3Buttons: ButtonBuilder[] = [
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}customize`)
      .setLabel("🎨 着せ替え")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${PET_BUTTON_PREFIX}gallery`)
      .setLabel("🏛️ 歴代")
      .setStyle(ButtonStyle.Secondary),
  ];
  if (pet?.isSick) {
    row3Buttons.unshift(
      new ButtonBuilder()
        .setCustomId(`${PET_BUTTON_PREFIX}heal`)
        .setLabel("💊 お薬をあげる")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(onAdventure),
    );
  }
  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...row3Buttons,
  );

  return [row1, row2, row3];
}


export function buildPetCustomizeComponents(
  pet: GuildPetState,
): ActionRowBuilder<StringSelectMenuBuilder>[] {
  const curRoom = pet.roomTheme ?? "default";
  const curColor = pet.colorVariant ?? "default";
  const curAcc = pet.accessory ?? "none";
  const curBuddy = pet.buddy ?? "none";
  const curDecor = pet.decor ?? "none";
  const curFrame = pet.frame ?? "none";
  const curSeason = pet.season ?? "auto";

  const roomMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}room`)
    .setPlaceholder(`🏠 お部屋テーマ（現在: ${PET_ROOM_LABELS[curRoom]}）`)
    .addOptions(
      (Object.entries(PET_ROOM_LABELS) as Array<[GuildPetRoomTheme, string]>).map(
        ([value, label]) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(label.slice(0, 100))
            .setValue(value)
            .setDefault(value === curRoom),
      ),
    );

  const colorMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}color`)
    .setPlaceholder(`🎨 毛色カラー（現在: ${PET_COLOR_LABELS[curColor]}）`)
    .addOptions(
      (
        Object.entries(PET_COLOR_LABELS) as Array<[GuildPetColorVariant, string]>
      ).map(([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(label.slice(0, 100))
          .setValue(value)
          .setDefault(value === curColor),
      ),
    );

  const accMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}accessory`)
    .setPlaceholder(`✨ 装備アクセサリー（現在: ${PET_ACCESSORY_LABELS[curAcc]}）`)
    .addOptions(
      (
        Object.entries(PET_ACCESSORY_LABELS) as Array<[GuildPetAccessory, string]>
      ).map(([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(label.slice(0, 100))
          .setValue(value)
          .setDefault(value === curAcc),
      ),
    );

  const buddyMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}buddy`)
    .setPlaceholder(`🤝 おともだち（現在: ${PET_BUDDY_LABELS[curBuddy]}）`)
    .addOptions(
      (Object.entries(PET_BUDDY_LABELS) as Array<[GuildPetBuddy, string]>).map(
        ([value, label]) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(label.slice(0, 100))
            .setValue(value)
            .setDefault(value === curBuddy),
      ),
    );

  const extraOptions: StringSelectMenuOptionBuilder[] = [
    ...(Object.entries(PET_FRAME_LABELS) as Array<[GuildPetFrame, string]>).map(
      ([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`[枠] ${label}`.slice(0, 100))
          .setValue(`frame:${value}`)
          .setDescription(value === curFrame ? "現在選択中" : "フレームを変更"),
    ),
    ...(Object.entries(PET_DECOR_LABELS) as Array<[GuildPetDecor, string]>).map(
      ([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`[家具] ${label}`.slice(0, 100))
          .setValue(`decor:${value}`)
          .setDescription(value === curDecor ? "現在選択中" : "お部屋の家具を変更"),
    ),
    ...(Object.entries(PET_SEASON_LABELS) as Array<[GuildPetSeason, string]>).map(
      ([value, label]) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`[季節] ${label}`.slice(0, 100))
          .setValue(`season:${value}`)
          .setDescription(value === curSeason ? "現在選択中" : "季節演出を変更"),
    ),
  ];

  const extraMenu = new StringSelectMenuBuilder()
    .setCustomId(`${PET_SELECT_PREFIX}extra`)
    .setPlaceholder("🖼️ フレーム / 🛋️ 家具 / 🗓️ 季節演出を変更")
    .addOptions(extraOptions.slice(0, 25));

  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(roomMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(colorMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(accMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(buddyMenu),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(extraMenu),
  ];
}

