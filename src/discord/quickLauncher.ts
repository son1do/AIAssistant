import {
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { askGeminiStream } from "../gemini.js";
import {
  THINKING_LEVEL_LABELS,
  getChannelMemories,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
  getHistory,
} from "../state.js";
import { splitMessage } from "../utils.js";
import {
  buildReplyActionComponents,
  registerReplyActionContext,
} from "./replyActions.js";
import { formatErrorMessage } from "./stream.js";

export const LAUNCHER_BTN_ASK = "launcher_ask";
export const LAUNCHER_BTN_GAMES = "launcher_games";
export const LAUNCHER_BTN_SETTINGS = "launcher_settings";
export const LAUNCHER_BTN_HELP = "launcher_help";
export const LAUNCHER_MODAL_ASK = "launcher_ask_modal";
const LAUNCHER_INPUT_PROMPT = "launcher_prompt_input";

export function buildQuickLauncherPayload(channelId: string): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const model = getChannelModel(channelId);
  const persona = getChannelPersona(channelId);
  const thinkingKey = getChannelThinkingLevelKey(channelId);

  const embed = new EmbedBuilder()
    .setColor(0x4285f4)
    .setTitle("⚡ クイックランチャー")
    .setDescription(
      "ご用件をボタンから選ぶか、そのまま **`@メンション + メッセージ`** で話しかけてください！",
    )
    .addFields({
      name: "📌 このチャンネルの現在設定",
      value: `モデル: \`${model}\` / キャラ: **${persona.label}** / 思考: **${THINKING_LEVEL_LABELS[thinkingKey]}**`,
    })
    .setFooter({ text: "ボタンを押すとメニューや質問フォームが開きます" });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(LAUNCHER_BTN_ASK)
      .setLabel("質問する")
      .setEmoji("💬")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(LAUNCHER_BTN_GAMES)
      .setLabel("ゲームを選ぶ")
      .setEmoji("🎮")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(LAUNCHER_BTN_SETTINGS)
      .setLabel("設定を見る")
      .setEmoji("⚙️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(LAUNCHER_BTN_HELP)
      .setLabel("主要コマンド")
      .setEmoji("📖")
      .setStyle(ButtonStyle.Secondary),
  );

  return {
    embeds: [embed],
    components: [row],
  };
}

export function buildQuickLauncherGamesEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x34a853)
    .setTitle("🎮 AI ゲーム一覧（おすすめショートカット）")
    .setDescription("気になるゲームのコマンドをそのまま入力して始められます！")
    .addFields(
      {
        name: "🎉 みんなでワイワイ（パーティー・協力）",
        value: [
          "• `/ogiri start` — AI 審査員の大喜利バトル（写真で一言対応）",
          "• `/ranking start` — みんなでランキング＆親当てゲーム",
          "• `/synchro start` — 以心伝心・全員一致チャレンジ",
          "• `/codenames start` — AI スパイマスター協力推理",
          "• `/ito start` / `/justone start` / `/bluff start` — 定番ボドゲ風",
          "• `/anison start` / `/intro start` / `/quiz` — 音楽・早押しクイズ",
        ].join("\n"),
      },
      {
        name: "🕵️ 推理・TRPG・エンタメ",
        value: [
          "• `/wordwolf start` / `/insider start` / `/turing start` — 心理戦・正体隠匿",
          "• `/akinator start` / `/turtle start` / `/nazo start` — 推理・謎解き",
          "• `/rpg start` / `/survival` / `/battle` / `/lovestory` — 創作・冒険",
          "• `/profile` / `/appraise` — キャラ紹介カード・AIなんでも鑑定団",
        ].join("\n"),
      },
    );
}

export function buildQuickLauncherSettingsEmbed(
  channelId: string,
): EmbedBuilder {
  const model = getChannelModel(channelId);
  const persona = getChannelPersona(channelId);
  const thinkingKey = getChannelThinkingLevelKey(channelId);
  const memories = getChannelMemories(channelId);
  const historyCount = Math.floor(getHistory(channelId).length / 2);

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("⚙️ このチャンネルの現在設定")
    .addFields(
      { name: "🤖 使用モデル", value: `\`${model}\``, inline: true },
      { name: "🎭 キャラ・役割", value: `**${persona.label}**`, inline: true },
      {
        name: "🧠 思考レベル",
        value: `**${THINKING_LEVEL_LABELS[thinkingKey]}**`,
        inline: true,
      },
      {
        name: "💾 コンテキスト状況",
        value: `• 記憶メモ: **${memories.length} 件**（\`/memory list\`）\n• 会話履歴: **約 ${historyCount} 往復**（\`/reset\` でリセット）`,
      },
      {
        name: "🔧 変更コマンド",
        value:
          "`/model`・`/persona`・`/thinking`・`/memory add`・`/usage now`・`/status`",
      },
    );
}

