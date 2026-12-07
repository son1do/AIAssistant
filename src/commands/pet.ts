import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  applyPetDecay,
  buildPetAchievementsEmbed,
  buildPetGalleryEmbed,
  buildPetGameComponents,
  buildPetMessagePayload,
  buildPetPersonalityEmbed,
  checkAndCelebratePetAnniversary,
  checkPetHomecomingVisit,
  claimDailyPetGift,
  claimPetAdventure,
  createInitialGuildPet,
  getActiveAdventureBlockReason,
  givePetTreat,
  graduateGuildPet,
  healGuildPet,
  PET_ACCESSORY_LABELS,
  PET_BUDDY_LABELS,
  PET_COLOR_LABELS,
  PET_DECOR_LABELS,
  PET_FRAME_LABELS,
  PET_ROOM_LABELS,
  PET_SEASON_LABELS,
  PET_SPECIES_LABELS,
  PET_TREAT_ITEMS,
  PET_WEATHER_INFO,
  rememberPetPanelMessage,
  replyOrUpdatePetPanel,
  startPetAdventure,
  syncGuildPetWeather,
  talkToGuildPet,
  type PetGameMode,
  type PetTreatId,
} from "../discord/petManager.js";
import { formatErrorMessage } from "../discord/stream.js";
import { WEATHER_AREAS } from "../discord/weatherAlert.js";
import {
  getGuildPet,
  getGuildPetHallOfFame,
  removeGuildPet,
  setGuildPet,
} from "../state.js";
import type {
  GuildPetAccessory,
  GuildPetAdventureCourse,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetFrame,
  GuildPetRoomTheme,
  GuildPetSeason,
  GuildPetSpecies,
} from "../state/types.js";
import type { SlashCommand } from "./index.js";

