import {
  MessageFlags,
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
    .setDescription("このBotでできることやコマンド一覧を表示します")
    .addBooleanOption((option) =>
      option
        .setName("public")
        .setDescription("チャンネル全員に見えるように表示する（省略時は自分のみ表示）")
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const isPublic = interaction.options.getBoolean("public") ?? false;
    const model = getChannelModel(interaction.channelId);
    const persona = getChannelPersona(interaction.channelId);
    const thinkingKey = getChannelThinkingLevelKey(interaction.channelId);

    const embed = new EmbedBuilder()
      .setColor(0x4285f4)
      .setTitle("🤖 AI Assistant ヘルプ")
      .setDescription(
        "Google Gemini を使って会話・検索・要約・翻訳・ゲームができる Bot です。",
      )
      .addFields(
        {
          name: "💬 会話・ファイル解析",
          value: [
            "• **`@メンション` / リプライ**: そのまま話しかけて連続会話",
            "• **`/ask prompt [file]`**: 質問＆ファイル解析（画像 / PDF / テキスト / コード）",
            "• **`/thread [title] [prompt]`**: メンション不要で会話できる専用スレッドを作成",
          ].join("\n"),
        },
        {
          name: "🔍 調査・要約・通知",
          value: [
            "• **`/search query`**: Google 検索で最新情報を出典リンク付きで調査",
            "• **`/url url [prompt] [style]`**: Web 記事・ドキュメント（YouTube も自動対応）を読み込んで要約＆質問",
            "• **`/yt url [style] [prompt]`**: YouTube 動画の要点まとめ＆クリック可能なタイムスタンプ一覧を抽出",
            "• **`/summarize [count] [focus]`**: 直近 5〜100 件の会話を要約",
            "• **`/remind add|list|cancel`**: 単発＆繰り返し（`30m`, `毎日 22:00`, `毎週月曜 09:00`, `毎月25日` 等）のリマインダー通知",
            "• **`/digest set|status|now|off`**: 毎日指定時刻に最新ニュース・天気を自動投稿",
          ].join("\n"),
        },
        {
          name: "🎮 AI ゲーム（パーティー・協力）",
          value: [
            "• **`/ogiri start|stats|cancel`**: AI 審査員の大喜利バトル（テキスト・写真で一言）",
            "• **`/ranking start|stats|cancel`**: みんなでランキング（メンバー／項目／親当て）",
            "• **`/synchro start|stats|cancel`**: 以心伝心・全員一致／全員バラバラチャレンジ",
            "• **`/codenames start|cancel`**: コードネーム風・AIスパイマスター協力推理",
            "• **`/ito start|cancel`**: ito 風・価値観合わせ協力ゲーム（1〜100）",
            "• **`/justone start|cancel`**: ジャストワン風・かぶり禁止ヒント協力ゲーム",
            "• **`/bluff start|cancel`**: たほいや（嘘の辞書当て＆騙し合い）",
            "• **`/quiz topic [difficulty] [seconds]`**: 複数人参加の 4 択クイズ",
            "• **`/anison start|cancel`**: 30秒試聴音源で当てるアニソン 4 択クイズ",
            "• **`/intro start|cancel`**: ジャンル自由＆アーティスト縛りの 30 秒試聴イントロドン",
            "• **`/nazo start|cancel`**: ひらめき謎解き・なぞなぞ早押し",
          ].join("\n"),
        },
        {
          name: "🕵️ AI ゲーム（推理・バトル・創作）",
          value: [
            "• **`/wordwolf start|cancel`**: ボタン式ワードウルフ（3〜10人）",
            "• **`/insider start|cancel`**: インサイダーゲーム（お題推理＋黒幕当て）",
            "• **`/turing start|cancel`**: AI なりすまし当てゲーム（AI を見抜け）",
            "• **`/akinator start|hint|giveup`**: 20 の質問推理ゲーム（専用スレッド）",
            "• **`/turtle start|hint|giveup`**: ウミガメのスープ（水平思考クイズ）",
            "• **`/rpg start|status|end`**: AI GM のミニ TRPG（1d20 ダイス＆HP管理）",
            "• **`/survival [theme]`**: 極限シチュエーション＋持ち物 3 つ審査",
            "• **`/battle fighter1 fighter2 [stage] [style]`**: 架空バトル実況",
            "• **`/lovestory person1 person2 [genre] [setting]`**: 2人の創作ラブストーリーを執筆",
            "• **`/profile [user] [style]`**: サーバー内の発言からキャラ紹介カードを自動生成",
            "• **`/appraise image [appraiser] [note]`**: AIなんでも鑑定団（写真・スクショ査定）",
            "• **`/leaderboard [user]`**: 大喜利・ランキング・シンクロ横断の総合ゲームランキング",
            "• **`/fortune [focus]`**: 1日1回引ける AI おみくじ（ラッキーアイテム・助言付き）",
            "• **`/team split|order|pick`** / **`/dice [expression]`**: VCメンバーのチーム分け・順番決め・高機能ダイス",
          ].join("\n"),
        },
        {
          name: "⚙️ 設定・管理",
          value: [
            "• **`/persona [preset] [custom]`**: キャラ・役割を切り替え",
            "• **`/thinking [level]`**: 思考レベル（Low / Medium / High）を切り替え",
            "• **`/model [preset] [custom]`**: 使用する Gemini モデルを切り替え",
            "• **`/memory add|list|remove|clear`**: チャンネルの前提知識・メモを記憶",
            "• **`/mute on|off|list`**: お知らせチャンネル等での Bot 反応をミュート／解除",
            "• **`/guard on|off|status`**: 設定系コマンドをサーバー管理者・オーナー限定に切替",
            "• **`/translate-bridge on|off|status`**: チャンネル投稿を自動で双方向翻訳リプライ",
            "• **`/admin logs|diag`**: Bot オーナー専用のログ確認＆稼働診断（ephemeral）",
            "• **`/reset`**: 会話履歴リセット / **`/status`**: 稼働状況＆使用量 / **`/usage now|notify`**: 使用量レポート＆定期通知 / **`/help`**: ヘルプ",
          ].join("\n"),
        },
        {
          name: "🖱️ 右クリックメニュー & 🌐 リアクション翻訳",
          value: [
            "• **右クリック →「アプリ」**: 「要約する」「分かりやすく解説」「日英自動翻訳」「音声を文字起こし＆要約」（自分のみ表示）",
            "• **🎙️ ボイスメッセージ自動文字起こし**: ボイスメッセージ投稿や音声ファイル（`.mp3`/`.ogg`/`.wav`/`.m4a`）へのメンションで自動文字起こし＆要点まとめ",
            "• **国旗リアクション**: 🇯🇵 🇺🇸 🇬🇧 🇰🇷 🇨🇳 🇹🇼 🇫🇷 🇩🇪 🇪🇸 🇮🇹 🇵🇹 🇧🇷 🇷🇺 で自動翻訳",
            "• **⭐ 名言クリップ（`/quote random|list|config`）**: ⭐ リアクションが一定数つくとサーバー名言集に自動保存",
          ].join("\n"),
        },
        {
          name: "📌 このチャンネルの現在設定",
          value: `モデル: \`${model}\` / キャラ: **${persona.label}** / 思考: **${THINKING_LEVEL_LABELS[thinkingKey]}**`,
        },
      );

    await interaction.reply({ embeds: [embed], flags: isPublic ? undefined : MessageFlags.Ephemeral });
  },
};
