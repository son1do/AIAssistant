import {
  ActionRowBuilder,
  type ChatInputCommandInteraction,
  ContainerBuilder,
  EmbedBuilder,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
} from "discord.js";
import {
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
  getGeminiBillingConfig,
  THINKING_LEVEL_LABELS,
} from "../state.js";
import type { SlashCommand } from "./index.js";

export type HelpCategory = "overview" | "chat" | "games" | "tools" | "admin";

export const HELP_SELECT_CUSTOM_ID = "help_category_select";

const HELP_CATEGORY_OPTIONS: Array<{
  value: HelpCategory;
  label: string;
  description: string;
  emoji: string;
}> = [
  {
    value: "overview",
    label: "総合トップ",
    description: "Bot の概要・おすすめ機能・現在設定",
    emoji: "✨",
  },
  {
    value: "chat",
    label: "会話・調査・要約",
    description: "@メンション・/ask・/search・/url・/yt・/summarize",
    emoji: "💬",
  },
  {
    value: "games",
    label: "AI ゲーム・エンタメ",
    description: "大喜利・ランキング・ワードウルフ・TRPG・おみくじ等",
    emoji: "🎮",
  },
  {
    value: "tools",
    label: "便利ツール・通知・翻訳",
    description: "リマインダー・チーム分け・ダイス・名言集・音声文字起こし",
    emoji: "🛠️",
  },
  {
    value: "admin",
    label: "設定・使用量・管理",
    description:
      "キャラ/モデル切替・記憶・ミュート・権限ガード・/usage・/admin",
    emoji: "⚙️",
  },
];

export function isHelpCategory(value: string): value is HelpCategory {
  return HELP_CATEGORY_OPTIONS.some((o) => o.value === value);
}

export function buildHelpSelectMenu(
  selected: HelpCategory,
): ActionRowBuilder<StringSelectMenuBuilder>[] {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(HELP_SELECT_CUSTOM_ID)
    .setPlaceholder("表示するカテゴリを選択してください")
    .addOptions(
      HELP_CATEGORY_OPTIONS.map((opt) =>
        new StringSelectMenuOptionBuilder()
          .setValue(opt.value)
          .setLabel(opt.label)
          .setDescription(opt.description)
          .setEmoji(opt.emoji)
          .setDefault(opt.value === selected),
      ),
    );

  return [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)];
}

function isAiDisabledForGuild(guildId?: string | null): boolean {
  const billing = getGeminiBillingConfig();
  if (!billing.enabled) return true;
  if (guildId && billing.disabledGuilds?.[guildId]) return true;
  return false;
}

