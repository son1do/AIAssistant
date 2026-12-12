# Discord Gemini Bot

Discord上で Google Gemini に問い合わせできる Bot です（TypeScript / `discord.js` / `@google/genai`）。

## 主な機能

- **メンション / リプライ対応**: `@Bot 質問内容` や Bot の返信へのリプライで会話できます（テキストなしで `@Bot` のみ送信すると「質問する・ゲームを選ぶ・設定を見る・主要コマンド」のクイックランチャーを表示）
- **スラッシュコマンド**:
  - `/ask prompt:<質問> [file:<ファイル>]` — Gemini に質問（画像 / PDF / テキスト / コード添付対応）
  - `/debug [error:<エラー文>] [file:<スクショ/ログ/コード>] [language:<言語・環境>] [context:<補足>]` — エラー文やスクショ・コードを解析し、「原因・修正コード・確認コマンド・再発防止」を構造化して返答（ストリーミング＆回答アクションボタン対応）
  - `/search query:<調べたいこと>` — Google 検索で最新情報を調査し、出典リンク付きで回答
  - `/summarize [count:<件数>] [focus:<観点>]` — このチャンネルの直近 5〜100 件の会話を要約
  - `/url url:<URL> [prompt:<質問>] [style:<スタイル>]` — Web ページを読み込んで要約・質問に回答（URL Context 活用・YouTube URL も自動対応）
  - `/yt url:<YouTube URL> [style:<スタイル>] [prompt:<質問>]` — YouTube 動画の要点まとめ＆クリックして再生位置へ飛べる見どころタイムスタンプを抽出
  - `/faq ask|add|list|remove` — サーバー専用の FAQ・ルール・Wiki テキスト＆過去の名言を対象にした軽量 RAG 検索で、サーバー固有情報をもとに AI が自動回答
  - `/persona [preset:<プリセット>] [custom:<カスタム設定>] [schedule:<auto_daily|clear|status>]` — このチャンネルの Bot のキャラ・役割を切り替え＆**時間帯・曜日ごとの自動キャラ切替**（朝=爽やか / 深夜=ゆるめ / 週末=テンション高め）
  - `/thinking [level:<low/medium/high>]` — このチャンネルの思考レベルを切り替え（未指定で現在の設定を表示）
  - `/model [preset:<モデル>] [custom:<モデルID>] [auto_routing:<true|false>]` — このチャンネルの Gemini モデルを切り替え＆**AI コスト自動最適化（短文は軽量モデル・長文/複雑相談は上位モデルへ自動振分）**
  - `/memory add|list|remove|clear|suggest` — このチャンネルの前提知識・共通メモを記憶し、普段の会話や `/ask` に自動反映。`suggest` で直近の会話から大事な決定事項・予定・ルール変更を AI が抽出し、ボタン 1 つで保存可能
  - `/mod mute on|off|list` — 指定チャンネルでの Bot 反応（会話・リアクション翻訳・スラッシュコマンド）をミュート／解除（チャンネル管理権限）
  - `/mod guard on|off|status` — 設定系コマンド（`/usage`・`/model`・`/persona`・`/thinking`・`/digest set|off`・`/memory clear`・`/reset`）をサーバー管理者または Bot オーナー限定に切り替え
  - `/rolepanel create title:<タイトル> role1:<ロール> [role2..5] [description]` — ボタン 1 つでメンバー自身がロールを付け外しできるロール付与パネルを作成（管理者権限ロールや Bot より上位ロールの誤設定防止チェック付き・要 `Manage Roles` 権限）
  - `/mod audit set|status|off` — サーバー内のメッセージ削除・編集履歴を指定の管理チャンネルへメンション通知なしで静かに記録（要 `Manage Server` 権限）
  - `/mod automod on|status|off` — 短時間の大量連投スパムや外部 Discord 招待リンクを自動検知して警告（自動削除 ON/OFF・しきい値調整・`/mod audit` 連携対応・要 `Manage Server` 権限）
  - `/tempvc setup|status|off` — 「➕ 部屋を作る」ロビー VC に入室すると一時ボイスチャンネルを自動作成して移動し、全員退出したら自動削除する Join-to-Create 機能（部屋名テンプレート・人数上限・再起動時クリーンアップ対応・要 `Manage Channels` 権限）
  - `/ticket panel|status` — ボタンを押すと本人と管理者だけが見える専用プライベートスレッドを自動作成し、解決後に「閉じる」ボタンで会話ログ（`.txt`）を自動保存＆ロック・アーカイブする問い合わせ・目安箱機能（担当ロール指定・ログチャンネル／`/mod audit` 連携対応）
  - `/mod purge count:<件数> [user] [bots_only] [contains]` — 指定件数・特定ユーザー・Bot 投稿のみ・キーワード一致のメッセージを一括削除（ピン留め自動保護・14日超スキップ・`/mod audit` 連動・要 `Manage Messages` 権限）
  - `/sticky set|status|off` — 会話が流れても常にチャンネル最下部へ案内メッセージを自動再掲して固定表示するスティッキー機能（連続発言時のデバウンス待ち時間設定・古い固定メッセージ自動削除対応）
  - `/welcome set|onboarding|test|status|off` — 新規メンバー参加時の自動ウェルカム挨拶・初期ロール自動付与・退出メッセージ通知、および**新規メンバー向け対話式オンボーディング**（専用スレッド＋「自己紹介モーダル → ロール選択 → ルール確認」カード）を設定（要 `SERVER MEMBERS INTENT` 有効化）
  - `/thread-keep keep|unkeep|autoclean|status` — 重要スレッドの**アーカイブ防止（自動アクティブ維持）**と、親チャンネル配下の非アクティブスレッドを一定時間後に自動アーカイブ整理するルールを管理
  - `/verify panel role:<認証ロール> [title] [description] [challenge]` — `#ルール` チャンネル等に「✅ ルールに同意して参加」ボタンを設置し、同意したメンバーだけに認証ロールを付与（スパム Bot 対策の計算クイズ認証モード・権限昇格防止チェック付き・要 `Manage Roles` 権限）
  - `/suggest post|setup|list|status|off` — 意見箱・匿名目安箱。メンバーが要望やアイデアを投稿（匿名投稿時は投稿者名を完全非表示）すると 👍/👎 投票ボタン付きカードを作成し、管理者が「✅ 採用 / 🔎 検討中 / ❌ 見送り」をワンクリック更新可能
  - `/qa ask|setup|panel|list` — 匿名質問箱・マシュマロ。ボタン付き質問箱パネルまたはコマンドから誰でも完全匿名で質問を送信でき、宛先本人や管理者がボタンから回答すると綺麗な Q&A カードで公開
  - `/trigger add|list|toggle|remove` — キーワード自動リアクション・自動応答トリガー。「おはよう」「草」「お疲れ」等の設定ワード（部分一致／完全一致／前方一致）に対して、指定絵文字の自動リアクションや一言返信（`{user}` 展開・連打防止クールダウン付き）をサーバー別にカスタム登録可能
  - `/translate-bridge on|off|status` — 指定チャンネルの投稿を自動双方向翻訳（日⇔英 / 日⇔韓 / 日⇔中 / 英⇔韓）。**Webhook による元ユーザーのアイコン＆表示名風での翻訳投稿**（権限不足時は自動リプライへフォールバック）に対応
  - `/tts join|on|off|leave|skip|voice|config|dict|status` — Bot をボイスチャンネル（VC）へ接続し、**その VC 内のテキストチャット**（任意で別テキストチャンネルも併用可）に書かれたメッセージを自動音声読み上げ（VC 接続時は自動読み上げデフォルト OFF、`/tts on` または VC ミキサーから有効化）。デフォルトは API コスト 0 円・低遅延の **Windows 標準音声**、コマンドで **Gemini AI 音声（`gemini-2.5-flash-preview-tts`）** やローカル **VOICEVOX Engine**（`VOICEVOX_URL` 任意設定）にも切替可能（課金停止・未起動時は自動で無料ローカル音声へフォールバック）。入退出読み上げ・発言者名読み上げ・話者プリセット・速度調整・サーバー別読み方辞書・VC 無人時の自動退出に対応
  - `/sfx panel|play|jingle` — 拍手・ドラムロール・ファンファーレ・クイズ正解/不正解音・レベルアップ・コイン・じゃじゃーん・ガーン・ベルの全 10 種の効果音を、FFmpeg 不要の純粋 TypeScript PCM シンセサイザーで生成し、Components V2 サウンドボードパネルからボタン 1 つで VC に再生（`/tts` の VC 接続＆再生キューと共有・未接続時は自動接続）。さらに `/sfx jingle` で **VC 入室時に 1 秒だけ鳴る個人専用入室ジングル**（無料 3 種＋コイン 300C でプレミアム 7 種を永久解放）を設定可能
  - `/ambient panel|play|stop` — 雨音・焚き火・カフェ雑音・Lo-Fi Chill・波の音の全 5 種をシームレス・クロスフェード済み 48kHz Stereo PCM で無限ループ再生する作業通話向け環境音プレイヤー（音量 1〜100% 調整・Components V2 コントロールパネル・`/tts` 読み上げや `/sfx` 効果音が入ると自動で一時停止＆終了後に自動再開）
  - `/music join|play|panel|queue|skip|pause|loop|volume|stop` — VC に接続された Bot から音楽を再生できるプレイヤー（`/music join` で自分のいる VC へ Web DJ ブースを即接続・移動可能）。**音楽ファイル添付（`.mp3`/`.m4a`/`.wav`/`.ogg`/`.flac`）・音声直接 URL・YouTube URL／曲名検索（`yt-dlp` によるフル尺再生、`/music` 単体利用時は iTunes 試聴フォールバック対応）** に対応し、待機キュー・戻る／頭出し・一時停止・スキップ・ループ（OFF/1曲/全曲）・リアルタイム音量調整（最大ゲイン 0.3 スケーリング）・待機キュー＆履歴の PCM 一時ディスク退避による省メモリ設計・Components V2 操作パネルを搭載
  - `/pomodoro start|status|stop` — 「25 分作業 → 5 分休憩」（時間・サイクル数カスタム可）を VC で自動進行する作業通話ポモドーロタイマー。作業中は `/ambient` 環境音を自動ループ再生し、休憩／再開／完了時にチャイム効果音＋音声アナウンス＋Components V2 パネルで自動切替（一時停止・スキップ・BGM 切替ボタン対応）
  - `/thread [title:<タイトル>] [prompt:<最初の質問>]` — メンション不要で連続会話できる専用スレッドを作成
  - `/quiz topic:<テーマ> [difficulty:<難易度>] [seconds:<秒数>]` — 複数人参加できるボタン付き 4 択クイズを出題（結果発表・解説付き）
  - `/akinator start|hint|giveup` — AI が思い浮かべたお題を 20 の質問で当て合う推理ゲーム
  - `/rpg start|status|end` — AI ゲームマスターと遊ぶミニ TRPG（専用スレッド・1d20 ダイス・HP＆所持品管理・行動ボタン＆自由入力）
  - `/wordwolf start|cancel` — AI お題自動生成のボタン式ワードウルフ（3〜10人・秘密のお題確認＆投票集計）
  - `/turtle start|hint|giveup` — AI 出題のウミガメのスープ（水平思考クイズ・専用スレッド・ジャンル自由入力）
  - `/battle fighter1:<A> fighter2:<B> [stage] [style]` — 好きな 2 体の能力評価・必殺技・3ラウンド実況・勝敗判定
  - `/debate topic:<テーマ> [side_a] [side_b] [style]` — AI が 2 陣営に分かれて立論→反論→最終主張のディベートを展開し、ユーザーがボタンでリアルタイム勝敗投票
  - `/ogiri start|cancel` — ボタン＆モーダルで秘密投稿し、AI 審査員が採点＆ツッコミ＆MVP を発表する大喜利バトル
  - `/nazo start|cancel` — AI 出題のひらめき謎解き・なぞなぞ早押し（爆速ローカル正誤判定・ヒントボタン付き）
  - `/survival [theme]` — 極限シチュエーションを先に出題し、ボタンから持ち物 3 つを入力して生存日数＆ランク S〜F を審査
  - `/ranking start|cancel` — 参加者を募り、各自がこっそり 1位〜最下位 を並び替えて提出 → 全員出揃ったら総合表＆みんなの回答を一斉開示
  - `/turing start|cancel` — 匿名回答の中に AI が人間っぽく紛れ込ませたダミー回答を投票で見抜く心理戦ゲーム
  - `/ito start|cancel` — 1〜100 の秘密の数字を言葉の例えだけで相談し、小さい順にカードを出してクリアを目指す協力ゲーム
  - `/justone start|cancel` — かぶり禁止の 1 語ヒントを秘密投稿し、生き残ったヒントだけで回答者がお題を当てる協力ゲーム（3〜10人）
  - `/synchro start|cancel` — ブラウザの全員一致ゲーム風に、秘密回答 → せーので一斉オープン＆AI 表記揺れ統一判定で連続プレイ
  - `/leaderboard [user]` — 大喜利・ランキング・シンクロの通算戦績を横断集計し、サーバー最強プレイヤー＆部門別チャンピオンを表彰
  - `/intro start|config|ranking|cancel` / `/anison start|config|ranking|cancel` — 30 秒試聴音源で遊ぶイントロドン＆アニソン当てクイズ。**`vc:true` でチャット添付せず VC へ試聴音源を直接流して通話メンバー全員で同時早押し対決**（リプレイボタン・解答公開時自動停止対応）、進行中の **難易度（初級/中級/上級）・テーマ／ジャンル・年代・アーティスト縛りの途中変更**（ボタンパネル＆コマンド対応）、および **サーバー別累計正解数ランキング＆マイルストーン限定称号解放**（5/20/50 問正解）に対応
  - `/rank me|top|rewards|config|reward-set|reward-remove` — 発言やゲーム・コマンド参加で XP が貯まり、レベルアップ（上限 **Lv.500**・多彩な称号ティア）で称号や指定ロールを自動解放するサーバー内レベルシステム（連投稼ぎ防止クールダウン・レベルアップ通知 ON/OFF 切替対応）
  - `/pet show|adopt|gift|adventure|treat|heal|personality|weather|achievements|graduate|gallery|room|buddy|color|frame|accessory|decor|season|rename|release` — サーバー共有の育成マスコット（全 10 種族 × 4 段階進化＋Lv.15 分岐進化〔☀️太陽／🌙月／🌟伝説の3ルートで専用称号＆オーラ演出〕＋お世話傾向で自動変化する性格・気質システム〔くいしんぼう／やんちゃ／きれい好き／ぼうけんか／あまえんぼう〕による得意ボーナス＋現実の天気連動イベント〔雨: カッパ装備＆室内お世話XP+25% / 晴れ: 冒険大成功+25% / 雪: 部屋に雪だるま出現〕＋殿堂入り卒業生のお里帰りサプライズ訪問〔2匹並びGIF＆ボーナス〕＋レトロゲーム風ドット吹き出しセリフ合成＋部屋・家具ごとの動く環境アニメーション〔暖炉の火の粉／水槽の泡／観覧車の回転／流れ星等〕＆BGM風ドット音符アイコン＋「🎨 着せ替え」ボタンからのワンタップセレクトメニュー着せ替え＋5% でレア色違い誕生＋7 種のカスタム毛色チェンジ＋4 種の額縁/携帯ゲーム機フレーム）。風邪発症（マスク＆冷えピタ＆体温計ドット絵）＆お薬看病ケア（感謝の +80 XP＆+50 コイン）、お迎え 7日/30日/100日/1周年の自動記念日お祝い（クラッカー＆2段ケーキ演出）、1 日 1 回のなでなでお返しギフト、最終進化（Lv.15）後の殿堂入り＆歴代ギャラリー、おさんぽ・冒険派遣、`/coin` 連動の高級おやつ、成長アルバム＆全 10 種のサーバー実績バッジ、**ループアニメーション GIF**、時間帯連動の空・深夜睡眠ポーズ・10 種の部屋テーマ・5 種のおともだち・5 種の家具デコ・6 種の季節演出・12 種のアクセサリー着せ替えに対応
  - `/coin daily|work|flip|slot|guide|balance|top|pay|shop|buy|equip|custom-title|custom-role` — サーバー内通貨システム（稼ぎ方＆使い道一覧`/coin guide`・連続ログインボーナス付きデイリー報酬・30分おきのお仕事`/coin work`・コイントス倍賭け`/coin flip`・3リールミニスロット`/coin slot`・通常発言／コマンド利用／おみくじ／レベルアップ／ペットお世話／クイズ＆謎解き正解の自動コイン獲得・メンバー間送金・富豪ランキング Top 10・称号ショップ購入＆装備・**好きな文字で作れる専用カスタム称号（3,000C）**・**好きな色で作れる専用カスタムロール（初回 5,000C / 変更 500C）**）
  - `/bet create|list|resolve|cancel` — 試合や大会・イベントの結果にサーバーコインを賭けるボタン式勝敗予想（Components V2 パネル・リアルタイム予想倍率表示・的中者で総プール山分け・的中者0人／中止時は全額返金）
  - `/gacha single|multi|collection|rates` — サーバー内コインで回せるランダムガチャ（単発 100C / 10 連 900C で SR 以上 1 枠確定・**50 連 UR 天井確定カウンター**・ダブり還元ボーナス・UR 初獲得時の限定称号解放・図鑑コンプリート率表示・連続ガチャボタン付き）
  - `/appraise [image] [message] [appraiser] [note]` — AI なんでも鑑定団。添付画像だけでなく、**すでに誰かが投稿した画像のメッセージリンク／ID 指定**、または**引数省略でチャンネル直近の投稿画像を自動取得**して 100 点採点＆査定額つきで鑑定
  - `/fortune [focus] [public]` — 1日1回引ける AI おみくじ（超大吉〜大凶・仕事/対人/金運・ラッキーアイテム＆カラー・ひとこと助言を毎回生成）
  - `/team split|order|pick` — ボイスチャンネル参加者や指定メンバーのランダムチーム分け・順番決め・抽選
  - `/dice [expression] [reason] [secret]` — 高機能ダイスロール（`2d6+3` / `4d6kh3` / `1d100<=60`・クリティカル/ファンブル判定・シークレットダイス対応）
  - `/quote random|list|remove|config` — ⭐ リアクションで自動クリップされたサーバー名言集のランダム表示・検索・管理
  - `/recap now|auto-set|auto-status|auto-off` — 今月盛り上がったコマンド・ゲーム Top 5、アクティブメンバー Top 5、通話（VC）MVP、ありがとう MVP、ベスト名言 Top 3 に AI 編集長の 1 面見出し＆振り返りコラムを添えた『サーバー月間ハイライト新聞』を発行。**新聞レイアウトの 1 枚画像（PNG）を自動生成して添付**でき、Discord や SNS へそのままシェア可能（毎月 1 日の自動発行・ダッシュボードからのプレビュー＆PNG 保存対応）
  - `/schedule title:<イベント名> candidates:<候補日> [note]` — 調整さん風の日程調整（候補日ごとの ○△× ボタン集計・全員 OK／おすすめ最適日の自動ハイライト・再起動後も保持）
  - `/event create|list|cancel` — 「参加 / 未定 / 欠席 / 締切」ボタン＆定員設定付きのイベント募集カードを作成し、前日＆開始1時間前に自動リマインド。**Google カレンダーワンタップ追加リンク＆`.ics` ファイルダウンロード**を自動生成
  - `/recruit create|quick|template-save|template-list|template-delete|list|close` — 「Apex @2」「雑談VC @3」のようなボタン式ゲーム・作業募集カードを作成。満員時の全員メンション通知・補欠自動繰り上げに加え、**満員時／ワンタップでの募集専用 TempVC 自動作成**＆**よく遊ぶ構成のテンプレート保存・呼び出し**に対応
  - `/trip destination:<行き先> [days] [budget] [style] [companions] [transport] [notes]` — 行き先・日数（日帰り〜7日間）・予算・旅のテーマ・同行者・移動手段から、Google 検索連動で時間割付き旅行モデルコース・概算予算・雨天代替案を自動作成
  - `/birthday set|remove|list|config|channel|off` — メンバーやカスタム名の誕生日を登録し、当日の朝（指定時刻・既定 8 時）に AI が温かいお祝いメッセージ付きで自動投稿（毎年／1回きり自動削除、`/birthday channel` で時刻・ロールを維持したまま投稿先チャンネル変更、近い順一覧＆あと○日表示・うるう年対応）
  - `/countdown add|list|remove` — 発売日・旅行・試験・荷物到着予定日などのカウントダウンを登録し、指定時刻（既定 朝 8 時）に節目（30/14/7/3日前・前日・当日）または毎日自動で通知（期限切れ自動整理対応）
  - `/bluff start|cancel` — たほいや（嘘の辞書当てゲーム）：マイナー単語に嘘の意味を投稿し、本物と混ぜて当て＆騙し合いスコア勝負
  - `/insider start|cancel` — インサイダーゲーム（専用スレッド・AI がマスター役で全員が庶民/インサイダーとして参加）
  - `/remind add|list|cancel` — 単発（`30m`, `21:00`, `12/01 09:00` 等）および繰り返し（`毎日 22:00`, `毎週月曜 09:00`, `毎月25日` または `repeat` オプション）でメンション通知
  - `/digest set|status|now|off` — 毎日指定時刻（例: `08:00`）に Google 検索で最新ニュース・天気を自動投稿
  - `/monitor watch add|list|remove|check` — YouTube チャンネルの新着動画／配信、Twitch の配信開始を 3 分おきに自動チェックして通知（YouTube Shorts 通知 ON/OFF 選択対応・追加 API キー不要・ロールメンション対応）
  - `/monitor github add|list|remove|check` — GitHub リポジトリの最新リリース（タグ）または新着 PR を 10 分おきに自動通知（**英語リリース／PR は自動で日本語 5 行まとめ＋影響ポイントに翻訳配信**・Webhook 不要・任意の `GITHUB_TOKEN` でプライベートリポジトリにも対応）
  - `/monitor rss add|list|remove|check` — 公式ブログ・ゲームパッチノート・note・Zenn・Qiita などの RSS / Atom フィード（トップ URL からの自動検出対応）を 10 分おきに監視し、新着記事を AI 要約付きで自動通知（**英語のパッチノート／技術記事は自動で日本語 5 行まとめ＋影響ポイントに翻訳配信**）
  - `/monitor steam check|watch|list|remove|poll` — Steam ゲームの日本円価格・割引率の確認、セール開始・最安値更新・100% OFF 無料配布の 30 分おき自動通知に加え、**公式パッチノート／アップデートの検知＆英語自動翻訳（日本語 5 行まとめ＋影響ポイント）配信**にも対応（ゲーム名検索・URL・AppID 対応・API キー不要）
  - `/monitor weather now|alert-set|alert-status|alert-off` — 指定地域の現在天気・最高/最低気温・朝〜夜の 1 日傘予報・直近 3 時間の雨雲接近・気象庁警報の確認、および**毎朝の 1 日傘予報（既定 7 時・変更可）**＋ 15 分おきの自動アラート通知（API キー不要）
  - `/monitor quake latest|alert-set|alert-status|alert-off` — P2P地震情報／気象庁から最新地震の確認および震度しきい値・都道府県フィルタ付きリアルタイム地震速報通知（30 秒おき監視・津波情報表示・API キー不要）
  - `/monitor train now|alert-add|alert-list|alert-remove` — 指定路線（または全国）の電車遅延・運転見合わせ確認と、朝の通勤時間帯（6:00〜10:00・終日切替可）の異常発生時のみ自動通知（10 分おき監視・API キー不要）
  - `/monitor price now|alert-add|alert-list|alert-remove` — 為替（ドル円等）・日本株・米国株・仮想通貨（BTC/ETH 等）の現在価格確認と目標価格到達アラート（5 分おき監視・API キー不要）
  - `/monitor bluesky add|list|remove|check` — Bluesky アカウント（ハンドル／プロフィール URL）の新着投稿を 5 分おきに自動通知（キーワード絞り込み・リポスト除外・ロールメンション対応・API キー不要）
  - `/monitor webdiff add|list|remove|check` — 指定 Web ページ（公式サイト・チケット販売・在庫ページ等）の本文差分または指定キーワードの新規出現を 10 分おきに自動検知して通知（SSRF 対策・差分抜粋表示・API キー不要）
  - `/reset` — そのチャンネル / スレッドの会話履歴をリセット
  - `/stats [view] [period] [public]` — サーバー統計ダッシュボード（過去 7 日／30 日のチャンネル別発言数・アクティブ時間帯グラフに加え、`view:vc` で**今月の通話（VC）MVP Top 5・よく一緒に話すペア Top 5・ピーク時間帯**を表示・`/recap` 月間新聞へも自動統合）
  - `/emojistats ranking|unused|reset [type]` — サーバー内のカスタム絵文字・スタンプ利用回数（メッセージ＋リアクション）を自動集計し、人気ランキング Top 15 および枠整理に便利な未使用絵文字・スタンプ一覧を表示
  - `/status` — Bot の稼働時間・Ping・メモリ使用量・Gemini API の今日／今月の使用量（トークン数・モデル別・概算コスト）を表示
  - `/usage now|budget|export|notify set|notify test|notify status|notify off` — Gemini API の全サーバー合算・月別使用量レポート（月末着地予測・前月比・直近6ヶ月トレンドスパークライン・直近7日間グラフ・時間帯別アクティビティ・サーバー別内訳・機能別内訳・モデル別・ヘビーユーザー Top 5・コスト最適化＆トークン効率〔JPY月間予算バー＆80%/100%到達時オーナー自動DMアラート・入出力比率バー＆キャッシュヒット率・1回あたり重い機能 Top 3・Flash系モデル節約試算〕・API 健全性レポート〔平均応答／P95応答／最遅リクエスト記録／エラー種別内訳(429・503・タイムアウト・その他)／自動フォールバック経路履歴〕・AI ひとこと総評・先月/翌月切替＆CSV出力ボタン付き）、CSV エクスポート、および毎月1日（先月分 CSV 自動添付付き）／毎週／毎日の自動通知（チャンネルまたは DM・利用 0 件スキップ・即時テスト送信対応）を管理
  - `/gemini on|off|status` — Gemini API を使用する課金対象の全 AI 機能を一括で有効化／無効化（課金停止モード・理由メモ対応・再起動後も維持）および現在の状態確認。さらにダッシュボードから**特定サーバー単位の課金停止**も可能で、停止中サーバーでは AI 課金系スラッシュコマンド＆右クリックメニューを自動非表示・再開時に自動復元し、`/help` 表示も連動（無料・管理機能は継続稼働）
  - `/admin logs|diag|presence|ephemeral` — Bot オーナー専用のログ確認（`logs/YYYY-MM-DD.log` の最新エラー／警告／全ログ）、稼働・ロック・バックアップ・**外部 API サーキットブレーカー状態**診断、Bot ステータス表示（5 分おき自動ローテーション／手動固定の切替・再起動後も維持）、および全 Ephemeral（「あなただけに表示されています」）応答の一律自動削除タイマー（5〜600 秒／OFF）の管理（ephemeral）
