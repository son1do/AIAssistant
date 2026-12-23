export const DASHBOARD_LAYOUT = `</head>
<body>
<div id="top-progress-bar" class="top-progress-bar" aria-hidden="true"></div>
<header class="app-header">
  <div class="hdr-top">
    <div class="hdr-brand">
      <button id="drawer-toggle-btn" class="drawer-btn" type="button" onclick="toggleDrawer()" aria-label="メニューを開く">☰</button>
      <img src="/icon.svg?v=2" alt="" width="24" height="24" class="hdr-logo" />
      <h1 class="hdr-title-pc">Sonido Bot 管理ダッシュボード</h1>
      <span id="mobile-page-title" class="hdr-title-mobile">🩺 概要・障害監視</span>
      <span id="readonly-badge" class="readonly-badge" title="閲覧専用トークンで接続中です（設定変更は不可）">👁️ 閲覧専用</span>
    </div>
    <div class="hdr-actions">
      <select id="global-guild-select" class="hdr-guild-select" onchange="onGlobalGuildFilterChange(this.value)" title="全タブの表示を特定サーバーだけに絞り込み">
        <option value="">🌐 全サーバー</option>
      </select>
      <button id="alert-bell-btn" class="bell-btn hdr-icon-btn" type="button" onclick="toggleAlertCenter()" title="アラートセンター（要対応事項）">🔔<span id="alert-bell-badge" class="bell-badge zero">0</span></button>
      <button id="cmd-palette-btn" class="hdr-search-btn" onclick="openCommandPalette()" title="クイックジャンプ検索 (Ctrl+K)"><span>🔍</span><span class="hdr-btn-lbl"> 検索 (Ctrl+K)</span></button>
      <button id="gemini-billing-btn" class="hdr-billing-btn" onclick="toggleGeminiBillingQuick()" title="Gemini API 課金機能の ON/OFF を即切替">🟢 Gemini API: ON</button>
      <button id="header-hud-pill" class="hud-pill" type="button" onclick="jumpToOverviewResources()" title="Bot 稼働メトリクス（クリックで概要のリソース推移へ）">📡 --ms · 🧠 --MB</button>
      <span id="live-badge" class="badge ok hdr-live-badge">🟢 自動更新 接続中...</span>
      <span id="status-line" class="muted">読み込み中...</span>
      <button id="pwa-install-btn" class="hdr-icon-btn" type="button" onclick="promptDashboardPwaInstall()" title="スマホ/PC にアプリとしてインストール（ホーム画面に追加）" style="display:none">📲</button>
      <button id="theme-btn" class="hdr-theme-btn" onclick="toggleTheme()">☀️ ライト</button>
      <button id="settings-btn" class="hdr-icon-btn" type="button" onclick="openSettingsModal()" title="ダッシュボード環境設定">⚙️</button>
      <button id="refresh-btn" class="hdr-refresh-btn" onclick="refreshAll(true)" title="最新データに更新"><span>🔄</span><span class="hdr-btn-lbl"> 更新</span></button>
    </div>
  </div>
</header>
<div id="drawer-backdrop" class="drawer-backdrop" onclick="closeDrawer()"></div>
<div class="layout">
<nav id="sidebar-nav" class="sidebar">
  <div class="sidebar-top-row">
    <span class="nav-group" style="padding:0">メニュー</span>
    <div class="row" style="gap:4px">
      <button id="sidebar-mini-btn" type="button" class="sidebar-mini-btn" onclick="toggleSidebarMini()" title="サイドバーをアイコンのみに折りたたみ">«</button>
      <button id="drawer-close-btn" type="button" class="drawer-close-btn" onclick="closeDrawer()" aria-label="メニューを閉じる">✕</button>
    </div>
  </div>
  <div class="nav-group">監視・分析</div>
  <button id="tab-overview" class="active" onclick="showTab('overview')"><span>🩺 概要・障害監視</span><span id="badge-overview" class="nav-badge" style="display:none"></span></button>
  <button id="tab-usage" onclick="showTab('usage')"><span>📊 API使用量・健全性</span><span id="badge-usage" class="nav-badge" style="display:none"></span></button>
  <button id="tab-logs" onclick="showTab('logs')"><span>🪵 ログビューア</span><span id="badge-logs" class="nav-badge" style="display:none"></span></button>
  <button id="tab-audit" onclick="showTab('audit')"><span>🕵️ 操作監査ログ</span><span id="badge-audit" class="nav-badge" style="display:none"></span></button>
  <div class="nav-group">コミュニティ・遊び</div>
  <button id="tab-pets" onclick="showTab('pets')"><span>🐾 ペット＆殿堂入り</span><span id="badge-pets" class="nav-badge" style="display:none"></span></button>
  <button id="tab-community" onclick="showTab('community')"><span>🏆 ランキング＆統計</span></button>
  <button id="tab-members" onclick="showTab('members')"><span>🔎 メンバー検索・調整</span><span id="badge-members" class="nav-badge" style="display:none"></span></button>
  <button id="tab-vcstats" onclick="showTab('vcstats')"><span>🎙️ 通話（VC）統計</span><span id="badge-vcstats" class="nav-badge" style="display:none"></span></button>
  <button id="tab-games" onclick="showTab('games')"><span>🎮 ゲーム・ガチャ・おみくじ</span></button>
  <button id="tab-gallery" onclick="showTab('gallery')"><span>🖼️ 画像ギャラリー</span></button>
  <button id="tab-webdj" onclick="showTab('webdj')"><span>🎵 Web DJ ブース</span><span id="badge-webdj" class="nav-badge" style="display:none"></span></button>
  <div class="nav-group">設定・管理</div>
  <button id="tab-composer" onclick="showTab('composer')"><span>📣 メッセージ投稿・予約</span><span id="badge-composer" class="nav-badge" style="display:none"></span></button>
  <button id="tab-monitors" onclick="showTab('monitors')"><span>📡 /monitor 一覧</span><span id="badge-monitors" class="nav-badge" style="display:none"></span></button>
  <button id="tab-tasks" onclick="showTab('tasks')"><span>⏰ タスク・ミュート</span><span id="badge-tasks" class="nav-badge" style="display:none"></span></button>
  <button id="tab-smarthome" onclick="showTab('smarthome')"><span>🏠 スマートホーム・WOL</span></button>
  <button id="tab-ai" onclick="showTab('ai')"><span>⚙️ AI設定・記憶メモ</span></button>
  <button id="tab-playground" onclick="showTab('playground')"><span>🧪 AI プレイグラウンド</span></button>
  <button id="tab-guildsettings" onclick="showTab('guildsettings')"><span>🛡️ 基本設定・権限</span></button>
  <button id="tab-guildadmin" onclick="showTab('guildadmin')"><span>📣 サーバー管理・投稿</span></button>
  <button id="tab-commands" onclick="showTab('commands')"><span>📚 コマンド一覧</span><span id="badge-commands" class="nav-badge" style="display:none"></span></button>
  <button id="tab-ops" onclick="showTab('ops')"><span>🧰 バックアップ・操作</span></button>
</nav>
<main id="app"></main>
</div>
<div id="cmd-palette-backdrop" class="cp-backdrop" onclick="if(event.target===this)closeCommandPalette()">
  <div class="cp-modal" role="dialog" aria-modal="true" aria-label="クイックジャンプ検索">
    <div class="cp-head">
      <span>🔍</span>
      <input id="cmd-palette-input" class="cp-input" placeholder="タブ・機能・サーバー名・/コマンドで検索..." oninput="onCommandPaletteInput(this.value)" />
      <button type="button" onclick="closeCommandPalette()">Esc</button>
    </div>
    <div id="cmd-palette-list" class="cp-list"></div>
    <div class="cp-foot">
      <span>↑↓ 選択 / Enter 移動 / Esc 閉じる</span>
      <span id="cmd-palette-count"></span>
    </div>
  </div>
</div>
<div id="alert-center-backdrop" class="pin-editor" onclick="if(event.target===this)closeAlertCenter()">
  <div class="pin-editor-box" style="width:min(560px,94vw)" role="dialog" aria-modal="true" aria-label="アラートセンター">
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <strong>🔔 アラートセンター（要対応事項）</strong>
      <div class="row">
        <button type="button" onclick="acknowledgeAllAlerts()">✅ すべて確認済み</button>
        <button type="button" onclick="closeAlertCenter()">閉じる</button>
      </div>
    </div>
    <div id="alert-center-list"></div>
  </div>
</div>
<div id="user-detail-backdrop" class="pin-editor" onclick="if(event.target===this)closeUserDetailModal()">
  <div class="ud-modal" role="dialog" aria-modal="true" aria-label="ユーザー詳細プロフィール">
    <div class="row" style="justify-content:space-between;margin-bottom:8px">
      <strong id="user-detail-title">👤 ユーザー詳細</strong>
      <button type="button" onclick="closeUserDetailModal()">閉じる (Esc)</button>
    </div>
    <div id="user-detail-body"><div class="muted">読み込み中...</div></div>
  </div>
</div>
<div id="chart-tooltip" class="chart-tooltip" role="tooltip"></div>
<div id="toast-container" class="toast-container" aria-live="polite" aria-atomic="false"></div>
<div id="shortcuts-backdrop" class="pin-editor" onclick="if(event.target===this)closeShortcutsModal()">
  <div class="pin-editor-box" style="width:min(480px,94vw)" role="dialog" aria-modal="true" aria-label="キーボードショートカット一覧">
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <strong>⌨️ キーボードショートカット</strong>
      <button type="button" onclick="closeShortcutsModal()">閉じる (Esc)</button>
    </div>
    <div class="shortcut-list">
      <div class="shortcut-row"><span>🔍 クイックジャンプ検索</span><span><kbd>Ctrl</kbd> + <kbd>K</kbd></span></div>
      <div class="shortcut-row"><span>🔄 今すぐデータを再読込</span><span><kbd>R</kbd></span></div>
      <div class="shortcut-row"><span>⌨️ このショートカット一覧を表示</span><span><kbd>?</kbd></span></div>
      <div class="shortcut-row"><span>📑 主要タブへ直接移動 (1〜9)</span><span><kbd>1</kbd> 〜 <kbd>9</kbd></span></div>
      <div class="shortcut-row"><span>✕ 開いているモーダルを閉じる</span><span><kbd>Esc</kbd></span></div>
    </div>
    <div class="muted" style="margin-top:10px;font-size:0.75rem">※ 1:概要 / 2:API使用量 / 3:ログ / 4:監査 / 5:ペット / 6:ランキング / 7:ゲーム / 8:監視 / 9:サーバー管理</div>
  </div>
</div>
<div id="settings-backdrop" class="pin-editor" onclick="if(event.target===this)closeSettingsModal()">
  <div class="pin-editor-box" style="width:min(480px,94vw)" role="dialog" aria-modal="true" aria-label="ダッシュボード環境設定">
    <div class="row" style="justify-content:space-between;margin-bottom:12px">
      <strong>⚙️ ダッシュボード環境設定</strong>
      <button type="button" onclick="closeSettingsModal()">閉じる (Esc)</button>
    </div>
    <div class="shortcut-list">
      <div class="shortcut-row">
        <span>🌓 テーマ</span>
        <button type="button" onclick="toggleTheme()">ライト / ダーク切替</button>
      </div>
      <div class="shortcut-row">
        <span>🎨 アクセントカラー</span>
        <div class="row" style="gap:6px">
          <button type="button" class="accent-swatch" data-accent-pick="ocean" style="background:linear-gradient(135deg,#60a5fa,#a78bfa)" onclick="setAccentTheme('ocean')" title="オーシャン"></button>
          <button type="button" class="accent-swatch" data-accent-pick="emerald" style="background:linear-gradient(135deg,#34d399,#06b6d4)" onclick="setAccentTheme('emerald')" title="エメラルド"></button>
          <button type="button" class="accent-swatch" data-accent-pick="sunset" style="background:linear-gradient(135deg,#fb923c,#f472b6)" onclick="setAccentTheme('sunset')" title="サンセット"></button>
          <button type="button" class="accent-swatch" data-accent-pick="mono" style="background:linear-gradient(135deg,#94a3b8,#e2e8f0)" onclick="setAccentTheme('mono')" title="モノクロ"></button>
        </div>
      </div>
      <div class="shortcut-row">
        <span>📐 表示密度</span>
        <button type="button" onclick="toggleDensity()">標準 / コンパクト切替</button>
      </div>
      <div class="shortcut-row">
        <span>📌 サイドバー表示</span>
        <button type="button" onclick="toggleSidebarMini()">通常 / ミニ切替</button>
      </div>
      <div class="shortcut-row">
        <span>🔊 エラー通知音テスト</span>
        <button type="button" onclick="if(typeof playErrorBeep==='function'){playErrorBeep();showToast('🔔 通知音を再生しました','ok');}">テスト再生</button>
      </div>
      <div class="settings-section-title">📊 概要タブの表示ウィジェット</div>
      <div id="settings-widgets-box" class="settings-checks"></div>
      <div class="settings-section-title">🔔 アラート種別ごとの通知＆サウンド設定</div>
      <div id="settings-alerts-box" class="settings-checks"></div>
      <div class="shortcut-row">
        <span>🗂️ カード折りたたみ状態</span>
        <button type="button" onclick="setAllVisibleCardsCollapsed(false);collapsedCardsMap={};persistCollapsedCards();showToast('カード開閉状態をリセットしました','ok')">すべて展開＆初期化</button>
      </div>
      <div class="shortcut-row">
        <span>🧹 UI 設定を初期状態に戻す</span>
        <button type="button" class="danger" onclick="resetDashboardUiPrefs()">一括リセット</button>
      </div>
    </div>
  </div>
</div>
<div id="leave-guild-backdrop" class="pin-editor" onclick="if(event.target===this)closeLeaveGuildModal()">
  <div class="pin-editor-box" style="width:min(440px,94vw)" role="alertdialog" aria-modal="true" aria-labelledby="leave-guild-title" aria-describedby="leave-guild-desc">
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <strong id="leave-guild-title">⚠️ サーバーから Bot を脱退させる</strong>
      <button type="button" onclick="closeLeaveGuildModal()">閉じる (Esc)</button>
    </div>
    <div id="leave-guild-desc" style="font-size:0.88rem;line-height:1.6;margin-bottom:14px">
      <div style="margin-bottom:8px">以下のサーバーから Bot を脱退させます。</div>
      <div style="padding:10px 12px;border-radius:8px;background:var(--bg);border:1px solid var(--border);margin-bottom:10px">
        <div style="font-weight:700;font-size:0.95rem" id="leave-guild-name"></div>
        <div class="muted" style="font-size:0.78rem;margin-top:2px">サーバー ID: <code id="leave-guild-id"></code></div>
      </div>
      <div class="muted" style="font-size:0.8rem">※ 再招待するまでこのサーバーでは Bot のコマンドや通知が利用できなくなります。</div>
    </div>
    <div class="row" style="justify-content:flex-end;gap:8px">
      <button type="button" id="leave-guild-cancel-btn" onclick="closeLeaveGuildModal()">キャンセル</button>
      <button type="button" id="leave-guild-confirm-btn" class="danger" onclick="confirmLeaveGuildFromModal()">🚪 脱退する</button>
    </div>
  </div>
</div>
<div id="app-dialog-backdrop" class="pin-editor" onclick="if(event.target===this)resolveAppDialog(null)">
  <div class="pin-editor-box" style="width:min(440px,94vw)" role="alertdialog" aria-modal="true" aria-labelledby="app-dialog-title">
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <strong id="app-dialog-title">⚠️ 確認</strong>
      <button type="button" onclick="resolveAppDialog(null)">閉じる (Esc)</button>
    </div>
    <div id="app-dialog-message" style="font-size:0.88rem;line-height:1.6;white-space:pre-wrap;margin-bottom:12px"></div>
    <div id="app-dialog-input-wrap" style="display:none;margin-bottom:12px">
      <input id="app-dialog-input" style="width:100%" onkeydown="if(event.key==='Enter'){event.preventDefault();confirmAppDialog();}" />
    </div>
    <div class="row" style="justify-content:flex-end;gap:8px">
      <button type="button" id="app-dialog-cancel-btn" onclick="resolveAppDialog(null)">キャンセル</button>
      <button type="button" id="app-dialog-ok-btn" class="danger" onclick="confirmAppDialog()">実行する</button>
    </div>
  </div>
</div>
<div id="music-mini-bar" style="display:none;position:fixed;left:0;right:0;bottom:0;z-index:850;background:rgba(15,23,42,0.96);backdrop-filter:blur(10px);border-top:1px solid var(--border);padding:8px 16px;box-shadow:0 -4px 20px rgba(0,0,0,0.35)"></div>
<nav id="mobile-tabbar" class="mobile-tabbar" aria-label="モバイルナビゲーション">
  <button type="button" data-mtab="overview" class="active" onclick="showTab('overview')"><span class="mtab-ic">🩺</span><span>概要</span></button>
  <button type="button" data-mtab="usage" onclick="showTab('usage')"><span class="mtab-ic">📊</span><span>使用量</span></button>
  <button type="button" data-mtab="guildadmin" onclick="showTab('guildadmin')"><span class="mtab-ic">🛡️</span><span>管理</span></button>
  <button type="button" data-mtab="monitors" onclick="showTab('monitors')"><span class="mtab-ic">📡</span><span>監視</span></button>
  <button type="button" data-mtab="menu" onclick="toggleDrawer()"><span class="mtab-ic">☰</span><span>メニュー</span></button>
</nav>`;