export function buildQuickLauncherHelpEmbed(): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x4285f4)
    .setTitle("📖 よく使う主要コマンド")
    .addFields(
      {
        name: "💬 会話・調査・要約",
        value: [
          "• **`/ask prompt [file]`** — 質問＆画像・PDF・コード解析",
          "• **`/search query`** — Google 検索で最新情報を調査",
          "• **`/url url`** — Web ページを読み込んで要約・質問",
          "• **`/summarize [count]`** — チャンネルの直近会話を要約",
          "• **`/thread [title]`** — メンション不要の専用チャットスレッド作成",
        ].join("\n"),
      },
      {
        name: "⏰ 通知・管理・便利機能",
        value: [
          "• **`/remind add`** — 時間指定のリマインダー通知",
          "• **`/digest set`** — 毎日指定時刻のニュース・天気自動投稿",
          "• **`/usage now`** — Gemini API 使用量レポート＆定期通知管理",
          "• **右クリック →「アプリ」** — 要約・解説・翻訳",
          "• **国旗リアクション（🇯🇵🇺🇸🇰🇷 等）** — ワンタップ自動翻訳",
        ].join("\n"),
      },
    )
    .setFooter({ text: "全コマンドの詳細は /help で確認できます" });
}

export async function handleQuickLauncherButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("launcher_")) return false;

  if (interaction.customId === LAUNCHER_BTN_ASK) {
    const modal = new ModalBuilder()
      .setCustomId(LAUNCHER_MODAL_ASK)
      .setTitle("💬 AI に質問する");

    const promptInput = new TextInputBuilder()
      .setCustomId(LAUNCHER_INPUT_PROMPT)
      .setLabel("質問・お願いしたい内容")
      .setPlaceholder("例: 今日の晩ごはんのおすすめを3つ教えて")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1500);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(promptInput),
    );
    await interaction.showModal(modal);
    return true;
  }

  if (interaction.customId === LAUNCHER_BTN_GAMES) {
    await interaction.reply({
      embeds: [buildQuickLauncherGamesEmbed()],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (interaction.customId === LAUNCHER_BTN_SETTINGS) {
    await interaction.reply({
      embeds: [buildQuickLauncherSettingsEmbed(interaction.channelId)],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (interaction.customId === LAUNCHER_BTN_HELP) {
    await interaction.reply({
      embeds: [buildQuickLauncherHelpEmbed()],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  return false;
}

export async function handleQuickLauncherModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (interaction.customId !== LAUNCHER_MODAL_ASK) return false;

  const prompt = interaction.fields
    .getTextInputValue(LAUNCHER_INPUT_PROMPT)
    .trim();
  if (!prompt) {
    await interaction.reply({
      content: "質問内容を入力してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await interaction.deferReply();
  try {
    const channelId = interaction.channelId ?? interaction.user.id;
    const answer = await askGeminiStream(channelId, prompt, []);
    const header = `> 💬 **${interaction.user.displayName}**: ${prompt.length > 100 ? `${prompt.slice(0, 100)}…` : prompt}\n\n`;
    const chunks = splitMessage(`${header}${answer}`);
    const components = buildReplyActionComponents(interaction.user.id);
    const firstMsg = await interaction.editReply({
      content: chunks[0],
      components: chunks.length === 1 ? components : [],
    });
    let actionTargetId = firstMsg.id;
    for (let i = 1; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      const sent = await interaction.followUp({
        content: chunks[i],
        components: isLast ? components : [],
      });
      if (isLast) actionTargetId = sent.id;
    }
    registerReplyActionContext(actionTargetId, {
      userId: interaction.user.id,
      channelId,
      prompt,
    });
  } catch (error) {
    console.error("Gemini API error (quickLauncher modal):", error);
    await interaction.editReply(formatErrorMessage(error));
  }
  return true;
}
