import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { getGuildPet, setGuildPet } from "../../state.js";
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
import { formatErrorMessage } from "../stream.js";
import {
  claimPetAdventure,
  startPetAdventure,
  syncGuildPetWeather,
} from "./adventure.js";
import {
  applyPetDecay,
  checkAndCelebratePetAnniversary,
  checkPetHomecomingVisit,
  claimDailyPetGift,
  getActiveAdventureBlockReason,
  healGuildPet,
  performPetCareAction,
} from "./care.js";
import {
  PET_ACCESSORY_LABELS,
  PET_BUDDY_LABELS,
  PET_BUTTON_PREFIX,
  PET_COLOR_LABELS,
  PET_DECOR_LABELS,
  PET_FRAME_LABELS,
  PET_ROOM_LABELS,
  PET_SEASON_LABELS,
  PET_SELECT_PREFIX,
  PET_TALK_MODAL_ID,
  type PetActionType,
} from "./constants.js";
import {
  buildPetAchievementsEmbed,
  buildPetCustomizeComponents,
  buildPetGalleryEmbed,
  buildPetMessagePayload,
  rememberPetPanelMessage,
} from "./embeds.js";
import {
  buildPetGameComponents,
  playPetRpsGame,
  playPetTreasureGame,
  type RpsHand,
  talkToGuildPet,
} from "./minigame.js";
import type { PetEffectKind } from "./renderer/index.js";

async function updatePetButtonMessage(
  interaction: ButtonInteraction,
  pet: GuildPetState,
  notice?: string,
  effect?: PetEffectKind,
): Promise<void> {
  const payload = {
    ...buildPetMessagePayload(pet, notice, effect),
    attachments: [],
  };
  // deferUpdate + editReply(files) は Discord クライアントでボタンが「...」のまま残る不具合があるため、
  // 高速な GIF 生成（約40ms）後に直接 interaction.update (Type 7 UPDATE_MESSAGE) で即確定させる
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.update(payload);
  }
}