- **Discord Components V2 全面対応**:
  - `/recruit`, `/event`, `/qa`, `/suggest`, `/stats`, `/verify`, `/ticket`, `/rolepanel`, `/help`, `/schedule` を個別最適化された **Components V2**（カラー枠コンテナ・右横ボタン配置・タブ切替・ドロップダウン＆モーダル複合操作・ボタン重複なし）へ刷新。
  - 共通ミドルウェア（`src/discord/v2AutoUpgrade.ts`）により、その他すべてのコマンドの Embed 応答も自動で Components V2 コンテナへアップグレード（既存の非 V2 メッセージ更新や上限超過時は安全にフォールバック）。
- **ゼロ依存 Web 管理ダッシュボード ＆ PWA アプリ化（任意起動）**: `.env` に `DASHBOARD_PORT=3456`（および任意の `DASHBOARD_TOKEN`）を設定すると、Node.js 標準 `node:http` のみで **16 タブ構成**の管理画面を起動（`src/web/dashboard/` 12 モジュール＋`src/web/ui/` 12 モジュールに分割）。
  - **外部アクセス＆PWA＆モバイル最適化**: Tailscale IP（`100.64.0.0/10`）の自動検出＆アクセス URL 表示、初回 `?token=...` からの `HttpOnly` Cookie 自動認証＆URL トークン除去、**セッション管理＆閲覧専用（Read-Only）トークン発行・失効・強制ログアウト**、`manifest.webmanifest`・ゼロ依存 PNG/SVG アイコン・Service Worker による **PWA Web Push 通知（月間予算アラート・Bot エラー・`/monitor` 検知・サーキットブレーカー発動をバックグラウンド受信）** を実装。スマホ向けには 2 段コンパクトヘッダー（現在タブ名連動・Safe Area 対応）、KPI 2 列グリッド、横スワイプ型サブタブ＆目次バー、ボトムシート型モーダル、iOS 自動ズーム防止、ボトムタブバーを搭載。
  - **UX・可視化**: ライブヒーローバナー＆健全性スコアゲージ、**複数サーバー横並び比較ビュー**、KPI カウントアップ＆スパークライン＆ドリルダウン、リアルタイムアクティビティタイムライン、GitHub 風ヒートマップ、ドーナツグラフ＆ホバーツールチップ、**専用確認／入力モーダル統一（ネイティブ `confirm()`/`prompt()` 廃止）**、**誤操作救済の「元に戻す（Undo）」付きトースト通知**、SSE リアルタイム自動更新、4 種アクセントカラー着せ替え、ミニサイドバー、表示密度切替、キーボードショートカット、ヘッダー常設のグローバルサーバー絞り込み、🔔 アラートセンター、Spotlight 風 `Ctrl+K` コマンドパレット、ユーザー詳細横断モーダル、環境設定モーダル、カード折りたたみ＆ドロワーフォーム、テーブルソート／フィルタ／CSV 出力に対応。
  - **主な管理・可視化機能**: `/usage` コスト＆健全性＆サーバー別/ユーザー別トークン上限アラート＆定期通知管理＆サーバー単位課金停止、動くペット GIF＆成長ロードマップ＆お世話ランキング・割合ドーナツグラフ＆殿堂入り、**独立タブ「🔎 メンバー検索・調整」（サーバー別メンバー横断プロフィール検索・コイン/XP/レベル手動付与調整＆監査履歴）**、**独立タブ「🎙️ 通話（VC）統計」（通話（VC）統計＆月間 MVP・仲良しペア・時間帯グラフ・サーバー別 VC 入退室ログ〔入室/退出/移動・滞在時間〕）**、**VC・オーディオ Web ミキサー＆リモコン（ブラウザ操作サウンドボード・環境音切替＆音量スライダー・TTS 即時読み上げ・ポモドーロ遠隔操作・TTS 読み上げ辞書 CSV インポート/エクスポート・個人専用 VC 入室ジングル一覧管理）**、**独立タブ「🏠 スマートホーム・WOL」（自宅 PC の Wake-on-LAN 登録＆ワンクリック電源 ON・SwitchBot / Home Assistant / IFTTT 等の Webhook 登録＆即実行）**、**独立タブ「🖼️ 画像ギャラリー」（サーバーに貼られたスクショ・飯テロ・イラストを Gemini が自動タグ付け＆カテゴリ分類し、「ラーメン」「先月のスクショ」などの自然言語検索・人気タグクラウド・拡大プレビュー・サーバー単位 ON/OFF に対応したアルバム）**、**独立タブ「🎵 Web DJ ブース」（`/music` 音楽プレイヤー＆キュー管理：**ブラウザからの VC 接続・移動・切断ボタン（管理画面・共有ページ両対応）**・YouTube 曲名/URL 投入・キュー追加中ローディングバナー＆トースト・YouTube 検索候補 Top 5 プレビュー選択・AI オート DJ（Gemini ムード選曲＆一括キュー投入／プレイリスト保存・**気分クイックプリセット 4 種〔☕朝カフェ / 💻集中作業 / 🌙深夜チル / 🔥テンション上げ〕の 1 クリック起動**）・**AI「次の 1 曲おすすめ（Up Next）」3 曲ワンタップ候補表示（デフォルト OFF・ON/OFF 切替対応）**・再生中トラックの AI ミニ解説カード＆⭐お気に入りボタン・**LRCLIB 歌詞表示（スクロール位置維持・未ヒット時の外部歌詞検索リンク付き）**・ローカル音声ファイル D&D 即再生・YouTube 再生リスト (`list=...`)・**Spotify / Apple Music 公開プレイリスト＆アルバム URL** 一括取り込み（YouTube 検索経由で一括キュー投入／保存）・リアルタイム音量（最大ゲイン 0.3 スケーリング）・音量均一化トグル（デフォルト ON・`dynaudnorm`・エフェクト/EQ併用可）・**VC 発話連動オートダッキング（誰かが話すと自動減音し、無音 1〜5 秒後に自動復帰）**・1 秒リアルタイム追従シークバー＆**グラスモーフィズムプレーヤー（ジャケット連動ダイナミックカラー光彩・512pt FFT 8 周波数帯リアルタイムビジュアライザー・リアルタイム「🔥/👏/❤️/🎵」リアクション弾幕＆視聴人数表示）**＆アイコン専用丸型 SVG トランスポートバー（戻る／シャッフル／再生・一時停止／スキップ／ループ）・パネル内インライン設定（ffmpeg 音質エフェクト〔Nightcore / Lo-Fi / 重低音 / チル・リバーブ / ライブ会場〔残響・会場の広さ・広がり調整＆ライブハウス/アリーナ/ドーム プリセット〕 / 水中 / ボーカルカット / ラジオ〕＆ **10 バンド・パラメトリックイコライザー〔31Hz〜16kHz 縦型フェーダー・Q値切替・8 種プリセット〕** ＆ **ピッチ（キー）変更 ±6 半音（速度維持）** ＆スリープタイマー）・キューのドラッグ＆ドロップ並び替え/削除・ジャケット付き常駐ミニプレイヤーバー・再生履歴＆再リクエスト・よく聴かれる曲 Top 10＆⭐お気に入り・サーバー別プレイリスト保存＆一括投入・**ギルド別メンバー共有リンク（`/dj/<guildId>?token=...`：`DASHBOARD_PUBLIC_URL` または Tailscale HTTPS URL を自動採用し、Discord 貼り付け時の動的 OGP プレビュー＆リスナーニックネーム設定によるリクエスト者表示・**PWA アプリ化（スマホのホーム画面追加＆フルスクリーン 1 タップ起動）**に対応・他サーバーや管理画面へ越境できない専用 DJ ページの発行／再発行／停止）**）**、**統合イベントカレンダー（`/event`・`/birthday`・`/countdown`・予約投稿・定時 IFTTT を 1 つの月間カレンダーに集約し日付クリックで詳細確認＆クイック新規登録・**ギルド別 iCal `.ics` 購読 URL 配信による Google カレンダー / iPhone 標準カレンダー自動同期対応**）**、**ノーコード「もし〜なら〜する」自動化ルール（簡易 IFTTT：ロール付与通知・VC 人数到達募集告知・画像投稿自動スレッド作成・キーワード反応・リアクション件数到達・定時実行（JST）× チャンネル通知・スレッド作成・リアクション付与・ロール剥奪・DM 送信・コイン付与）**、`/recruit`・`/qa`・`/trigger`・`/emojistats` 管理＆グラフ、Ephemeral 自動削除タイマー設定、**参加中サーバー一覧＆確認モーダル付き Bot 脱退機能**、**コマンド単位・カテゴリ別のサーバー別 ON/OFF 管理（`/bet` 単体やゲーム系一括トグル＆Discord スラッシュコマンド自動同期）**、**サーバー設定テンプレートの丸ごとエクスポート／インポート（コマンド設定・管理者ガード・AutoMod・名言・ランク・キーワード反応・IFTTT ルールを別サーバーへ JSON 一括移行）**、**Components V2 / Embed メッセージビルダー＆予約投稿・投稿済みメッセージ事後編集**、**異常検知・管理者通知（Bot 再起動・エラー急増・再接続ループ検知＆直近ログ添付）**、**スパム／乗っ取り自動防衛（アンチレイド：短時間大量連投・大量メンション・偽 Nitro/Steam フィッシング URL・乗っ取り型クロスチャンネル同一連投を自動検知して即削除＆一時タイムアウト＋管理者通知）**、**自宅サブ PC リソース監視＆異常アラート（CPU・物理メモリ・SSD 空き容量をダッシュボードで常時リングゲージ＆時系列グラフ化し、高負荷・空き容量不足時に Discord チャンネル/DM へ自動アラート＆テスト通知）**、**自宅ネットワーク・死活監視（ルーター・NAS・ゲームサーバー・Web サービスを HTTP / TCP / Ping で 2 分ごとに死活チェックし、ダウン・復旧時に Discord 自動通知＆稼働率バー表示）**、**定期バックアップ ZIP の Discord 非公開チャンネル外部送信（毎日・毎週・毎月・半年に1回・年1回対応＆自動リストア検証ヘルスチェック・CRC/JSON 整合性検査）**、**GitHub 更新チェック＆変更履歴ビューア**、**サブ PC 遠隔メンテナンスパネル（ダッシュボードから一時ファイル掃除・`yt-dlp` 最新化・`git pull`＆ビルド更新・Bot 再起動をワンクリック実行＆履歴ログ表示）**、**ワンクリック メンテナンスモード切替（ON 中は一般ユーザーの全スラッシュコマンドへ定型案内を返答・管理者バイパス対応）**、**ゲームサーバー起動・停止＆プレイヤー数監視（`/gameserver`・Minecraft SLP 人数取得・Source RCON コマンド送信・コンソールログ表示）**、**`node:sqlite` (WAL) 永続化バックエンド＆マイグレーション管理**、ランク報酬 XP 曲線＆シミュレーター、コイン経済＆ガチャ図鑑達成率、**ゲーム＆コミュニティ通算アリーナボード（`/intro`・`/anison`・`/bet`・`/thanks`・`/quiz`・`/ogiri` の月間＆通算ランキング横断比較＆総合スコア Top 15）**、**`/ogiri` ネタ プレビュー＆投稿スタジオ（AI お題・ぱくたそ写真の引き直し・履歴復元・Discord Embed プレビュー確認からの本番投稿）**、**チャンネル別 `/memory` 提案 承認インボックス（直近会話からの AI 抽出・インライン微修正付き承認保存・却下・一括処理）**、**Bot 権限マトリクス診断（参加サーバー全テキスト／ボイスチャンネルの送信・Embed・添付・スレッド・VC 接続・発言・メンバー移動の権限不足と影響機能を一覧検出）**、**最適告知「ゴールデンタイム」ヒートマップ（発言ログと VC 統計を曜日 × 0〜23時 JST の 7×24 ヒートマップへ統合し、最適告知・イベント予約時刻を Top 提案＆ワンクリック予約連携）**、**リアルタイム「Live Tail」イベントストリーム（コマンド実行・VC 入退出・IFTTT 発火・エラーを SSE 経由で種別フィルタ／検索／一時停止付きコンソール表示）**、**外部 Webhook 転送ハブ（異常検知・月間予算アラート・`/monitor` 検知・エラー・ブレーカーを Slack / Make / n8n / Discord / 自前 API へ HMAC-SHA256 署名対応 JSON 転送＆テスト送信）**、価格アラート到達ゲージ、意見箱集計、誕生日 12 ヶ月カレンダー＆チャンネル変更、月間ハイライト新聞プレビュー＆**1 枚新聞画像（PNG）書き出し**＆手動発行、TempVC 稼働中一覧＆空室一括掃除、未使用コマンド＆成長トレンド分析、スケジューラー稼働モニター＆手動実行、ログレベル比率バー＆シンタックスハイライト、エラー履歴サマリーリセット、`state.json` 容量内訳＆バックアップ世代設定・復元前差分プレビュー。
  - `/smarthome wake|run|list` — 管理者専用。自宅 LAN 内 PC への Wake-on-LAN マジックパケット送信（電源 ON）や、SwitchBot・Home Assistant・IFTTT 等のスマートホーム Webhook を Discord から実行
  - `/qr create|webdj|list` — 任意の URL やサーバー専用 Web DJ 共有リンクを、自前短縮リンク（`/s/<code>`・クリック数計測付き）＋オフライン生成のスマホ向け QR コード PNG 画像にして即出力
  - `/help [category] [public]` — カテゴリ切替ドロップダウン（総合 / 会話・調査 / ゲーム / 便利ツール / 設定・管理）付きで機能一覧と現在のチャンネル設定を表示