export function buildHelpEmbed(
  category: HelpCategory,
  channelId: string,
  guildId?: string | null,
): EmbedBuilder {
  const aiDisabled = isAiDisabledForGuild(guildId);
  const footerText = aiDisabled
    ? "⚠️ このサーバーでは AI 課金機能停止中（無料機能のみ表示）｜下のメニューで切替"
    : "下のメニューから他のカテゴリへ切り替えられます";
  const model = getChannelModel(channelId);
  const persona = getChannelPersona(channelId);
  const thinkingKey = getChannelThinkingLevelKey(channelId);
  const currentSettingText = aiDisabled
    ? "⚠️ **AI 課金機能は現在停止中です**（無料・管理機能のみ利用可能）"
    : `モデル: \`${model}\` / キャラ: **${persona.label}** / 思考: **${THINKING_LEVEL_LABELS[thinkingKey]}**`;

  if (category === "chat") {
    if (aiDisabled) {
      return new EmbedBuilder()
        .setColor(0x9ca3af)
        .setTitle("💬 ヘルプ：会話・調査・要約（停止中）")
        .setDescription(
          "⏸️ **現在このサーバーでは Gemini API 課金機能が停止されています。**\nAI を使う会話・検索・要約・翻訳コマンドは一時的に非表示になっています。\n下のメニューから「便利ツール・通知」「設定・使用量・管理」等の無料機能を確認できます。",
        )
        .setFooter({ text: footerText });
    }
    return new EmbedBuilder()
      .setColor(0x4285f4)
      .setTitle("💬 ヘルプ：会話・調査・要約")
      .addFields(
        {
          name: "💬 会話・ファイル解析",
          value: [
            "• **`@メンション` / リプライ**: そのまま話しかけて連続会話（返信下のボタンで再生成・要約・翻訳・削除）",
            "• **`@メンション` のみ（空メンション）**: クイックランチャーを表示",
            "• **`/ask prompt [file]`**: 質問＆ファイル解析（画像 / PDF / 音声 / テキスト / コード）",
            "• **`/debug [error] [file] [language] [context]`**: エラー文やスクショから「原因・修正コード・確認コマンド」を構造化解析",
            "• **`/thread [title] [prompt]`**: メンション不要で会話できる専用スレッドを作成",
          ].join("\n"),
        },
        {
          name: "🔍 調査・要約",
          value: [
            "• **`/search query`**: Google 検索で最新情報を出典リンク付きで調査",
            "• **`/url url [prompt] [style]`**: Web 記事・ドキュメント（YouTube も自動対応）を読み込んで要約＆質問",
            "• **`/yt url [style] [prompt]`**: YouTube 動画の要点まとめ＆クリック可能なタイムスタンプ一覧を抽出",
            "• **`/summarize [count] [focus]`**: 直近 5〜100 件の会話を要約",
          ].join("\n"),
        },
      )
      .setFooter({ text: footerText });
  }

  if (category === "games") {
    if (aiDisabled) {
      return new EmbedBuilder()
        .setColor(0x34a853)
        .setTitle("🎮 ヘルプ：ゲーム・エンタメ（無料機能）")
        .setDescription(
          "⏸️ このサーバーでは AI 課金機能が停止中のため、AI を使わずに遊べる機能のみ表示しています。",
        )
        .addFields({
          name: "🎉 利用可能なゲーム・エンタメ",
          value: [
            "• **`/anison start|cancel`**: 30秒試聴音源で当てるアニソン 4 択クイズ",
            "• **`/intro start|cancel`**: ジャンル自由＆アーティスト縛りの 30 秒試聴イントロドン",
            "• **`/leaderboard [user]`**: 大喜利・ランキング・シンクロ横断の総合ゲームランキング",
            "• **`/pet show|adopt|rename|release`**: サーバーみんなで餌やり・遊び・お掃除して進化させる共有ペット",
            "• **`/coin` / `/gacha` / `/bet`**: コイン・カスタムロール＆称号・50連UR天井ガチャ・勝敗予想ベット",
            "• **`/dice [expression] [reason] [secret]`**: 高機能ダイス（`2d6+3` / `4d6kh3` / `1d100<=60`）",
            "• **`/team split|order|pick`**: VC 参加者や指定メンバーのチーム分け・順番決め・抽選",
          ].join("\n"),
        })
        .setFooter({ text: footerText });
    }
    return new EmbedBuilder()
      .setColor(0x34a853)
      .setTitle("🎮 ヘルプ：AI ゲーム・エンタメ")
      .addFields(
        {
          name: "🎉 パーティー・協力ゲーム",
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
          name: "🕵️ 推理・バトル・創作・お楽しみ",
          value: [
            "• **`/wordwolf start|cancel`**: ボタン式ワードウルフ（3〜10人）",
            "• **`/insider start|cancel`**: インサイダーゲーム（お題推理＋黒幕当て）",
            "• **`/turing start|cancel`**: AI なりすまし当てゲーム（AI を見抜け）",
            "• **`/akinator start|hint|giveup`**: 20 の質問推理ゲーム（専用スレッド）",
            "• **`/turtle start|hint|giveup`**: ウミガメのスープ（水平思考クイズ）",
            "• **`/rpg start|status|end`**: AI GM のミニ TRPG（1d20 ダイス＆HP管理）",
            "• **`/survival [theme]`**: 極限シチュエーション＋持ち物 3 つ審査",
            "• **`/battle fighter1 fighter2 [stage] [style]`**: 架空バトル実況",
            "• **`/debate topic [side_a] [side_b] [style]`**: AI 討論バトル＆ボタン勝敗投票",
            "• **`/lovestory person1 person2 [genre] [setting]`**: 2人の創作ラブストーリーを執筆",
            "• **`/profile [user] [style]`**: サーバー内の発言からキャラ紹介カードを自動生成",
            "• **`/appraise image [appraiser] [note]`**: AIなんでも鑑定団（写真・スクショ査定）",
            "• **`/leaderboard [user]`**: 大喜利・ランキング・シンクロ横断の総合ゲームランキング",
            "• **`/pet show|adopt|rename|release`**: サーバーみんなで餌やり・遊び・お掃除して進化させる共有ペット",
            "• **`/coin` / `/gacha` / `/bet`**: コイン・カスタムロール＆称号・50連UR天井ガチャ・勝敗予想ベット",
            "• **`/fortune [focus]`**: 1日1回引ける AI おみくじ（ラッキーアイテム・助言付き）",
          ].join("\n"),
        },
      )
      .setFooter({ text: "下のメニューから他のカテゴリへ切り替えられます" });
  }

  if (category === "tools") {
    const monitorLines = [
      "• **`/remind add|list|cancel`**: 単発＆繰り返し（`30m`, `毎日 22:00`, `毎週月曜 09:00`, `毎月25日` 等）のリマインダー通知",
      ...(aiDisabled
        ? []
        : [
            "• **`/digest set|status|now|off`**: 毎日指定時刻に最新ニュース・天気を自動投稿",
          ]),
      "• **`/watch add|list|remove|check`**: YouTube 新着動画・Twitch 配信開始を自動通知",
      "• **`/github add|list|remove|check`**: GitHub リポジトリの最新リリース・新着 PR を自動通知",
      "• **`/rss add|list|remove|check`**: ブログ・Zenn・Qiita・note 等の RSS 新着を通知",
      "• **`/steam check|watch|list|remove|poll`**: Steam ゲームの価格確認＆セール・最安値・無料配布を自動通知",
      "• **`/weather now|alert-set|alert-status|alert-off`**: 天気・毎朝の 1 日傘予報＆気象庁警報の自動通知",
      "• **`/quake latest|alert-set|alert-status|alert-off`**: 気象庁／P2P地震情報の最新確認＆震度別リアルタイム速報",
      "• **`/train now|alert-add|alert-list|alert-remove`**: 電車遅延・運行情報の確認＆通勤時間帯の異常時自動通知",
      "• **`/price now|alert-add|alert-list|alert-remove`**: 為替・株価・仮想通貨の価格確認＆到達アラート",
    ];
    const utilityLines = [
      "• **`/schedule title candidates [note]`**: 調整さん風・候補日の ○△× 日程調整＆最適日ハイライト",
      "• **`/event create|list|cancel`**: 参加 / 未定 / 欠席ボタン付きイベント募集＆前日・1時間前自動リマインド",
      "• **`/recruit create|list|close`**: 「Apex @2」「雑談VC @3」等のボタン式募集カード（参加・補欠・キャンセル＆満員時に自動全員メンション）",
      ...(aiDisabled
        ? []
        : [
            "• **`/trip destination [days] [budget] [style]`**: 行き先・日数・予算・好みから時間割付き旅行モデルコースを作成",
          ]),
      "• **`/birthday set|remove|list|config|channel|off`**: 誕生日登録＆当日の朝にお祝いメッセージを自動投稿",
      "• **`/countdown add|list|remove`**: 発売日・旅行・試験・荷物到着日のカウントダウン＆節目・毎朝通知",
      "• **`/team split|order|pick`**: VC 参加者や指定メンバーのチーム分け・順番決め・抽選",
      "• **`/dice [expression] [reason] [secret]`**: 高機能ダイス（`2d6+3` / `4d6kh3` / `1d100<=60`）",
      "• **`/quote random|list|remove|config`**: ⭐ リアクションで保存されたサーバー名言集",
      "• **`/recap now|auto-set|auto-status|auto-off`**: サーバー月間ハイライト新聞",
      "• **`/rank me|top|rewards|config|reward-set`**: 発言・ゲーム参加で貯まるレベル・XP・称号＆自動ロール解放",
    ];
    const fields = [
      {
        name: "⏰ 自動通知・監視・アラート",
        value: monitorLines.join("\n"),
      },
      {
        name: "🛠️ 日程・パーティー・誕生日・名言集",
        value: utilityLines.join("\n"),
      },
    ];
    if (!aiDisabled) {
      fields.push({
        name: "🎙️ 音声・翻訳・右クリックメニュー",
        value: [
          "• **🎙️ ボイスメッセージ自動文字起こし**: ボイスメッセージ投稿や音声ファイル（`.mp3`/`.ogg`/`.wav`/`.m4a`）へのメンションで自動文字起こし＆要点まとめ",
          "• **`/translate-bridge on|off|status`**: チャンネル投稿を自動で双方向翻訳リプライ",
          "• **`/tts join|leave|voice|dict|config|status`**: VC に接続して VC 内チャットや指定チャンネルを音声読み上げ（無料ローカル / Gemini AI / VOICEVOX 対応）",
          "• **`/sfx panel|play`**: 拍手・ドラムロール・ファンファーレ・クイズ正解/不正解音など全 10 種の効果音をボタン 1 つで VC に再生するサウンドボード",
          "• **`/ambient panel|play|stop`**: 雨音・焚き火・カフェ雑音・Lo-Fi・波の音をシームレスループ再生する作業通話向け環境音プレイヤー",
          "• **国旗リアクション**: 🇯🇵 🇺🇸 🇬🇧 🇰🇷 🇨🇳 🇹🇼 🇫🇷 🇩🇪 🇪🇸 🇮🇹 🇵🇹 🇧🇷 🇷🇺 で自動翻訳",
          "• **右クリック →「アプリ」**: 「要約する」「分かりやすく解説」「日英自動翻訳」「🏺 画像を鑑定する」「🙏 ありがとうを送る」",
        ].join("\n"),
      });
    }
    return new EmbedBuilder()
      .setColor(0xfbbc04)
      .setTitle(
        aiDisabled
          ? "🛠️ ヘルプ：便利ツール・通知（無料機能）"
          : "🛠️ ヘルプ：便利ツール・通知・翻訳",
      )
      .addFields(fields)
      .setFooter({ text: footerText });
  }

  if (category === "admin") {
    const adminFields = [
      ...(aiDisabled
        ? []
        : [
            {
              name: "🎛️ チャンネル設定・記憶",
              value: [
                "• **`/persona [preset] [custom]`**: キャラ・役割を切り替え",
                "• **`/thinking [level]`**: 思考レベル（Low / Medium / High）を切り替え",
                "• **`/model [preset] [custom]`**: 使用する Gemini モデルを切り替え",
                "• **`/memory add|list|remove|clear`**: チャンネルの前提知識・メモを記憶",
                "• **`/reset`**: このチャンネルの会話履歴をリセット",
              ].join("\n"),
            },
          ]),
      {
        name: "🛡️ モデレーション・サーバー運営",
        value: [
          "• **`/mute on|off|list`**: お知らせチャンネル等での Bot 反応をミュート／解除",
          "• **`/guard on|off|status`**: 設定系コマンドをサーバー管理者・オーナー限定に切替",
          "• **`/rolepanel create`**: ボタン 1 つでロールを付け外しできるパネルを作成（要ロール管理権限）",
          "• **`/audit set|status|off`**: メッセージ削除・編集履歴を指定チャンネルへ静かに記録",
          "• **`/automod on|status|off`**: 短時間連投スパム・外部 Discord 招待リンクを自動検知＆警告",
          "• **`/tempvc setup|status|off`**: 「＋部屋を作る」VC 入室で一時部屋を自動作成＆全員退出で自動削除",
          "• **`/ticket panel|status`**: 本人と管理者だけの問い合わせプライベートスレッド作成＆ログ保存",
          "• **`/purge count [user] [bots_only] [contains]`**: 指定件数・特定ユーザー・Bot 投稿を一括掃除（ピン留め保護）",
          "• **`/sticky set|status|off`**: 会話が流れても常にチャンネル最下部へ案内メッセージを自動再掲",
          "• **`/welcome set|test|status|off`**: 新規参加時の自動挨拶・初期ロール自動付与・退出メッセージ",
          "• **`/verify panel`**: ルール同意ボタン（計算クイズ認証対応）で認証ロールを付与",
          "• **`/suggest post|setup|list|status|off`**: 匿名対応の意見箱＆👍/👎投票＋管理者ステータス更新",
          "• **`/qa ask|setup|panel|list`**: 匿名質問箱・マシュマロ（匿名送信＆ボタン回答で綺麗な Q&A カード公開）",
          "• **`/trigger add|list|toggle|remove`**: 「おはよう」「草」等のキーワード自動リアクション＆自動一言応答（クールダウン付き）",
        ].join("\n"),
      },
      {
        name: "📊 統計・使用量・システム診断",
        value: [
          "• **`/stats [period] [public]`**: 過去 7日/30日 のチャンネル別発言数・アクティブ時間帯・盛り上がり推移グラフ",
          "• **`/emojistats ranking|unused|reset [type]`**: カスタム絵文字・スタンプ利用ランキング＆未使用一覧（枠整理用）",
          "• **`/status`**: 稼働状況・Ping・メモリ・今日/今月の使用量を表示",
          "• **`/usage now|export|notify`**: 使用量レポート・CSV 出力・定期通知を管理",
          "• **`/gemini on|off|status`**: Gemini API（課金が発生する AI 機能）を一括で有効化／無効化・状態確認",
          "• **`/admin logs|diag|presence`**: Bot オーナー専用のログ確認・稼働診断・Bot ステータス表示切替（ephemeral）",
        ].join("\n"),
      },
      {
        name: "📌 このチャンネルの現在設定",
        value: currentSettingText,
      },
    ];
    return new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("⚙️ ヘルプ：設定・使用量・管理")
      .addFields(adminFields)
      .setFooter({ text: footerText });
  }

  // overview (デフォルト)
  if (aiDisabled) {
    return new EmbedBuilder()
      .setColor(0x4285f4)
      .setTitle("🤖 AI Assistant ヘルプ（総合トップ）")
      .setDescription(
        "⚠️ **現在このサーバーでは Gemini API 課金機能が停止中のため、AI 系コマンドは非表示になっています。**\n通知・監視・誕生日・イベント・コイン・ペット等の無料機能は引き続き利用できます。",
      )
      .addFields(
        {
          name: "✨ 利用できる主な無料機能",
          value: [
            "• **`/birthday`** / **`/event`** / **`/recruit`** / **`/schedule`** / **`/countdown`** — 誕生日・イベント・募集・日程調整",
            "• **`/remind`** / **`/monitor`** — リマインダー＆YouTube/Twitch/天気/地震/電車/価格監視",
            "• **`/coin`** / **`/gacha`** / **`/pet`** / **`/rank`** / **`/anison`** — コイン・ガチャ・ペット・ランク・アニソン",
            "• **`/mod`** / **`/welcome`** / **`/ticket`** / **`/tempvc`** — サーバー管理・自動化",
          ].join("\n"),
        },
        {
          name: "📚 カテゴリ一覧（下のメニューで切替）",
          value: HELP_CATEGORY_OPTIONS.slice(1)
            .map((o) => `• ${o.emoji} **${o.label}** — ${o.description}`)
            .join("\n"),
        },
        {
          name: "📌 このサーバーの状態",
          value: currentSettingText,
        },
      )
      .setFooter({ text: footerText });
  }
  return new EmbedBuilder()
    .setColor(0x4285f4)
    .setTitle("🤖 AI Assistant ヘルプ（総合トップ）")
    .setDescription(
      "Google Gemini を使って会話・検索・要約・翻訳・音声文字起こし・20種以上の AI ゲームが遊べる Bot です。\n下のドロップダウンメニューから見たいカテゴリを選んでください！",
    )
    .addFields(
      {
        name: "✨ まずはここから",
        value: [
          "• **`@メンション + メッセージ`** — そのまま AI と会話（空メンションでクイックランチャー）",
          "• **`/ask`** / **`/search`** / **`/yt`** — 質問・Google 検索・YouTube 動画要約",
          "• **`/ogiri start`** / **`/ranking start`** / **`/fortune`** — 人気ゲーム＆おみくじ",
          "• **🎙️ ボイスメッセージ** / **⭐ 名言クリップ** / **🇯🇵🇺🇸 国旗翻訳** — 貼るだけ・押すだけで自動反応",
        ].join("\n"),
      },
      {
        name: "📚 カテゴリ一覧（下のメニューで切替）",
        value: HELP_CATEGORY_OPTIONS.slice(1)
          .map((o) => `• ${o.emoji} **${o.label}** — ${o.description}`)
          .join("\n"),
      },
      {
        name: "📌 このチャンネルの現在設定",
        value: currentSettingText,
      },
    )
    .setFooter({ text: "下のドロップダウンでカテゴリを切り替えられます" });
}