export async function handlePetButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(PET_BUTTON_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const rawAction = interaction.customId.slice(PET_BUTTON_PREFIX.length);
  const loadedPet = getGuildPet(interaction.guildId);
  if (!loadedPet) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  // 更新ボタンはネットワーク待ちを避け、同期処理＋GIF生成後に即 interaction.update で確定させる
  if (rawAction === "refresh") {
    const current = rememberPetPanelMessage(
      loadedPet,
      interaction.channelId,
      interaction.message.id,
    );
    const decayed = applyPetDecay(current);
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const anniv = checkAndCelebratePetAnniversary(
      decayed,
      interaction.user.id,
      userName,
    );
    if (!anniv.celebrated) {
      setGuildPet(decayed);
    }
    const homecoming = checkPetHomecomingVisit(anniv.pet);
    const noticeParts = [anniv.eventMessage, homecoming.eventMessage].filter(
      Boolean,
    );
    await updatePetButtonMessage(
      interaction,
      homecoming.pet,
      noticeParts.length > 0 ? noticeParts.join("\n\n") : undefined,
      anniv.celebrated ? "celebrate" : homecoming.justArrived ? "play" : undefined,
    );
    // 天気キャッシュが古い場合のみ裏で非同期更新（ボタン応答をブロックしない）
    void syncGuildPetWeather(homecoming.pet, interaction.channelId).catch(
      () => {},
    );
    return true;
  }

  const current =
    !rawAction.startsWith("rps:") && !rawAction.startsWith("treasure:")
      ? rememberPetPanelMessage(
          loadedPet,
          interaction.channelId,
          interaction.message.id,
        )
      : loadedPet;

  // ミニゲームボタン (pet:rps:<hand>:<ownerId> / pet:treasure:<idx>:<ownerId>)
  if (rawAction.startsWith("rps:") || rawAction.startsWith("treasure:")) {
    const parts = rawAction.split(":");
    const gameMode = parts[0];
    const choice = parts[1];
    const ownerId = parts[2];
    if (ownerId && ownerId !== interaction.user.id) {
      await interaction.reply({
        content:
          "🔐 このミニゲームはコマンドを実行した本人のみ操作できます。自分の勝負は `/pet game` で始めてね！",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;

    const gameRes =
      gameMode === "rps"
        ? playPetRpsGame(
            current,
            choice as RpsHand,
            interaction.user.id,
            userName,
          )
        : playPetTreasureGame(
            current,
            Number(choice) || 0,
            interaction.user.id,
            userName,
          );

    if (!gameRes.ok || !gameRes.pet) {
      await interaction.reply({
        content: `⏳ ${gameRes.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    await updatePetButtonMessage(
      interaction,
      gameRes.pet,
      gameRes.eventMessage,
      gameRes.evolved ? "evolve" : "play",
    );
    return true;
  }

  const action = rawAction as PetActionType;

  if (action === "gift") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const res = claimDailyPetGift(current, interaction.user.id, userName);
    if (!res.ok || !res.pet) {
      await interaction.reply({
        content: `⏳ ${res.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await updatePetButtonMessage(
      interaction,
      res.pet,
      res.eventMessage,
      res.evolved ? "evolve" : "feed",
    );
    return true;
  }

  if (action === "game") {
    const advBlock = getActiveAdventureBlockReason(current);
    if (advBlock) {
      await interaction.reply({
        content: advBlock,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const decayed = applyPetDecay(current);
    const tracked = rememberPetPanelMessage(
      decayed,
      interaction.channelId,
      interaction.message.id,
    );
    const payload = buildPetMessagePayload(
      tracked,
      `🎲 **${tracked.name}** とじゃんけん勝負！出す手を下のボタンから選んでね！（宝探しは \`/pet game mode:treasure\`）`,
    );
    await interaction.update({
      embeds: payload.embeds,
      files: payload.files,
      attachments: [],
      components: buildPetGameComponents("rps", interaction.user.id),
    });
    return true;
  }

  if (action === "adv_quick") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    if (current.activeAdventure && Date.now() >= current.activeAdventure.endsAt) {
      const claimRes = claimPetAdventure(current, interaction.user.id, userName);
      if (claimRes.ok && claimRes.pet) {
        await updatePetButtonMessage(
          interaction,
          claimRes.pet,
          claimRes.eventMessage,
          claimRes.evolved ? "evolve" : "play",
        );
        return true;
      }
    }
    const startRes = startPetAdventure(
      current,
      "park",
      interaction.user.id,
      userName,
    );
    if (!startRes.ok || !startRes.pet || !startRes.course) {
      await interaction.reply({
        content: `⏳ ${startRes.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    const returnUnix = Math.floor(startRes.pet.activeAdventure!.endsAt / 1000);
    await updatePetButtonMessage(
      interaction,
      startRes.pet,
      `🎒 **${userName}** さんが **${startRes.pet.name}** を **${startRes.course.emoji} ${startRes.course.name}（${startRes.course.durationLabel}）** へ送り出しました！（帰還予定: <t:${returnUnix}:R>）`,
      "play",
    );
    return true;
  }

  if (action === "talk_modal") {
    const modal = new ModalBuilder()
      .setCustomId(PET_TALK_MODAL_ID)
      .setTitle(`💬 ${current.name} に話しかける`);
    const input = new TextInputBuilder()
      .setCustomId("pet_talk_message")
      .setLabel("話しかける言葉")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("例: 今日も元気？おいしいもの食べたい？")
      .setMaxLength(300)
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (action === "achievements") {
    const decayed = applyPetDecay(current);
    setGuildPet(decayed);
    await interaction.reply({
      embeds: [buildPetAchievementsEmbed(decayed)],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "gallery") {
    await interaction.reply({
      embeds: [
        buildPetGalleryEmbed(
          interaction.guild?.name ?? "サーバー",
          interaction.guildId,
          current,
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "customize") {
    await interaction.reply({
      content: `🎨 **${current.name}** の着せ替えメニュー（選ぶとペット画面が自動で更新されます！）`,
      components: buildPetCustomizeComponents(current),
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "heal") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const healRes = healGuildPet(current, interaction.user.id, userName);
    if (!healRes.ok || !healRes.pet) {
      await interaction.reply({
        content: healRes.reason ?? "⚠️ お薬をあげられませんでした。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await updatePetButtonMessage(
      interaction,
      healRes.pet,
      healRes.eventMessage,
      healRes.evolved ? "evolve" : "clean",
    );
    return true;
  }

  if (action === "claim_adv") {
    const userName =
      interaction.member && "displayName" in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName || interaction.user.username;
    const claimRes = claimPetAdventure(current, interaction.user.id, userName);
    if (!claimRes.ok || !claimRes.pet) {
      await interaction.reply({
        content: `⏳ ${claimRes.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await updatePetButtonMessage(
      interaction,
      claimRes.pet,
      claimRes.eventMessage,
      claimRes.evolved ? "evolve" : "play",
    );
    return true;
  }

  if (action !== "feed" && action !== "play" && action !== "clean") {
    return true;
  }

  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  const result = performPetCareAction(
    current,
    action,
    interaction.user.id,
    userName,
  );

  if (!result.ok) {
    await interaction.reply({
      content:
        result.reason ??
        `⏳ 続けてお世話できるまであと **${result.cooldownRemainingSec} 秒** 待ってください（他のメンバーならすぐお世話できます！）`,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  setGuildPet(result.pet);
  const anniv = checkAndCelebratePetAnniversary(
    result.pet,
    interaction.user.id,
    userName,
  );
  const homecoming = checkPetHomecomingVisit(anniv.pet);
  const finalPet = homecoming.pet;
  const combinedNotice = [
    result.eventMessage,
    anniv.celebrated ? anniv.eventMessage : undefined,
    homecoming.justArrived ? homecoming.eventMessage : undefined,
  ]
    .filter(Boolean)
    .join("\n\n");
  const effect: PetEffectKind = anniv.celebrated
    ? "celebrate"
    : result.evolved
      ? "evolve"
      : action;
  await updatePetButtonMessage(interaction, finalPet, combinedNotice, effect);
  return true;
}

export async function handlePetModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== PET_TALK_MODAL_ID) return false;
  if (!interaction.guildId) return true;

  const current = getGuildPet(interaction.guildId);
  if (!current) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const userMessage = interaction.fields
    .getTextInputValue("pet_talk_message")
    .trim();
  const userName =
    interaction.member && "displayName" in interaction.member
      ? interaction.member.displayName
      : interaction.user.displayName || interaction.user.username;

  await interaction.deferReply();
  try {
    const res = await talkToGuildPet(
      current,
      interaction.user.id,
      userName,
      userMessage,
    );
    const xpNote = res.gainedXp > 0 ? ` *(+${res.gainedXp} XP / ご機嫌+4)*` : "";
    const notice = [
      `🗣️ **${userName}**: 「${userMessage.slice(0, 120)}」`,
      `💬 **${res.pet.name}**: ${res.replyText}${xpNote}`,
    ].join("\n");
    await interaction.editReply(buildPetMessagePayload(res.pet, notice));
  } catch (error) {
    console.error("Gemini API error (pet talk modal):", error);
    await interaction.editReply(formatErrorMessage(error));
  }
  return true;
}


export async function handlePetSelectMenu(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(PET_SELECT_PREFIX)) return false;
  if (!interaction.guildId) return true;

  const current = getGuildPet(interaction.guildId);
  if (!current) {
    await interaction.reply({
      content: "🐾 まだペットがいません。`/pet adopt` でお迎えしましょう！",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const category = interaction.customId.slice(PET_SELECT_PREFIX.length);
  const selected = interaction.values[0];
  if (!selected) return true;

  const decayed = applyPetDecay(current);
  let updated: GuildPetState = decayed;
  let note = "";
  let effect: PetEffectKind | undefined;

  if (category === "room") {
    const theme = selected as GuildPetRoomTheme;
    const unlockedRooms = Array.from(
      new Set([...(decayed.unlockedRooms ?? []), decayed.roomTheme ?? "default", theme]),
    );
    updated = { ...decayed, roomTheme: theme, unlockedRooms };
    note = `🏠 お部屋を **${PET_ROOM_LABELS[theme]}** に模様替えしました！`;
    effect = "clean";
  } else if (category === "color") {
    const variant = selected as GuildPetColorVariant;
    updated = { ...decayed, colorVariant: variant };
    note =
      variant === "default"
        ? "🎨 毛色を元のカラーに戻しました！"
        : `🎨 毛色を **${PET_COLOR_LABELS[variant]}** にチェンジしました！`;
    effect = "clean";
  } else if (category === "accessory") {
    const item = selected as GuildPetAccessory;
    const accList = [...(decayed.unlockedAccessories ?? [])];
    if (item !== "none" && !accList.includes(item)) {
      accList.push(item);
    }
    updated = { ...decayed, accessory: item, unlockedAccessories: accList };
    note =
      item === "none"
        ? "✨ アクセサリーを外しました。"
        : `✨ **${PET_ACCESSORY_LABELS[item]}** を装備しました！`;
  } else if (category === "buddy") {
    const buddy = selected as GuildPetBuddy;
    updated = { ...decayed, buddy };
    note =
      buddy === "none"
        ? "🤝 おともだちをお見送りしました。"
        : `🤝 **${PET_BUDDY_LABELS[buddy]}** がおともだちとして遊びに来ました！`;
  } else if (category === "extra") {
    const [kind, val] = selected.split(":");
    if (kind === "frame") {
      const style = val as GuildPetFrame;
      updated = { ...decayed, frame: style };
      note =
        style === "none"
          ? "🖼️ フレームを外しました。"
          : `🖼️ フレームを **${PET_FRAME_LABELS[style]}** に変更しました！`;
    } else if (kind === "decor") {
      const item = val as GuildPetDecor;
      updated = { ...decayed, decor: item };
      note =
        item === "none"
          ? "🛋️ お部屋の家具を片付けました。"
          : `🛋️ お部屋に **${PET_DECOR_LABELS[item]}** を飾りました！`;
    } else if (kind === "season") {
      const season = val as GuildPetSeason;
      updated = { ...decayed, season };
      note = `🗓️ 季節演出を **${PET_SEASON_LABELS[season]}** に変更しました！`;
    } else {
      return true;
    }
  } else {
    return true;
  }

  setGuildPet(updated);

  // 既存のペットパネルをその場で更新（更新完了後にメニュー自体も最新選択状態へ更新）
  let updatedPanel = false;
  if (updated.panelChannelId && updated.panelMessageId) {
    try {
      const channel = await interaction.client.channels.fetch(
        updated.panelChannelId,
      );
      if (channel && channel.isTextBased() && "messages" in channel) {
        const existingMsg = await channel.messages.fetch(
          updated.panelMessageId,
        );
        const payload = buildPetMessagePayload(updated, note, effect);
        await existingMsg.edit({ ...payload, attachments: [] });
        updatedPanel = true;
      }
    } catch {
      // 既存メッセージが見つからない場合は無視してメニューのみ更新
    }
  }

  const suffix = updatedPanel
    ? "\n*(ペット画面に反映しました！続けて他の項目も選べます)*"
    : "\n*(`/pet show` で反映後のペットを確認できます)*";
  await interaction.update({
    content: `${note}${suffix}`,
    components: buildPetCustomizeComponents(updated),
  });
  return true;
}

