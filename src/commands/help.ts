import {
  EmbedBuilder,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import {
  THINKING_LEVEL_LABELS,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export const helpCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("このBotでできることやコマンド一覧を表示します"),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const model = getChannelModel(interaction.channelId);
    const persona = getChannelPersona(interaction.channelId);
    const thinkingKey = getChannelThinkingLevelKey(interaction.channelId);

    const embed = new EmbedBuilder()
      .setColor(0x4285f4)
      .setTitle("🤖 AI Assistant ヘルプ")
      .setDescription(
        "Google Gemini を使って会話・要約・翻訳・ファイル読み込みなどができる Bot です。",
      )
      .addFields(
        {
          name: "💬 会話・質問",
          value: [
            "• **`@メンション` / リプライ**: そのまま話しかけて連続会話",
            "• **`/ask prompt:<質問> [file:<ファイル>]`**: 質問・ファイル解析",
            "• **対応ファイル**: 画像（PNG/JPG/WebP/GIF）、PDF、テキスト、各種ソースコード",
          ].join("\n"),
        },
        {
          name: "🛠️ スラッシュコマンド",
          value: [
            "• **`/search query:<調べたいこと>`**: Google 検索で最新情報を出典リンク付きで調査",
            "• **`/summarize [count] [focus]`**: 直近 5〜100 件の会話を要約",
            "• **`/url url:<URL> [prompt] [style]`**: Web 記事・ドキュメントを読み込んで要約＆質問",
            "• **`/thread [title] [prompt]`**: メンション不要で会話できる専用スレッドを作成",
            "• **`/quiz topic:<テーマ> [difficulty] [seconds]`**: 複数人参加できるボタン付き 4 択クイズを出題",
            "• **`/akinator start|hint|giveup`**: AI が思い浮かべたお題を 20 の質問で当てる推理ゲーム",
            "• **`/rpg start|status|end`**: AI ゲームマスターのミニ TRPG（1d20 ダイス＆HP管理）",
            "• **`/wordwolf start|cancel`**: AI お題生成のボタン式ワードウルフ（3〜10人）",
            "• **`/turtle start|hint|giveup`**: ウミガメのスープ（水平思考クイズ・専用スレッド）",
            "• **`/battle fighter1 fighter2 [stage] [style]`**: 好きな 2 体の架空バトル実況＆勝敗判定",
            "• **`/ogiri start|cancel`**: AI 審査員が採点＆ツッコミする大喜利バトル",
            "• **`/nazo start|cancel`**: ひらめき謎解き・なぞなぞ早押しゲーム",
            "• **`/survival [theme]`**: 極限シチュエーション出題 → ボタンで持ち物 3 つを入力してサバイバル審査",
            "• **`/remind add|list|cancel`**: 指定時間（`30m`, `21:00` 等）にメンション通知",
            "• **`/digest set|status|now|off`**: 毎日指定時刻に最新ニュース・天気を自動投稿",
            "• **`/persona [preset] [custom]`**: チャンネルごとのキャラ・役割を切り替え",
            "• **`/thinking [level]`**: 思考レベル（Low / Medium / High）を切り替え",
            "• **`/model [preset] [custom]`**: 使用する Gemini モデルを切り替え",
            "• **`/memory add|list|remove|clear`**: このチャンネルの前提知識・共有メモを記憶",
            "• **`/reset`**: このチャンネル / スレッドの会話履歴をリセット",
            "• **`/status`**: Bot の稼働時間・Ping・メモリ・登録データ件数を確認",
            "• **`/help`**: このヘルプを表示",
          ].join("\n"),
        },
        {
          name: "🖱️ 右クリックメニュー（アプリ）",
          value:
            "任意のメッセージを右クリック →「アプリ」から **「要約する」「分かりやすく解説」「日英自動翻訳」** をワンクリック実行できます（結果は自分にだけ表示）。",
        },
        {
          name: "🌐 リアクション翻訳",
          value:
            "任意のメッセージに国旗絵文字（🇯🇵 🇺🇸 🇬🇧 🇰🇷 🇨🇳 🇹🇼 🇫🇷 🇩🇪 🇪🇸 🇮🇹 🇵🇹 🇧🇷 🇷🇺）でリアクションすると、その言語に自動翻訳して返信します。",
        },
        {
          name: "⚙️ このチャンネルの現在設定",
          value: [
            `• **モデル**: \`${model}\``,
            `• **キャラ**: ${persona.label}`,
            `• **思考レベル**: ${THINKING_LEVEL_LABELS[thinkingKey]}`,
          ].join("\n"),
        },
      );

    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