- **右クリックメニュー（コンテキストメニュー）**: 任意のメッセージを右クリック →「アプリ」から **「要約する」「分かりやすく解説」「日英自動翻訳」「🏺 画像を鑑定する」「🙏 ありがとうを送る」** をワンクリック実行
- **🙏 ありがとう（サンクス）チップ送信**: 助けてもらったメッセージに `🙏` リアクションまたは右クリック「🙏 ありがとうを送る」で、相手へ自動で **+30 コイン＆月間感謝カウント** を贈呈（自演・Bot 宛て・二重送信・連打防止クールダウン付き）。月間サンクス MVP は `/recap` 月間新聞へ自動掲載
- **会議・ボイスメモの文字起こし＆議事録自動生成**: Discord のボイスメッセージに自動反応（または `.mp3` / `.ogg` / `.wav` / `.m4a` 添付メンション）して、Gemini で文字起こし・要点まとめに加え、**決定事項・TODO（アクションアイテム）を自動抽出**
- **管理ダッシュボード PWA アプリ化**: `manifest.webmanifest`（ホーム画面アイコン長押しショートカット 4 種付き）・Service Worker・ワンタップ「📲 アプリ化」インストール UI に対応し、スマホホーム画面からフルスクリーン管理アプリとして 1 タップ起動可能。
- **AI 絵文字・スタンプ工房 (`/emojistudio`)**: 添付画像または Gemini テキスト生成から、白背景透過・円形切り抜き対応の Discord 規格 PNG（絵文字 128×128 / スタンプ 320×320）を自動作成し、権限があればサーバーへ即登録。
- **リアクション自動 3 行要約＆安全チェック (`📝`)**: URL 付きメッセージ（記事・PDF・YouTube 等）に `📝` でリアクションすると、URL 安全チェック（フィッシング/内部 IP/短縮 URL 判定）と日本語 3 行要約＋重要ポイントを自動返信。
- **リアクション翻訳**: メッセージに国旗絵文字（🇯🇵 🇺🇸 🇬🇧 🇰🇷 🇨🇳 🇹🇼 🇫🇷 🇩🇪 🇪🇸 🇮🇹 🇵🇹 🇧🇷 🇷🇺）でリアクションすると、その言語に自動翻訳して返信
- **⭐ リアクション名言クリップ**: メッセージに ⭐ / 🌟 リアクションが一定数（初期値 2 件・`/quote config` で変更可）つくとサーバー名言集へ自動保存し、`/quote` でいつでも振り返り可能
- **🔗 Discord メッセージリンク自動展開**: 同一サーバー内のメッセージ URL（`https://discord.com/channels/...`）を貼るだけで、元メッセージの本文・画像・添付・送信者を Embed で自動プレビュー（閲覧権限・NSFW 保護・`<URL>` / スポイラー抑止対応）
- **会話履歴の記憶**: チャンネル・スレッドごとに直近の会話文脈を保持
- **ファイル読み込み**: 画像（PNG / JPEG / WebP / GIF）、PDF、音声（OGG / MP3 / WAV / M4A / AAC / FLAC / WebM）、テキスト（`.txt` / `.md` / `.csv` / `.json` 等）、各種ソースコード（`.ts` / `.js` / `.py` / `.go` / `.rs` 等）を添付して要約やレビューが可能
- **ストリーミング返信＆回答アクションボタン**: 長文回答もリアルタイム表示し、通常会話・`/ask` 返信の下部に「🔄 再生成 / ✂️ 要約 / 🌐 翻訳 / 🗑️ 削除」ボタンを自動付与
- **スラッシュコマンドのオートコンプリート**: `/usage now|export` の記録月、`/memory remove` の記憶メモ、`/remind cancel` の登録リマインダーを入力中に候補表示
- **自動フォールバック＆待ち時間案内**: レート制限（429）や混雑（503）時は自動で予備モデルへ切り替え、全モデル上限到達時は回復目安時間を表示
- **設定の自動保存＆バックアップ**: チャンネルごとの設定・戦績・使用量データを `data/state.json` へデバウンス非同期アトミック保存（`fsync` + `rename`・終了時は全スケジューラ停止＆待機タイマー解除＆同期フラッシュ＆Discord クライアント安全切断）し、`data/backups/` へ日次自動バックアップ（直近 7 世代）＆破損時の自動復旧に対応。さらに `STATE_SPLIT_BY_GUILD=true` を設定するとギルド別データを `data/guilds/<guildId>.json` へ分離保存し、1 サーバーのデータ破損が他サーバーへ波及しない構成へ切り替え可能。あわせて 30 分おきに各種インメモリクールダウン／一時キャッシュの期限切れエントリを自動クリーンアップして長期稼働時のメモリ増加を防止
- **グローバル例外ハンドリング＆オーナー通知**: `unhandledRejection` / `uncaughtException` / Discord 通信エラーを捕捉してプロセス停止を防ぎ、重大エラー発生時はオーナー（`BOT_OWNER_ID` またはアプリ所有者）の DM に自動通知（連投防止レートリミット・秘密情報マスク付き）
- **日別ファイルログ保存**: 起動ログ・エラー・重要イベントを `logs/YYYY-MM-DD.log` に自動記録（秘密情報マスク付き・直近 14 日分を自動保持）
- **起動時の権限セルフチェック**: 起動時および新規サーバー参加時に、ファイル添付・スレッド作成・履歴閲覧・リアクション等の必要権限が欠けていないか自動チェックして警告ログ＆`/admin diag` へ表示
- **長文の自動分割**: Discord の 2000 文字制限に合わせて自動分割して返信