export function buildHelpV2Payload(
  category: HelpCategory,
  channelId: string,
  guildId?: string | null,
) {
  const embedJson = buildHelpEmbed(category, channelId, guildId).toJSON();
  const container = new ContainerBuilder().setAccentColor(
    embedJson.color ?? 0x5865f2,
  );

  const headLines = [
    embedJson.title ? `### ${embedJson.title}` : "",
    embedJson.description ?? "",
  ].filter(Boolean);
  if (headLines.length > 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        headLines.join("\n\n").slice(0, 3800),
      ),
    );
  }

  const fields = embedJson.fields ?? [];
  if (fields.length > 0) {
    container.addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    );
    for (const f of fields) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `**${f.name}**\n${f.value}`.slice(0, 3800),
        ),
      );
    }
  }

  const selectRows = buildHelpSelectMenu(category);
  container
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(
      ...(selectRows as unknown as ActionRowBuilder<MessageActionRowComponentBuilder>[]),
    );

  if (embedJson.footer?.text) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# ${embedJson.footer.text}`),
    );
  }

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function handleHelpSelectMenu(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (interaction.customId !== HELP_SELECT_CUSTOM_ID) return false;
  const selected = interaction.values[0];
  const category: HelpCategory = isHelpCategory(selected)
    ? selected
    : "overview";

  const payload = buildHelpV2Payload(
    category,
    interaction.channelId,
    interaction.guildId,
  );
  await interaction.update({
    embeds: [],
    components: payload.components,
  });
  return true;
}

export const helpCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("このBotでできることやコマンド一覧をカテゴリ別に表示します")
    .addStringOption((option) =>
      option
        .setName("category")
        .setDescription("最初に開くカテゴリ（省略時は総合トップ）")
        .addChoices(
          { name: "✨ 総合トップ", value: "overview" },
          { name: "💬 会話・調査・要約", value: "chat" },
          { name: "🎮 AI ゲーム・エンタメ", value: "games" },
          { name: "🛠️ 便利ツール・通知・翻訳", value: "tools" },
          { name: "⚙️ 設定・使用量・管理", value: "admin" },
        )
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option
        .setName("public")
        .setDescription(
          "チャンネル全員に見えるように表示する（省略時は自分のみ表示）",
        )
        .setRequired(false),
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const isPublic = interaction.options.getBoolean("public") ?? false;
    const rawCat = interaction.options.getString("category") ?? "overview";
    const category: HelpCategory = isHelpCategory(rawCat) ? rawCat : "overview";

    const payload = buildHelpV2Payload(
      category,
      interaction.channelId,
      interaction.guildId,
    );
    await interaction.reply({
      components: payload.components,
      flags: isPublic ? payload.flags : payload.flags | MessageFlags.Ephemeral,
    });
  },
};