export const petCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("pet")
    .setDescription(
      "サーバーみんなで育てるペット（餌やり・遊ぶ・お掃除で成長＆進化）",
    )
    .addSubcommand((sub) =>
      sub
        .setName("show")
        .setDescription("ペットの現在の様子とお世話ボタンを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("adopt")
        .setDescription("新しいペットのタマゴをサーバーにお迎えします")
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("ペットの名前（最大 30 文字）")
            .setMaxLength(30)
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("species")
            .setDescription("ペットの種類（全10種・5%でレア色違い誕生・省略時はネコ系）")
            .addChoices(
              { name: "🐱 ネコ系（→ ライオンキング）", value: "cat" },
              { name: "🐶 イヌ系（→ フェンリル）", value: "dog" },
              { name: "🐉 ドラゴン系（→ エンシェントドラゴン）", value: "dragon" },
              { name: "💧 スライム系（→ ゴールデンスライム）", value: "slime" },
              { name: "🐧 ペンギン系（→ エンペラーペンギン）", value: "penguin" },
              { name: "🐰 ウサギ系（→ ムーンラビット）", value: "rabbit" },
              { name: "🦊 キツネ系（→ 九尾の霊狐）", value: "fox" },
              { name: "🐼 パンダ系（→ カンフーパンダ大師）", value: "panda" },
              { name: "🦉 フクロウ系（→ 賢者アークオウル）", value: "owl" },
              { name: "🤖 ロボ系（→ 銀河メカゴッド）", value: "robot" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("room")
        .setDescription("ペットのお部屋テーマを模様替えします（時間帯で空も変化）")
        .addStringOption((opt) =>
          opt
            .setName("theme")
            .setDescription("お部屋テーマ")
            .addChoices(
              { name: "🏠 ナチュラルルーム", value: "default" },
              { name: "🍵 和室（畳＆盆栽）", value: "tatami" },
              { name: "🏖️ 南国ビーチ", value: "beach" },
              { name: "🏕️ 星空キャンプ", value: "camp" },
              { name: "🌃 サイバーネオン", value: "cyber" },
              { name: "🚀 宇宙ステーション", value: "space" },
              { name: "🏰 魔法書庫", value: "library" },
              { name: "♨️ 温泉旅館（露天風呂）", value: "onsen" },
              { name: "☁️ 天空のお城", value: "sky" },
              { name: "🎪 遊園地", value: "amusement" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("buddy")
        .setDescription("ペットの隣に並ぶおともだちミニキャラを選びます")
        .addStringOption((opt) =>
          opt
            .setName("character")
            .setDescription("おともだちキャラ")
            .addChoices(
              { name: "お見送り（なし）", value: "none" },
              { name: "🐥 ひよこ", value: "chick" },
              { name: "🧚 小妖精", value: "fairy" },
              { name: "👻 おばけ", value: "ghost" },
              { name: "🛸 ミニドローン", value: "drone" },
              { name: "🦋 ちょうちょ", value: "butterfly" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("color")
        .setDescription("ペットの毛色カラーバリエーションを着せ替えます")
        .addStringOption((opt) =>
          opt
            .setName("variant")
            .setDescription("毛色カラー")
            .addChoices(
              { name: "元の毛色（通常／色違い）", value: "default" },
              { name: "🌸 サクラピンク", value: "sakura" },
              { name: "🌿 チョコミント", value: "mint" },
              { name: "🌌 ミッドナイト", value: "midnight" },
              { name: "🍋 レモンイエロー", value: "lemon" },
              { name: "💜 ラベンダー", value: "lavender" },
              { name: "🔥 クリムゾンレッド", value: "crimson" },
              { name: "❄️ スノーホワイト", value: "snow" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("frame")
        .setDescription("ペット画像の周囲に額縁・携帯ゲーム機などのフレームを付けます")
        .addStringOption((opt) =>
          opt
            .setName("style")
            .setDescription("フレームデザイン")
            .addChoices(
              { name: "枠なし", value: "none" },
              { name: "🎮 携帯育成ゲーム機風フレーム", value: "handheld" },
              { name: "📷 ポラロイド写真風枠", value: "polaroid" },
              { name: "👑 豪華ゴールド額縁", value: "gold" },
              { name: "🌃 サイバーネオン枠", value: "neon" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("accessory")
        .setDescription("ペットのアクセサリーを着せ替えます（孵化後に表示）")
        .addStringOption((opt) =>
          opt
            .setName("item")
            .setDescription("着せ替えるアクセサリー")
            .addChoices(
              { name: "外す（なし）", value: "none" },
              { name: "🎀 リボン", value: "ribbon" },
              { name: "🎩 シルクハット", value: "tophat" },
              { name: "🕶️ サングラス", value: "sunglasses" },
              { name: "🧣 マフラー", value: "scarf" },
              { name: "🌸 花かんむり", value: "flower" },
              { name: "😇 天使の輪", value: "halo" },
              { name: "😈 悪魔の角", value: "horns" },
              { name: "🎧 ヘッドホン", value: "headphones" },
              { name: "🧙 魔法使い帽子", value: "wizard" },
              { name: "👓 丸メガネ", value: "glasses" },
              { name: "🦸 マント", value: "cape" },
              { name: "👑 ミニ王冠", value: "crown" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("decor")
        .setDescription("お部屋に置く家具・おもちゃを飾ります")
        .addStringOption((opt) =>
          opt
            .setName("item")
            .setDescription("配置する家具")
            .addChoices(
              { name: "片付ける（なし）", value: "none" },
              { name: "🎮 レトロゲーム機", value: "arcade" },
              { name: "🐠 アクアリウム水槽", value: "aquarium" },
              { name: "📚 カラフル本棚", value: "bookshelf" },
              { name: "🧸 くまのぬいぐるみ", value: "plushie" },
              { name: "🎂 イチゴケーキ台", value: "cake" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("season")
        .setDescription("桜・雨・雪・ハロウィン・クリスマスなどの季節演出を切り替えます")
        .addStringOption((opt) =>
          opt
            .setName("effect")
            .setDescription("季節・天気エフェクト")
            .addChoices(
              { name: "🗓️ 自動（現在の月に連動）", value: "auto" },
              { name: "演出なし", value: "none" },
              { name: "🌸 桜吹雪", value: "sakura" },
              { name: "☔ 雨の日", value: "rain" },
              { name: "🍁 紅葉", value: "autumn" },
              { name: "❄️ 雪＆雪だるま", value: "snow" },
              { name: "🎃 ハロウィン", value: "halloween" },
              { name: "🎄 クリスマス", value: "christmas" },
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("gift")
        .setDescription("1日1回ペットをなでなでして感謝のお返し（コイン・お土産）をもらいます"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("game")
        .setDescription("ペットとボタン式ミニゲーム（じゃんけん／宝探し）で遊んでXP＆コイン獲得")
        .addStringOption((opt) =>
          opt
            .setName("mode")
            .setDescription("遊ぶミニゲーム（省略時はじゃんけん）")
            .addChoices(
              { name: "✊✌️🖐️ じゃんけん勝負（勝ち +35 XP / +50C）", value: "rps" },
              { name: "🎁 3つの宝箱から宝探し（大当たり +55 XP / +90C）", value: "treasure" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("talk")
        .setDescription("ペットに話しかけます（種族・状態・お部屋を踏まえてペットの口調で返事）")
        .addStringOption((opt) =>
          opt
            .setName("message")
            .setDescription("ペットに話しかける言葉（最大 300 文字）")
            .setMaxLength(300)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("adventure")
        .setDescription("ペットをおさんぽ・冒険へ送り出します（帰還時にXP・コイン・お土産獲得）")
        .addStringOption((opt) =>
          opt
            .setName("course")
            .setDescription("冒険コース（帰還済みの場合は省略して結果受取も可）")
            .addChoices(
              { name: "🌳 近所の公園（15分 / +40 XP・+60C）", value: "park" },
              { name: "🌲 魔法の森（1時間 / +110 XP・+160C）", value: "forest" },
              { name: "🌌 星空の遺跡（3時間 / +260 XP・+380C）", value: "ruins" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("heal")
        .setDescription("風邪を引いたペットにお薬をあげて看病します（感謝の +80 XP / +50C）"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("treat")
        .setDescription("/coin のコインで高級おやつを買ってあげます（全回復＆大量XP・クールダウンなし）")
        .addStringOption((opt) =>
          opt
            .setName("item")
            .setDescription("プレゼントする高級おやつ")
            .addChoices(
              ...PET_TREAT_ITEMS.map((t) => ({
                name: `${t.emoji} ${t.name} (${t.price}C / ${t.summary})`,
                value: t.id,
              })),
            )
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("achievements")
        .setDescription("ペットの成長アルバム（育成履歴・MVP飼育員・お土産）とサーバー実績バッジを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("personality")
        .setDescription("お世話傾向から育ったペットの現在の性格・得意ボーナス・育成傾向グラフを表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("weather")
        .setDescription("現実の天気と連動させます（雨: カッパ＋室内ボーナス / 晴れ: 冒険大成功UP / 雪: 雪だるま）")
        .addStringOption((opt) =>
          opt
            .setName("area")
            .setDescription("連動する地域（省略時は /weather 設定地域または東京）")
            .addChoices(
              ...WEATHER_AREAS.map((a) => ({
                name: a.name,
                value: a.key,
              })),
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("graduate")
        .setDescription("最終進化（Lv.15）したペットを殿堂入りさせて卒業し、次世代をお迎え可能にします（要管理権限）"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("gallery")
        .setDescription("このサーバーの歴代殿堂入りペット一覧（第1世代〜）を表示します"),
    )
    .addSubcommand((sub) =>
      sub
        .setName("rename")
        .setDescription("ペットの名前を変更します")
        .addStringOption((opt) =>
          opt
            .setName("name")
            .setDescription("新しい名前（最大 30 文字）")
            .setMaxLength(30)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("release")
        .setDescription("現在のペットを自然に返してリセットします（要管理者権限）"),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) {
      await interaction.reply({
        content: "このコマンドはサーバー内でのみ使用できます。",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "gallery") {
      const currentPet = getGuildPet(interaction.guildId);
      await interaction.reply({
        embeds: [
          buildPetGalleryEmbed(
            interaction.guild?.name ?? "サーバー",
            interaction.guildId,
            currentPet,
          ),
        ],
      });
      return;
    }

    if (sub === "adopt") {
      const existing = getGuildPet(interaction.guildId);
      if (existing) {
        await interaction.reply({
          content: `🐾 このサーバーにはすでに **${existing.name}**（Lv.${existing.level}）がいます！\`/pet show\` で様子を見てあげてください。`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const name = interaction.options.getString("name", true).trim();
      if (!name) {
        await interaction.reply({
          content: "⚠️ ペットの名前を入力してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const species = (interaction.options.getString("species") ??
        "cat") as GuildPetSpecies;
      const pet = createInitialGuildPet(interaction.guildId, name, species);
      setGuildPet(pet);

      const gen = getGuildPetHallOfFame(interaction.guildId).length + 1;
      const shinyNotice = pet.isShiny
        ? " 🌟 **超レア！色違いのタマゴが誕生しました！！**"
        : "";
      await interaction.reply(
        buildPetMessagePayload(
          pet,
          `🥚 **第${gen}世代** **${pet.name}**（${PET_SPECIES_LABELS[species]}）をお迎えしました！みんなで育てよう！${shinyNotice}`,
          pet.isShiny ? "evolve" : undefined,
        ),
      );
      const sent = await interaction.fetchReply().catch(() => null);
      if (sent) {
        rememberPetPanelMessage(pet, sent.channelId, sent.id);
      }
      return;
    }

    const current = getGuildPet(interaction.guildId);
    if (!current) {
      await interaction.reply({
        content:
          "🐾 このサーバーにはまだペットがいません。`/pet adopt name:<名前>` でお迎えしましょう！",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === "room") {
      const theme = interaction.options.getString(
        "theme",
        true,
      ) as GuildPetRoomTheme;
      const decayed = applyPetDecay(current);
      const unlockedRooms = Array.from(
        new Set([...(decayed.unlockedRooms ?? []), decayed.roomTheme ?? "default", theme]),
      );
      const updated = { ...decayed, roomTheme: theme, unlockedRooms };
      setGuildPet(updated);
      await replyOrUpdatePetPanel(
        interaction,
        updated,
        `🏠 お部屋を **${PET_ROOM_LABELS[theme]}** に模様替えしました！`,
        "clean",
      );
      return;
    }

    if (sub === "buddy") {
      const buddy = interaction.options.getString(
        "character",
        true,
      ) as GuildPetBuddy;
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, buddy };
      setGuildPet(updated);
      const note =
        buddy === "none"
          ? "おともだちをお見送りしました。"
          : `🤝 **${PET_BUDDY_LABELS[buddy]}** がおともだちとして遊びに来ました！`;
      await replyOrUpdatePetPanel(interaction, updated, note);
      return;
    }

    if (sub === "color") {
      const variant = interaction.options.getString(
        "variant",
        true,
      ) as GuildPetColorVariant;
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, colorVariant: variant };
      setGuildPet(updated);
      const note =
        variant === "default"
          ? "🎨 毛色を元のカラーに戻しました！"
          : `🎨 毛色を **${PET_COLOR_LABELS[variant]}** にチェンジしました！`;
      await replyOrUpdatePetPanel(interaction, updated, note, "clean");
      return;
    }

    if (sub === "frame") {
      const style = interaction.options.getString(
        "style",
        true,
      ) as GuildPetFrame;
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, frame: style };
      setGuildPet(updated);
      const note =
        style === "none"
          ? "🖼️ フレームを外しました。"
          : `🖼️ フレームを **${PET_FRAME_LABELS[style]}** に変更しました！`;
      await replyOrUpdatePetPanel(interaction, updated, note);
      return;
    }

    if (sub === "accessory") {
      const item = interaction.options.getString(
        "item",
        true,
      ) as GuildPetAccessory;
      const decayed = applyPetDecay(current);
      const accList = [...(decayed.unlockedAccessories ?? [])];
      if (item !== "none" && !accList.includes(item)) {
        accList.push(item);
      }
      const updated = { ...decayed, accessory: item, unlockedAccessories: accList };
      setGuildPet(updated);
      const note =
        item === "none"
          ? "アクセサリーを外しました。"
          : `✨ **${PET_ACCESSORY_LABELS[item]}** を装備しました！（タマゴから孵化すると表示されます）`;
      await replyOrUpdatePetPanel(interaction, updated, note);
      return;
    }

    if (sub === "decor") {
      const item = interaction.options.getString("item", true) as GuildPetDecor;
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, decor: item };
      setGuildPet(updated);
      const note =
        item === "none"
          ? "お部屋の家具を片付けました。"
          : `🛋️ お部屋に **${PET_DECOR_LABELS[item]}** を飾りました！`;
      await replyOrUpdatePetPanel(interaction, updated, note);
      return;
    }

    if (sub === "season") {
      const effect = interaction.options.getString(
        "effect",
        true,
      ) as GuildPetSeason;
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, season: effect };
      setGuildPet(updated);
      await replyOrUpdatePetPanel(
        interaction,
        updated,
        `🗓️ 季節演出を **${PET_SEASON_LABELS[effect]}** に変更しました！`,
      );
      return;
    }

    if (sub === "gift") {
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
        return;
      }
      await replyOrUpdatePetPanel(
        interaction,
        res.pet,
        res.eventMessage,
        res.evolved ? "evolve" : "feed",
      );
      return;
    }

    if (sub === "game") {
      const advBlock = getActiveAdventureBlockReason(current);
      if (advBlock) {
        await interaction.reply({
          content: advBlock,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const mode = (interaction.options.getString("mode") ??
        "rps") as PetGameMode;
      const decayed = applyPetDecay(current);
      setGuildPet(decayed);
      const promptMsg =
        mode === "treasure"
          ? `🎁 **${decayed.name}** が 3 つの宝箱を隠したよ！大当たりの宝箱を当ててみよう！（1分クールダウン）`
          : `🎲 **${decayed.name}** とじゃんけん勝負！出す手を下のボタンから選んでね！（1分クールダウン）`;
      const payload = buildPetMessagePayload(decayed, promptMsg);
      await interaction.reply({
        embeds: payload.embeds,
        files: payload.files,
        components: buildPetGameComponents(mode, interaction.user.id),
      });
      return;
    }

    if (sub === "talk") {
      const userMessage = interaction.options.getString("message", true).trim();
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
        await interaction.editReply(
          buildPetMessagePayload(res.pet, notice),
        );
      } catch (error) {
        console.error("Gemini API error (/pet talk):", error);
        await interaction.editReply(formatErrorMessage(error));
      }
      return;
    }

    if (sub === "adventure") {
      const userName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;

      // すでに冒険から帰還済みならそのまま結果受取
      if (current.activeAdventure && Date.now() >= current.activeAdventure.endsAt) {
        const claimRes = claimPetAdventure(current, interaction.user.id, userName);
        if (claimRes.ok && claimRes.pet) {
          await replyOrUpdatePetPanel(
            interaction,
            claimRes.pet,
            claimRes.eventMessage,
            claimRes.evolved ? "evolve" : "play",
          );
          return;
        }
      }

      const courseId = (interaction.options.getString("course") ??
        "park") as GuildPetAdventureCourse;
      const startRes = startPetAdventure(
        current,
        courseId,
        interaction.user.id,
        userName,
      );
      if (!startRes.ok || !startRes.pet || !startRes.course) {
        await interaction.reply({
          content: `⏳ ${startRes.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const returnUnix = Math.floor(startRes.pet.activeAdventure!.endsAt / 1000);
      await replyOrUpdatePetPanel(
        interaction,
        startRes.pet,
        `🎒 **${userName}** さんが **${startRes.pet.name}** を **${startRes.course.emoji} ${startRes.course.name}（${startRes.course.durationLabel}）** へ送り出しました！\n帰還予定: <t:${returnUnix}:R>（帰還したら「🎁 帰還を受け取る」ボタンまたは \`/pet adventure\` で報酬受取！）`,
        "play",
      );
      return;
    }

    if (sub === "heal") {
      const decayed = applyPetDecay(current);
      const userName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;
      const res = healGuildPet(decayed, interaction.user.id, userName);
      if (!res.ok || !res.pet) {
        await interaction.reply({
          content: res.reason ?? "⚠️ いまは元気いっぱいです！",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await replyOrUpdatePetPanel(
        interaction,
        res.pet,
        res.eventMessage,
        res.evolved ? "evolve" : "clean",
      );
      return;
    }

    if (sub === "treat") {
      const treatId = interaction.options.getString("item", true) as PetTreatId;
      const userName =
        interaction.member && "displayName" in interaction.member
          ? interaction.member.displayName
          : interaction.user.displayName || interaction.user.username;
      const res = givePetTreat(current, treatId, interaction.user.id, userName);
      if (!res.ok || !res.pet) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await replyOrUpdatePetPanel(
        interaction,
        res.pet,
        res.eventMessage,
        res.evolved ? "evolve" : "feed",
      );
      return;
    }

    if (sub === "achievements") {
      const decayed = applyPetDecay(current);
      setGuildPet(decayed);
      await interaction.reply({
        embeds: [buildPetAchievementsEmbed(decayed)],
      });
      return;
    }

    if (sub === "personality") {
      const decayed = applyPetDecay(current);
      setGuildPet(decayed);
      await interaction.reply({
        embeds: [buildPetPersonalityEmbed(decayed)],
      });
      return;
    }

    if (sub === "weather") {
      const areaKey = interaction.options.getString("area") ?? undefined;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const decayed = applyPetDecay(current);
      const res = await syncGuildPetWeather(decayed, interaction.channelId, {
        areaKey,
        force: true,
      });
      if (!res.pet.weatherCondition) {
        await interaction.editReply(
          "⚠️ 天気情報の取得に失敗しました。少し時間をおいて再度お試しください。",
        );
        return;
      }
      const w = PET_WEATHER_INFO[res.pet.weatherCondition];
      const areaName = res.area?.name ?? res.pet.weatherAreaKey ?? "連動地域";
      await replyOrUpdatePetPanel(
        interaction,
        res.pet,
        `${w.emoji} **天気連動（${areaName}）**: 現在は **${w.label}** です！\n✨ ${w.bonusSummary}`,
      );
      return;
    }

    if (sub === "graduate") {
      const hasAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!hasAdmin) {
        await interaction.reply({
          content: "🔐 ペットの殿堂入り（卒業）にはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const res = graduateGuildPet(current);
      if (!res.ok || !res.entry) {
        await interaction.reply({
          content: `⚠️ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const e = res.entry;
      await interaction.reply({
        content: [
          `🏆 **祝・殿堂入り！！（第${e.generation}世代）**`,
          `${e.stageEmoji} **${e.name}**（${e.stageTitle}${e.isShiny ? " ✨色違い" : ""} / **Lv.${e.level}**）が立派に成長し、殿堂入りギャラリーへ刻まれました！`,
          `• 一緒に過ごした日数: **${e.daysTogether} 日間** / 総お世話: **${e.totalCare} 回** / 冒険帰還: **${e.adventureCount} 回**`,
          e.mvpCarerName
            ? `• 🥇 MVP 飼育員: **${e.mvpCarerName}** さん（${e.mvpCarerCount ?? 0}回）`
            : "",
          `✨ \`/pet gallery\` でいつでも振り返れます。また \`/pet adopt\` で **第${e.generation + 1}世代** のタマゴをお迎えしましょう！`,
        ]
          .filter(Boolean)
          .join("\n"),
      });
      return;
    }

    if (sub === "rename") {
      const nextName = interaction.options.getString("name", true).trim();
      if (!nextName) {
        await interaction.reply({
          content: "⚠️ 新しい名前を入力してください。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const decayed = applyPetDecay(current);
      const updated = { ...decayed, name: nextName.slice(0, 30) };
      setGuildPet(updated);
      await replyOrUpdatePetPanel(
        interaction,
        updated,
        `✏️ 名前を **${updated.name}** に変更しました！`,
      );
      return;
    }

    if (sub === "release") {
      const hasAdmin =
        interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
        interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!hasAdmin) {
        await interaction.reply({
          content:
            "🔐 ペットを自然に返すにはサーバー管理権限が必要です。",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      removeGuildPet(interaction.guildId);
      await interaction.reply({
        content: `🌿 **${current.name}**（Lv.${current.level}）を自然へ見送りました。また新しいタマゴを \`/pet adopt\` でお迎えできます。`,
      });
      return;
    }

    // show
    await interaction.deferReply();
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
    const weatherSynced = await syncGuildPetWeather(
      anniv.pet,
      interaction.channelId,
    );
    const homecoming = checkPetHomecomingVisit(weatherSynced.pet);
    const showNotice = [
      anniv.eventMessage,
      homecoming.justArrived ? homecoming.eventMessage : undefined,
    ]
      .filter(Boolean)
      .join("\n\n");
    await interaction.editReply(
      buildPetMessagePayload(
        homecoming.pet,
        showNotice || undefined,
        anniv.celebrated
          ? "celebrate"
          : homecoming.justArrived
            ? "play"
            : undefined,
      ),
    );
    const sent = await interaction.fetchReply().catch(() => null);
    if (sent) {
      rememberPetPanelMessage(homecoming.pet, sent.channelId, sent.id);
    }
  },
};