## セットアップ手順

### 1. API キーと Bot トークンの準備

1. **Gemini API Key**
   - [Google AI Studio](https://aistudio.google.com/apikey) で API キーを作成します。
2. **Discord Bot Token**
   - [Discord Developer Portal](https://discord.com/developers/applications) で「New Application」を作成します。
   - 左メニューの **Bot** を開き、「Reset Token」からトークンを取得します。
   - 同じく **Bot** ページの **Privileged Gateway Intents** で **MESSAGE CONTENT INTENT** を **ON** にして保存します（`/welcome` の入退出メッセージを使う場合は **SERVER MEMBERS INTENT** も ON にし、`.env` に `ENABLE_GUILD_MEMBERS_INTENT=true` を設定）。
   - 左メニューの **OAuth2 → URL Generator** で以下を選択し、生成された URL からサーバーに招待します。
     - **SCOPES**: `bot`, `applications.commands`
     - **BOT PERMISSIONS**: `View Channels`, `Send Messages`, `Send Messages in Threads`, `Create Public Threads`, `Embed Links`, `Attach Files`, `Read Message History`, `Add Reactions`

### 2. 環境変数の設定

`.env.example` をコピーして `.env` を作成し、トークンと API キーを設定します。

```powershell
Copy-Item .env.example .env
```

`.env` を編集:

```env
DISCORD_TOKEN=取得したDiscord Botトークン
GEMINI_API_KEY=取得したGemini APIキー
GEMINI_MODEL=gemini-4-hydrogen
```

> **ヒント**: `DISCORD_GUILD_ID` を未設定のまま起動すると、Bot が参加している全サーバー（および後から招待された新サーバー）へ自動でスラッシュコマンドを即時反映します。特定のサーバーのみに限定したい場合だけ `DISCORD_GUILD_ID` を指定してください。

### 3. インストールと起動

```powershell
npm install
npm run start
```

> ※ `npm install` 実行時の `postinstall` で、`/music` 等で使用する `ffmpeg`（`ffmpeg-static`）と `yt-dlp`（`tools/bin/yt-dlp.exe`）も自動でダウンロード・配置されます（手動再実行は `npm run setup:media`、スキップは `SKIP_MEDIA_TOOLS_INSTALL=1`）。YouTube 側で HTTP 403 が返った場合は自動で別クライアント（`android,tv_embedded` / `ios,mweb`＋`--force-ipv4`）へフォールバック再試行し、連続失敗時は `yt-dlp -U` で自動アップデート後に再試行します（任意の `YT_DLP_COOKIES_FILE` / `YT_DLP_COOKIES_FROM_BROWSER` にも対応）。

クラッシュ時の自動再起動ラッパー（指数バックオフ付き監視）で起動したい場合:

```powershell
npm run start:watchdog
```

> ランタイム自動復旧機能として、① 音楽再生エラー／スタック時の `AudioPlayer` 自動再初期化＆次曲スキップ、② VC 切断時の自動再接続／セッション整合クリーンアップ、③ `yt-dlp` 連続失敗時の自動アップデート再試行、④ 未捕捉エラーの `data/crash-reports.jsonl` 保存＆連続異常時の安全終了→ウォッチドッグ自動再起動を備えています。

開発時にファイル変更を自動反映したい場合:

```powershell
npm run dev
```

## 常時稼働・デプロイ手順

### A. Windows 自動起動（タスクスケジューラ）

PC ログオン時に自動起動し、異常終了時も自動再起動するタスクを登録できます（`wscript.exe`＋`scripts/run-hidden.vbs` 経由で起動するため、Windows 11 でも真っ黒なコンソールウィンドウが溜まりません）：

```powershell
# ビルド＆自動起動タスク登録
.\scripts\windows-autostart.ps1 -Install

# 稼働・登録状態の確認
.\scripts\windows-autostart.ps1 -Status

# 自動起動タスクの解除
.\scripts\windows-autostart.ps1 -Uninstall
```

別 PC で GitHub への `git push` を自動検知し、`git pull` →（必要時 `npm ci`）→ ビルド → Bot 再起動まで自動化したい場合（デフォルト 3 分おき）：

```powershell
# 自動更新タスク登録（間隔変更例: -IntervalMinutes 5）
.\scripts\windows-autoupdate.ps1 -Install

# 登録状況＆最新更新ログの確認
.\scripts\windows-autoupdate.ps1 -Status

# 今すぐ 1 回だけ手動チェック
.\scripts\windows-autoupdate.ps1 -RunOnce

# 自動更新タスクの解除
.\scripts\windows-autoupdate.ps1 -Uninstall
```

### B. PM2 で常駐運用（Windows / Linux / VPS 共通）

```powershell
npm run build
npx pm2 start ecosystem.config.cjs
npx pm2 save
```

### C. Docker / Docker Compose で運用（VPS・クラウド移行向け）

`data/` と `logs/` をホスト側へマウントして永続化します：

```powershell
docker compose up -d --build
```

## 外出先からダッシュボードへ安全にアクセスする（Tailscale 推奨）

ルーターのポート開放を行わず、[Tailscale](https://tailscale.com/) を使って暗号化 VPN 経由でスマホ・外出先 PC から管理ダッシュボードへアクセスできます。

1. **Bot 稼働サーバーとスマホ／外出先 PC の両方に Tailscale をインストールし、同じアカウントでログインする**
2. **`.env` を設定して Bot を再起動する**
   ```env
   DASHBOARD_PORT=3456
   DASHBOARD_HOST=0.0.0.0
   DASHBOARD_TOKEN=（32文字以上のランダムな秘密文字列）
   ```
   起動ログに `[Dashboard] Tailscale 経由アクセス: http://100.x.x.x:3456` が自動表示されます（管理画面の `🧰 バックアップ・操作` タブでも確認可能）。
3. **スマホ／外出先 PC のブラウザで `http://<TailscaleのIP>:3456/?token=<DASHBOARD_TOKEN>` を開く**
   - 初回アクセス時に `HttpOnly` Cookie へ認証情報が保存され、URL バーから `?token=...` は自動で消去されます。
4. **（任意）HTTPS 化したい場合（Tailscale Serve）**
   - `DASHBOARD_HOST=127.0.0.1` のまま、Bot サーバー側で以下を実行すると Tailscale 内の自動 HTTPS URL でアクセスできます：
     ```bash
     tailscale serve --bg http://127.0.0.1:3456
     ```

## CI（自動検証）

`.github/workflows/ci.yml` により、`main` ブランチへの `push` および Pull Request ごとに GitHub Actions で以下を自動実行します：

- `npm run lint`（Biome による静的解析・未使用コード検出 / フォーマットは `npm run format`・`npm run format:check`）
- `npm run typecheck`（TypeScript 型チェック）
- `npm run test:coverage`（ユニットテスト全件＋カバレッジ計測）
- `npm run build`（本番ビルド確認）

CI が失敗した場合、GitHub リポジトリの **Settings → Secrets and variables → Actions** に `DISCORD_CI_WEBHOOK_URL`（通知先チャンネルの Discord Webhook URL）を登録しておくと、ブランチ・コミット・ログ直リンク付きのエラー通知が自動で Discord へ送信されます（未設定時は自動スキップ）。

あわせて `.github/dependabot.yml` により、npm パッケージと GitHub Actions の更新を毎週月曜 9:00（JST）に自動 PR 化します。
