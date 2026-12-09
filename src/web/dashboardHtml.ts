export const DASHBOARD_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Discord Gemini Bot — 管理ダッシュボード</title>
<style>
  :root { color-scheme: dark; --bg: #0f1117; --card: #181c26; --card2: #121620; --sidebar: #131722; --btn-bg: #212635; --input-bg: #10141e; --hover-bg: #1d2333; --border: #2a3040; --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff; --ok: #3fb950; --warn: #d29922; --err: #f85149; --log-bg: #0b0e14; }
  html[data-theme="light"] { color-scheme: light; --bg: #f4f6f9; --card: #ffffff; --card2: #f8fafc; --sidebar: #eef1f6; --btn-bg: #ffffff; --input-bg: #ffffff; --hover-bg: #e2e8f0; --border: #d0d7de; --text: #1f2328; --muted: #59636e; --accent: #0969da; --ok: #1a7f37; --warn: #9a6700; --err: #cf222e; --log-bg: #f6f8fa; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); }
  header { position: sticky; top: 0; z-index: 10; display: flex; justify-content: space-between; align-items: center; padding: 12px 20px; border-bottom: 1px solid var(--border); background: var(--card); gap: 10px; flex-wrap: wrap; }
  header h1 { margin: 0; font-size: 1.05rem; }
  .layout { display: flex; min-height: calc(100vh - 53px); }
  nav.sidebar { width: 244px; flex-shrink: 0; display: flex; flex-direction: column; gap: 4px; padding: 14px 10px; border-right: 1px solid var(--border); background: var(--sidebar); }
  .nav-group { font-size: 0.72rem; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; padding: 10px 10px 4px; }
  .nav-group:first-child { padding-top: 2px; }
  nav.sidebar button { width: 100%; text-align: left; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 8px 12px; border: 1px solid transparent; background: transparent; color: var(--text); border-radius: 7px; font-size: 0.85rem; transition: background .12s, border-color .12s; }
  nav.sidebar button:hover { background: var(--hover-bg); border-color: var(--border); }
  nav.sidebar button.active { background: rgba(88, 166, 255, .16); color: var(--accent); border-color: rgba(88, 166, 255, .45); border-left: 3px solid var(--accent); font-weight: 600; }
  .nav-badge { font-size: 0.7rem; padding: 1px 6px; border-radius: 999px; background: var(--hover-bg); color: var(--muted); font-weight: 600; }
  .nav-badge.alert { background: rgba(248, 81, 73, .22); color: var(--err); }
  button { background: var(--btn-bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 0.84rem; }
  button:hover { border-color: var(--accent); }
  button.active { background: var(--accent); color: #0b0e14; border-color: var(--accent); font-weight: 600; }
  button.danger { border-color: var(--err); color: var(--err); }
  main { flex: 1; min-width: 0; padding: 20px 24px; max-width: 1240px; }
  .drawer-btn { display: none; padding: 6px 10px; font-size: 1rem; line-height: 1; }
  .drawer-backdrop { display: none; position: fixed; inset: 0; z-index: 940; background: rgba(0, 0, 0, .55); }
  .drawer-backdrop.open { display: block; }
  .pin-editor { position: fixed; inset: 0; z-index: 995; background: rgba(0, 0, 0, .55); display: none; align-items: center; justify-content: center; }
  .pin-editor.open { display: flex; }
  .pin-editor-box { width: min(460px, 92vw); max-height: 80vh; overflow-y: auto; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
  .bell-btn { position: relative; display: inline-flex; align-items: center; gap: 5px; }
  .bell-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; font-size: 0.72rem; font-weight: 700; background: var(--err); color: #fff; }
  .bell-badge.warn { background: var(--warn); color: #0b0e14; }
  .bell-badge.zero { display: none; }
  .alert-item { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card2); margin-bottom: 8px; }
  .alert-item.critical { border-left: 4px solid var(--err); }
  .alert-item.warn { border-left: 4px solid var(--warn); }
  .alert-item.info { border-left: 4px solid var(--accent); }
  @media (max-width: 900px) {
    header { padding: 10px 12px; }
    header h1 { font-size: 0.94rem; }
    .drawer-btn { display: inline-flex; align-items: center; justify-content: center; }
    #status-line { display: none; }
    nav.sidebar { position: fixed; top: 0; left: 0; bottom: 0; width: 268px; max-width: 82vw; z-index: 950; transform: translateX(-105%); transition: transform .2s ease; overflow-y: auto; box-shadow: 6px 0 28px rgba(0, 0, 0, .45); padding-top: 16px; }
    nav.sidebar.drawer-open { transform: translateX(0); }
    main { padding: 12px; }
    .grid-2 { grid-template-columns: 1fr; }
    .card { padding: 12px; overflow-x: auto; }
    button { min-height: 34px; }
  }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; margin-bottom: 14px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 14px; }
  .card h2, .card h3 { margin: 0 0 10px; font-size: 0.95rem; }
  .kpi { font-size: 1.35rem; font-weight: 700; }
  .muted { color: var(--muted); font-size: 0.82rem; }
  table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.74rem; font-weight: 600; }
  .badge.ok { background: rgba(63,185,80,.18); color: var(--ok); }
  .badge.warn { background: rgba(210,153,34,.2); color: var(--warn); }
  .badge.open { background: rgba(248,81,73,.18); color: var(--err); }
  .bar-bg { width: 100%; height: 10px; background: #262c3a; border-radius: 999px; overflow: hidden; margin: 5px 0; }
  .bar-fill { height: 100%; background: var(--accent); transition: width .2s; }
  .bar-fill.ok { background: var(--ok); }
  .bar-fill.warn { background: var(--warn); }
  .bar-fill.err { background: var(--err); }
  .split-bar { display: flex; height: 12px; border-radius: 999px; overflow: hidden; background: #262c3a; margin: 6px 0; }
  .split-in { background: var(--accent); }
  .split-out { background: var(--ok); }
  input, select { background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 0.84rem; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .pet-card { display: grid; grid-template-columns: 240px 1fr; gap: 14px; background: var(--card2); border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  @media (max-width: 680px) { .pet-card { grid-template-columns: 1fr; } }
  .pet-gif { width: 100%; max-width: 240px; border-radius: 8px; border: 1px solid var(--border); image-rendering: pixelated; background: #0b0e14; }
  .log-box { background: var(--log-bg); border: 1px solid var(--border); border-radius: 8px; padding: 10px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.78rem; max-height: 520px; overflow: auto; white-space: pre-wrap; word-break: break-all; line-height: 1.45; }
  .log-err { color: #ff7b72; }
  .log-warn { color: #e3b341; }
  .mini-bars { display: flex; align-items: flex-end; gap: 4px; height: 96px; padding-top: 8px; }
  .mini-bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; height: 100%; justify-content: flex-end; }
  .mini-bar { width: 100%; background: var(--accent); border-radius: 3px 3px 0 0; min-height: 2px; }
  .mini-bar-lbl { font-size: 0.68rem; color: var(--muted); }
  .embed-preview { border-left: 4px solid var(--accent); background: var(--card2); border-radius: 6px; padding: 10px 12px; margin-top: 8px; }
  .embed-preview-title { font-weight: 700; margin-bottom: 4px; }
  .embed-preview-desc { white-space: pre-wrap; font-size: 0.85rem; }
  .embed-preview-footer { margin-top: 6px; font-size: 0.75rem; color: var(--muted); }
  textarea { background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 0.84rem; font-family: inherit; }
  .cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; margin-top: 8px; }
  .cal-head { text-align: center; font-size: 0.74rem; color: var(--muted); font-weight: 600; padding-bottom: 2px; }
  .cal-empty { min-height: 52px; }
  .cal-cell { min-height: 52px; border-radius: 7px; border: 1px solid var(--border); padding: 5px 6px; display: flex; flex-direction: column; justify-content: space-between; font-size: 0.74rem; transition: transform .1s, border-color .1s; }
  .cal-cell:hover { transform: translateY(-1px); border-color: var(--accent); }
  .cal-day { font-weight: 700; font-size: 0.76rem; }
  .cal-meta { font-size: 0.68rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cal-lv0 { background: var(--card2); }
  .cal-lv1 { background: rgba(63, 185, 80, .18); }
  .cal-lv2 { background: rgba(63, 185, 80, .36); }
  .cal-lv3 { background: rgba(63, 185, 80, .58); }
  .cal-lv4 { background: rgba(63, 185, 80, .82); color: #0b0e14; }
  .cal-lv4 .cal-meta { color: #0b0e14; }
  .cal-legend { display: inline-flex; align-items: center; gap: 4px; font-size: 0.74rem; color: var(--muted); }
  .cal-swatch { display: inline-block; width: 12px; height: 12px; border-radius: 3px; border: 1px solid var(--border); }
  .pg-output { background: var(--log-bg); border: 1px solid var(--border); border-radius: 8px; padding: 12px; white-space: pre-wrap; word-break: break-word; line-height: 1.55; font-size: 0.88rem; min-height: 80px; }
  .mx-btn { padding: 3px 10px; border-radius: 999px; font-size: 0.78rem; min-width: 72px; font-weight: 600; }
  .mx-on { background: rgba(63, 185, 80, .18); color: var(--ok); border-color: rgba(63, 185, 80, .5); }
  .mx-off { background: var(--card2); color: var(--muted); border-color: var(--border); }
  .cp-backdrop { position: fixed; inset: 0; z-index: 999; background: rgba(0, 0, 0, .58); display: none; align-items: flex-start; justify-content: center; padding-top: 10vh; }
  .cp-backdrop.open { display: flex; }
  .cp-modal { width: min(620px, 92vw); background: var(--card); border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 20px 50px rgba(0, 0, 0, .45); overflow: hidden; }
  .cp-head { padding: 12px 14px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 8px; }
  .cp-input { flex: 1; background: var(--input-bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 9px 12px; font-size: 0.95rem; outline: none; }
  .cp-input:focus { border-color: var(--accent); }
  .cp-list { max-height: 55vh; overflow-y: auto; padding: 6px; }
  .cp-item { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--text); text-align: left; cursor: pointer; font-size: 0.88rem; }
  .cp-item:hover, .cp-item.active { background: var(--hover-bg); border-color: var(--accent); }
  .cp-cat { font-size: 0.74rem; color: var(--muted); white-space: nowrap; }
  .cp-foot { padding: 8px 14px; border-top: 1px solid var(--border); font-size: 0.76rem; color: var(--muted); display: flex; justify-content: space-between; }
</style>
</head>
<body>
<header>
  <div class="row" style="gap:8px;flex-wrap:nowrap">
    <button id="drawer-toggle-btn" class="drawer-btn" type="button" onclick="toggleDrawer()" aria-label="メニューを開く">☰</button>
    <h1>🤖 Discord Gemini Bot 管理ダッシュボード</h1>
  </div>
  <div class="row">
    <select id="global-guild-select" onchange="onGlobalGuildFilterChange(this.value)" title="全タブの表示を特定サーバーだけに絞り込み" style="max-width:210px">
      <option value="">🌐 全サーバー</option>
    </select>
    <button id="alert-bell-btn" class="bell-btn" type="button" onclick="toggleAlertCenter()" title="アラートセンター（要対応事項）">🔔<span id="alert-bell-badge" class="bell-badge zero">0</span></button>
    <button id="cmd-palette-btn" onclick="openCommandPalette()" title="クイックジャンプ検索 (Ctrl+K)">🔍 検索 (Ctrl+K)</button>
    <button id="gemini-billing-btn" onclick="toggleGeminiBillingQuick()" title="Gemini API 課金機能の ON/OFF を即切替">🟢 Gemini API: ON</button>
    <span id="live-badge" class="badge ok">🟢 自動更新 接続中...</span>
    <span id="status-line" class="muted">読み込み中...</span>
    <button id="theme-btn" onclick="toggleTheme()">☀️ ライト</button>
    <button onclick="refreshAll()">🔄 更新</button>
  </div>
</header>
<div id="drawer-backdrop" class="drawer-backdrop" onclick="closeDrawer()"></div>
<div class="layout">
<nav id="sidebar-nav" class="sidebar">
  <div class="nav-group">監視・分析</div>
  <button id="tab-overview" class="active" onclick="showTab('overview')"><span>🩺 概要・障害監視</span><span id="badge-overview" class="nav-badge" style="display:none"></span></button>
  <button id="tab-usage" onclick="showTab('usage')"><span>📊 API使用量・健全性</span><span id="badge-usage" class="nav-badge" style="display:none"></span></button>
  <button id="tab-logs" onclick="showTab('logs')"><span>🪵 ログビューア</span><span id="badge-logs" class="nav-badge" style="display:none"></span></button>
  <button id="tab-audit" onclick="showTab('audit')"><span>🕵️ 操作監査ログ</span><span id="badge-audit" class="nav-badge" style="display:none"></span></button>
  <div class="nav-group">コミュニティ・遊び</div>
  <button id="tab-pets" onclick="showTab('pets')"><span>🐾 ペット＆殿堂入り</span><span id="badge-pets" class="nav-badge" style="display:none"></span></button>
  <button id="tab-community" onclick="showTab('community')"><span>🏆 ランキング＆統計</span></button>
  <button id="tab-games" onclick="showTab('games')"><span>🎮 ゲーム・ガチャ・おみくじ</span></button>
  <div class="nav-group">設定・管理</div>
  <button id="tab-monitors" onclick="showTab('monitors')"><span>📡 /monitor 一覧</span><span id="badge-monitors" class="nav-badge" style="display:none"></span></button>
  <button id="tab-tasks" onclick="showTab('tasks')"><span>⏰ タスク・ミュート</span><span id="badge-tasks" class="nav-badge" style="display:none"></span></button>
  <button id="tab-ai" onclick="showTab('ai')"><span>⚙️ AI設定・記憶メモ</span></button>
  <button id="tab-playground" onclick="showTab('playground')"><span>🧪 AI プレイグラウンド</span></button>
  <button id="tab-guildadmin" onclick="showTab('guildadmin')"><span>🛡️ サーバー管理・投稿</span></button>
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
<script>
const token = new URLSearchParams(location.search).get("token") || "";
let activeTab = "overview";
let selectedMonth = "";
let selectedGuildId = "";
let logLevel = "WARN";
let logDate = "";
let logLines = 50;
let logQuery = "";
let logFollow = true;
let logSound = false;
let logNotify = false;
let actKindFilter = "";
let actGuildFilter = "";
let auditCatFilter = "";
let auditResultFilter = "";
let auditQuery = "";
let cmdQuery = "";
let cmdRankScope = "30d";
let memberQuery = "";
let selectedMemberId = "";
let ogiriHofQuery = "";
let monitorCreateKind = "watch";
let watchCreatePlatform = "youtube";
let editingWatchId = "";
let editingSchedId = "";
let memQuery = "";
let memChannelFilter = "";
let editingMemKey = "";
let copyingMemKey = "";
let matrixOnlyIncomplete = false;
let schedulePollOnlyOpen = false;
let expandedEventId = "";
let matrixPendingEnable = null;
const rolePanelDraft = {
  channelId: "",
  title: "",
  description: "",
  items: [],
};
const verifyPanelDraft = {
  channelId: "",
  roleId: "",
  title: "",
  description: "",
  challenge: false,
};
let gifCacheBust = Date.now();
let sugStatusFilter = "all";
let sugSortOrder = "newest";
let bdCalendarGuildFilter = "all";
let usageNotifyTargetType = "channel";
let cmdUnusedMode = "all";
let recapPreview = null;
let recapPreviewMonth = new Date().toISOString().slice(0, 7);
let recapCustomEditorial = "";
let recapUseAi = true;
let rankSimXp = 0;
let rankSimTargetLv = 10;
let rankSimDailyMsgs = 15;
let backupDiffPreview = null;
let tokenAlertScope = "guild";
let globalGuildFilter = (() => {
  try { return localStorage.getItem("dashboard-global-guild") || ""; } catch { return ""; }
})();

function getAllKnownGuilds() {
  const map = new Map();
  for (const g of (state.guildadmin?.guilds || [])) {
    if (g.guildId) map.set(g.guildId, g.guildName || g.guildId);
  }
  for (const g of (state.community?.guilds || [])) {
    if (g.guildId && !map.has(g.guildId)) map.set(g.guildId, g.guildName || g.guildId);
  }
  for (const ch of (state.overview?.textChannels || [])) {
    if (ch.guildId && !map.has(ch.guildId)) map.set(ch.guildId, ch.guildName || ch.guildId);
  }
  for (const ch of (state.overview?.voiceChannels || [])) {
    if (ch.guildId && !map.has(ch.guildId)) map.set(ch.guildId, ch.guildName || ch.guildId);
  }
  return [...map.entries()].map(([guildId, guildName]) => ({ guildId, guildName }));
}

function getGlobalGuildName() {
  if (!globalGuildFilter) return "";
  const found = getAllKnownGuilds().find((g) => g.guildId === globalGuildFilter);
  return found ? found.guildName : globalGuildFilter;
}

function getChannelGuildId(channelId) {
  if (!channelId) return "";
  const tc = (state.overview?.textChannels || []).find((c) => c.id === channelId);
  if (tc && tc.guildId) return tc.guildId;
  const vc = (state.overview?.voiceChannels || []).find((c) => c.id === channelId);
  if (vc && vc.guildId) return vc.guildId;
  return "";
}

function isInGlobalGuild(guildId) {
  if (!globalGuildFilter) return true;
  return guildId === globalGuildFilter;
}

function isChannelInGlobalGuild(channelId) {
  if (!globalGuildFilter) return true;
  const gid = getChannelGuildId(channelId);
  return gid === globalGuildFilter;
}

function syncGlobalGuildSelect() {
  const sel = document.getElementById("global-guild-select");
  if (!sel) return;
  const guilds = getAllKnownGuilds();
  if (globalGuildFilter && guilds.length > 0 && !guilds.some((g) => g.guildId === globalGuildFilter)) {
    globalGuildFilter = "";
    try { localStorage.removeItem("dashboard-global-guild"); } catch {}
  }
  sel.innerHTML =
    '<option value="">🌐 全サーバー (' + guilds.length + ')</option>' +
    guilds.map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === globalGuildFilter ? " selected" : "") + '>🏠 ' + esc(g.guildName) + '</option>').join("");
  sel.value = globalGuildFilter;
}

async function onGlobalGuildFilterChange(guildId) {
  globalGuildFilter = (guildId || "").trim();
  try {
    if (globalGuildFilter) localStorage.setItem("dashboard-global-guild", globalGuildFilter);
    else localStorage.removeItem("dashboard-global-guild");
  } catch {}
  if (globalGuildFilter) {
    selectedGuildId = globalGuildFilter;
    bdCalendarGuildFilter = globalGuildFilter;
    await refreshAll();
  } else {
    bdCalendarGuildFilter = "all";
    render();
  }
}

function renderGlobalGuildBanner() {
  if (!globalGuildFilter) return "";
  return '<div class="card row" style="justify-content:space-between;padding:8px 14px;border-left:4px solid var(--accent);margin-bottom:12px">' +
    '<span>🏠 <strong>サーバー絞り込み中:</strong> ' + esc(getGlobalGuildName()) + ' <span class="muted">(' + esc(globalGuildFilter) + ') — 全タブに自動適用中</span></span>' +
    '<button type="button" onclick="onGlobalGuildFilterChange(\\'\\')">✕ 絞り込み解除</button>' +
  '</div>';
}
let playgroundRunning = false;
let playgroundMode = "single";
let playgroundResult = null;
let playgroundCompareResult = null;
let playgroundError = "";
const playgroundDraft = {
  channelId: "",
  model: "",
  modelA: "gemini-2.5-flash",
  modelB: "gemini-2.5-pro",
  presetKey: "",
  thinkingLevel: "",
  customInstruction: "",
  prompt: "",
};
const BUILTIN_PG_TEMPLATES = [
  {
    id: "builtin-persona",
    name: "🎭 ペルソナ口調チェック",
    builtin: true,
    prompt: "自己紹介と、今日のおすすめの過ごし方を 3 行で教えてください。",
    customInstruction: "",
    presetKey: "",
    model: "",
    thinkingLevel: "low",
  },
  {
    id: "builtin-summary",
    name: "📝 要約・箇条書き品質テスト",
    builtin: true,
    prompt: "以下の議事録を「結論」「決定事項」「次のアクション」の3項目に簡潔に整理してください。\\n・来週金曜21時からオンライン懇親会を開催\\n・司会は田中さん、景品予算は3000円\\n・参加フォームは火曜までに配布",
    customInstruction: "",
    presetKey: "",
    model: "",
    thinkingLevel: "medium",
  },
  {
    id: "builtin-code",
    name: "🛠️ コードレビュー試運転",
    builtin: true,
    prompt: "TypeScript で非同期処理のタイムアウト付きリトライ関数を実装する際の注意点と簡潔なサンプルを提示してください。",
    customInstruction: "シニアエンジニアとして簡潔かつ実践的に回答してください。",
    presetKey: "",
    model: "",
    thinkingLevel: "high",
  },
];
function loadPgTemplates() {
  try {
    const raw = localStorage.getItem("dashboard-pg-templates");
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function persistPgTemplates(list) {
  try {
    localStorage.setItem("dashboard-pg-templates", JSON.stringify(list));
  } catch {}
}
let customPgTemplates = loadPgTemplates();
const state = {
  overview: null,
  usage: null,
  pets: null,
  community: null,
  members: null,
  games: null,
  monitors: null,
  tasks: null,
  ai: null,
  guildadmin: null,
  commands: null,
  commandAnalytics: null,
  ops: null,
  logs: null,
  audit: null,
};

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("theme-btn");
  if (btn) btn.textContent = theme === "light" ? "🌙 ダーク" : "☀️ ライト";
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  const next = cur === "light" ? "dark" : "light";
  try { localStorage.setItem("dashboard-theme", next); } catch {}
  applyTheme(next);
}

try {
  const savedTheme = localStorage.getItem("dashboard-theme");
  if (savedTheme === "light" || savedTheme === "dark") applyTheme(savedTheme);
} catch {}

function setNavBadge(id, text, isAlert = false) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!text) { el.style.display = "none"; return; }
  el.style.display = "inline-block";
  el.textContent = text;
  el.className = "nav-badge" + (isAlert ? " alert" : "");
}

function updateSidebarBadges() {
  const openBreakers = (state.overview?.circuitBreakers || []).filter((c) => c.state === "open").length;
  const permWarns = (state.overview?.permissionChecks || []).filter((p) => p.missing.length > 0).length;
  setNavBadge("badge-overview", openBreakers + permWarns > 0 ? String(openBreakers + permWarns) : "", true);
  setNavBadge("badge-logs", state.logs?.errorCount > 0 ? "ERR " + state.logs.errorCount : "", true);
  setNavBadge("badge-pets", state.pets?.active?.length ? String(state.pets.active.length) : "");
  const monTotal = state.monitors
    ? Object.entries(state.monitors)
        .filter(([k]) => k !== "weatherAreas" && k !== "health")
        .reduce((s, [, a]) => s + (Array.isArray(a) ? a.length : 0), 0)
    : 0;
  setNavBadge("badge-monitors", monTotal > 0 ? String(monTotal) : "");
  const taskTotal = state.tasks
    ? state.tasks.reminders.length +
      state.tasks.digests.length +
      (state.tasks.scheduledAnnouncements || []).length +
      state.tasks.mutedChannels.length
    : 0;
  setNavBadge("badge-tasks", taskTotal > 0 ? String(taskTotal) : "");
  setNavBadge("badge-commands", state.commands?.length ? String(state.commands.length) : "");
  setNavBadge("badge-audit", state.audit?.total ? String(state.audit.total) : "");
}

function withToken(path) {
  if (!token) return path;
  const sep = path.includes("?") ? "&" : "?";
  return path + sep + "token=" + encodeURIComponent(token);
}

async function api(path, opts = {}) {
  const res = await fetch(withToken(path), opts);
  if (!res.ok) {
    let detail = "HTTP " + res.status;
    try {
      const errJson = await res.json();
      if (errJson && errJson.error) detail = errJson.error;
    } catch {}
    throw new Error(detail);
  }
  return res.json();
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}

function getChannelLabel(channelId) {
  const list = state.overview?.textChannels || [];
  const found = list.find((c) => c.id === channelId);
  if (found) return found.guildName + " / #" + found.name;
  const vList = state.overview?.voiceChannels || [];
  const vFound = vList.find((c) => c.id === channelId);
  if (vFound) return vFound.guildName + " / 🔊 " + vFound.name;
  return channelId;
}

function formatChannelDisplay(channelId) {
  const label = getChannelLabel(channelId);
  if (label === channelId) return '<code>' + esc(channelId) + '</code>';
  return esc(label) + ' <span class="muted">(<code>' + esc(channelId) + '</code>)</span>';
}

function buildChannelPicker(id, placeholder, selectedId = "") {
  const rawList = state.overview?.textChannels || [];
  const list = globalGuildFilter ? rawList.filter((c) => c.guildId === globalGuildFilter) : rawList;
  if (list.length === 0) {
    return '<input id="' + id + '" value="' + esc(selectedId) + '" placeholder="' + esc(placeholder || "チャンネルID") + '" />';
  }
  const opts = ['<option value="">チャンネルを選択...</option>']
    .concat(list.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === selectedId ? " selected" : "") + '>' + esc(c.guildName) + ' / #' + esc(c.name) + '</option>'))
    .join("");
  return '<select id="' + id + '" style="min-width:220px">' + opts + '</select>';
}

function getRoleLabel(roleId) {
  if (!roleId) return "なし";
  const list = state.overview?.roles || [];
  const found = list.find((r) => r.id === roleId);
  return found ? "@" + found.name + " (" + found.guildName + ")" : "<@&" + roleId + ">";
}

function buildRolePicker(id, selectedId = "") {
  const rawList = state.overview?.roles || [];
  const list = globalGuildFilter ? rawList.filter((r) => r.guildId === globalGuildFilter) : rawList;
  if (list.length === 0) {
    return '<input id="' + id + '" value="' + esc(selectedId) + '" placeholder="通知ロールID (任意)" style="width:165px" />';
  }
  const opts = ['<option value="">通知ロール: なし</option>']
    .concat(list.map((r) => '<option value="' + esc(r.id) + '"' + (r.id === selectedId ? " selected" : "") + '>' + esc(r.guildName) + ' / @' + esc(r.name) + '</option>'))
    .join("");
  return '<select id="' + id + '" style="min-width:190px">' + opts + '</select>';
}

function showTab(tab) {
  activeTab = tab;
  closeDrawer();
  document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
  document.getElementById("tab-" + tab)?.classList.add("active");
  render();
}

async function refreshLogs() {
  const params = new URLSearchParams({ level: logLevel, lines: String(logLines) });
  if (logDate) params.set("date", logDate);
  state.logs = await api("/api/logs?" + params.toString());
  if (activeTab === "logs") render();
}

async function refreshAll() {
  try {
    const qMonth = selectedMonth ? "?month=" + encodeURIComponent(selectedMonth) : "";
    const qGuild = selectedGuildId ? "?guildId=" + encodeURIComponent(selectedGuildId) : "";
    const logParams = new URLSearchParams({ level: logLevel, lines: String(logLines) });
    if (logDate) logParams.set("date", logDate);

    const [overview, usage, pets, community, members, games, monitors, tasks, ai, guildadmin, commands, commandAnalytics, ops, logs, audit] = await Promise.all([
      api("/api/overview"),
      api("/api/usage" + qMonth),
      api("/api/pets"),
      api("/api/community" + qGuild),
      api("/api/community/members" + (memberQuery ? "?q=" + encodeURIComponent(memberQuery) : "")),
      api("/api/games"),
      api("/api/monitors"),
      api("/api/tasks"),
      api("/api/ai-settings"),
      api("/api/guild-admin"),
      api("/api/commands"),
      api("/api/commands/analytics"),
      api("/api/ops"),
      api("/api/logs?" + logParams.toString()),
      api("/api/audit-log"),
    ]);
    state.overview = overview;
    state.usage = usage;
    state.pets = pets;
    state.community = community;
    state.members = members;
    state.games = games;
    state.monitors = monitors;
    state.tasks = tasks;
    state.ai = ai;
    state.guildadmin = guildadmin;
    state.commands = commands;
    state.commandAnalytics = commandAnalytics;
    state.ops = ops;
    state.logs = logs;
    state.audit = audit;
    updateSidebarBadges();
    updateHeaderBillingButton();
    updateAlertBell();
    syncGlobalGuildSelect();
    if (globalGuildFilter) {
      selectedGuildId = globalGuildFilter;
      bdCalendarGuildFilter = globalGuildFilter;
    } else if (!selectedGuildId && community.selectedGuildId) {
      selectedGuildId = community.selectedGuildId;
    }
    gifCacheBust = Date.now();
    document.getElementById("status-line").textContent =
      "最終更新: " + new Date().toLocaleTimeString() + " / PID " + overview.pid;
    render();
  } catch (e) {
    document.getElementById("status-line").textContent = "取得エラー: " + e.message;
  }
}

async function resetBreaker(key) {
  await api("/api/circuit-breaker/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(key ? { key } : {}),
  });
  await refreshAll();
}

async function saveBudget() {
  const val = Number(document.getElementById("budget-input").value);
  await api("/api/usage/budget", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ monthlyBudgetJpy: val > 0 ? val : null }),
  });
  await refreshAll();
}

async function saveUsageNotifyDirect() {
  const targetType = document.getElementById("un-target-type")?.value || "channel";
  const targetId = targetType === "dm"
    ? (document.getElementById("un-dm-id")?.value.trim() || "")
    : (document.getElementById("un-ch-id")?.value.trim() || "");
  const frequency = document.getElementById("un-freq")?.value || "monthly";
  const time = document.getElementById("un-time")?.value.trim() || "09:00";
  const skipIfEmpty = Boolean(document.getElementById("un-skip-empty")?.checked);
  if (!targetId) {
    alert(targetType === "dm" ? "DM 送信先のユーザーIDを入力してください" : "通知先チャンネルを選択してください");
    return;
  }
  try {
    await api("/api/usage/notifies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetType, targetId, frequency, time, skipIfEmpty }),
    });
    await refreshAll();
  } catch (err) {
    alert("定期通知の保存に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleUsageNotifySkipDirect(id) {
  const list = state.usage?.usageNotifies || [];
  const item = list.find((n) => n.id === id);
  if (!item) return;
  await api("/api/usage/notifies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: item.id,
      targetType: item.targetType,
      targetId: item.targetId,
      frequency: item.frequency,
      time: item.time,
      skipIfEmpty: !item.skipIfEmpty,
    }),
  });
  await refreshAll();
}

async function testUsageNotifyDirect(id) {
  try {
    const res = await api("/api/usage/notifies/" + encodeURIComponent(id) + "/test", {
      method: "POST",
    });
    alert(res.outcome === "skipped" ? "ℹ️ 利用0件のためスキップされました" : "✅ テスト使用量レポートを送信しました！");
  } catch (err) {
    alert("テスト送信に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function removeUsageNotifyDirect(id) {
  if (!confirm("この使用量定期通知を削除しますか？")) return;
  await api("/api/usage/notifies/" + encodeURIComponent(id), {
    method: "DELETE",
  });
  await refreshAll();
}

async function saveUsageTokenAlertDirect() {
  const scope = document.getElementById("ta-scope")?.value || "guild";
  const targetId = scope === "guild"
    ? (document.getElementById("ta-guild-id")?.value.trim() || "")
    : (document.getElementById("ta-user-id")?.value.trim() || "");
  const targetLabel = scope === "user"
    ? (document.getElementById("ta-user-label")?.value.trim() || "")
    : "";
  const period = document.getElementById("ta-period")?.value || "daily";
  const maxTokens = Number(document.getElementById("ta-max-tokens")?.value);
  if (!targetId) {
    alert(scope === "guild" ? "対象サーバーを選択してください" : "対象ユーザーIDを入力してください");
    return;
  }
  if (!Number.isFinite(maxTokens) || maxTokens < 1000) {
    alert("上限トークン数は 1,000 以上で指定してください");
    return;
  }
  try {
    await api("/api/usage/token-alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope,
        targetId,
        ...(targetLabel ? { targetLabel } : {}),
        period,
        maxTokens: Math.round(maxTokens),
      }),
    });
    await refreshAll();
  } catch (err) {
    alert("トークン上限アラートの保存に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function removeUsageTokenAlertDirect(id) {
  if (!confirm("このトークン上限アラートを削除しますか？")) return;
  await api("/api/usage/token-alerts/" + encodeURIComponent(id), {
    method: "DELETE",
  });
  await refreshAll();
}

async function deleteTempVcDirect(channelId, label) {
  if (!confirm("一時 VC「" + (label || channelId) + "」を削除しますか？")) return;
  try {
    await api("/api/guild-admin/tempvcs/" + encodeURIComponent(channelId), {
      method: "DELETE",
    });
    await refreshAll();
  } catch (err) {
    alert("TempVC 削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function cleanupEmptyTempVcsDirect() {
  if (!confirm("空室・存在しない一時 VC をすべて一括クリーンアップしますか？")) return;
  try {
    const res = await api("/api/guild-admin/tempvcs/cleanup", {
      method: "POST",
    });
    alert(
      "🧹 TempVC クリーンアップ完了\\n" +
      "・対象: " + (res.checked || 0) + "件\\n" +
      "・空室削除: " + (res.deleted || 0) + "件\\n" +
      "・消滅済み解除: " + (res.removedStale || 0) + "件\\n" +
      "・通話中スキップ: " + (res.skippedActive || 0) + "件",
    );
    await refreshAll();
  } catch (err) {
    alert("TempVC クリーンアップエラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function updateHeaderBillingButton() {
  const btn = document.getElementById("gemini-billing-btn");
  const cfg = state.overview?.geminiBilling || state.usage?.geminiBilling;
  if (!btn || !cfg) return;
  if (cfg.enabled) {
    btn.className = "";
    btn.textContent = "🟢 Gemini API: ON";
    btn.title = "クリックして Gemini API 課金機能を停止 (OFF)";
  } else {
    btn.className = "danger";
    btn.textContent = "⏸️ Gemini API: OFF";
    btn.title = "クリックして Gemini API 課金機能を再開 (ON)";
  }
}

async function toggleGeminiBillingQuick() {
  const cfg = state.overview?.geminiBilling || state.usage?.geminiBilling || { enabled: true };
  if (cfg.enabled) {
    const reason = prompt("Gemini API（課金対象AI機能）を停止します。理由メモがあれば入力してください（省略可）:", "");
    if (reason === null) return;
    await api("/api/gemini/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, reason }),
    });
  } else {
    await api("/api/gemini/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
  }
  await refreshAll();
}

async function setGeminiBillingFromCard(enabled, prefix) {
  const reasonEl = document.getElementById(prefix + "-gemini-reason");
  const reason = reasonEl ? reasonEl.value.trim() : "";
  await api("/api/gemini/billing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled, reason }),
  });
  await refreshAll();
}

async function toggleGeminiAutoStop(checked) {
  await api("/api/gemini/billing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ autoStopOnBudget100: Boolean(checked) }),
  });
  await refreshAll();
}

async function toggleGuildGeminiBilling(guildId, nextEnabled, guildLabel) {
  let reason = "";
  if (!nextEnabled) {
    const input = prompt(
      "サーバー「" + (guildLabel || guildId) + "」の Gemini 課金機能を停止します。理由メモがあれば入力してください（省略可）:",
      "",
    );
    if (input === null) return;
    reason = input.trim();
  }
  await api("/api/gemini/billing/guild", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guildId,
      enabled: Boolean(nextEnabled),
      reason: nextEnabled ? null : reason,
    }),
  });
  await refreshAll();
}

async function disableGuildGeminiBillingByInput(prefix) {
  const sel = document.getElementById(prefix + "-gemini-guild-id");
  const reasonEl = document.getElementById(prefix + "-gemini-guild-reason");
  const guildId = sel ? sel.value.trim() : "";
  if (!guildId) {
    alert("対象サーバーを選択または入力してください");
    return;
  }
  const reason = reasonEl ? reasonEl.value.trim() : "";
  await api("/api/gemini/billing/guild", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled: false, reason }),
  });
  await refreshAll();
}

function renderGeminiBillingCard(prefix) {
  const cfg = state.overview?.geminiBilling || state.usage?.geminiBilling || { enabled: true };
  const budgetJpy = state.usage?.budgetJpy;
  const statusBadge = cfg.enabled
    ? '<span class="badge ok">🟢 有効 (ON)</span>'
    : '<span class="badge open">⏸️ 停止中（課金防止モード）</span>';
  const updatedText = cfg.updatedAt
    ? new Date(cfg.updatedAt).toLocaleString("ja-JP") + (cfg.updatedBy ? " / " + esc(cfg.updatedBy) : "")
    : "未変更（初期設定）";
  const reasonVal = cfg.reason ? esc(cfg.reason) : "";
  const budgetHint = budgetJpy
    ? "（現在の月間予算: ¥" + Number(budgetJpy).toLocaleString() + "）"
    : "（⚠️ 月間予算が未設定です。使用量タブで予算を設定してください）";
  const disabledGuilds = cfg.disabledGuilds || {};
  const disabledGuildIds = Object.keys(disabledGuilds);
  const guildNameMap = new Map();
  for (const g of (state.guildAdmin?.guilds || [])) {
    if (g.guildId) guildNameMap.set(g.guildId, g.guildName || g.guildId);
  }
  for (const ch of (state.overview?.textChannels || [])) {
    if (ch.guildId && !guildNameMap.has(ch.guildId)) {
      guildNameMap.set(ch.guildId, ch.guildName || ch.guildId);
    }
  }
  for (const gid of disabledGuildIds) {
    if (!guildNameMap.has(gid)) guildNameMap.set(gid, gid);
  }
  const allGuildEntries = [...guildNameMap.entries()].filter(([gid]) => isInGlobalGuild(gid));
  const guildRowsHtml = allGuildEntries.length === 0
    ? '<div class="muted" style="font-size:0.82rem">参加サーバー情報がありません</div>'
    : '<table style="margin-top:6px"><thead><tr><th>サーバー</th><th>課金機能の状態</th><th>操作</th></tr></thead><tbody>' +
        allGuildEntries.map(([gid, gname]) => {
          const ov = disabledGuilds[gid];
          const isDisabled = Boolean(ov);
          const badge = !cfg.enabled
            ? '<span class="badge open">全体停止中</span>' + (isDisabled ? ' <span class="badge warn">個別停止設定あり</span>' : '')
            : isDisabled
              ? '<span class="badge open">⏸️ このサーバーのみ停止中</span>' + (ov.reason ? ' <span class="muted">(' + esc(ov.reason) + ')</span>' : '')
              : '<span class="badge ok">🟢 有効</span>';
          return '<tr>' +
            '<td><strong>' + esc(gname) + '</strong> <span class="muted" style="font-size:0.76rem">(' + esc(gid) + ')</span></td>' +
            '<td>' + badge + '</td>' +
            '<td>' +
              (isDisabled
                ? '<button type="button" onclick="toggleGuildGeminiBilling(\\'' + esc(gid) + '\\', true, \\'' + esc(gname) + '\\')">🟢 再開</button>'
                : '<button type="button" class="danger" onclick="toggleGuildGeminiBilling(\\'' + esc(gid) + '\\', false, \\'' + esc(gname) + '\\')">⏸️ このサーバーのみ停止</button>') +
            '</td>' +
          '</tr>';
        }).join("") +
      '</tbody></table>';
  const disabledSummaryBadge = disabledGuildIds.length > 0
    ? ' <span class="badge warn">🏠 ' + disabledGuildIds.length + 'サーバー個別停止中</span>'
    : '';
  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>💳 Gemini API 課金機能コントロール</h2>' +
        '<div>' + statusBadge + disabledSummaryBadge + '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="' + prefix + '-gemini-reason" value="' + reasonVal + '" placeholder="停止理由メモ（任意・例: 今月の予算節約のため）" style="flex:1;min-width:220px" />' +
        (cfg.enabled
          ? '<button class="danger" onclick="setGeminiBillingFromCard(false, \\'' + prefix + '\\')">⏸️ 課金機能を停止 (OFF)</button>'
          : '<button onclick="setGeminiBillingFromCard(true, \\'' + prefix + '\\')">🟢 課金機能を再開 (ON)</button>') +
      '</div>' +
      '<div class="row" style="justify-content:space-between">' +
        '<label><input type="checkbox" ' + (cfg.autoStopOnBudget100 ? "checked" : "") + ' onchange="toggleGeminiAutoStop(this.checked)" /> 🛑 月間予算 100% 到達時に自動で Gemini API を停止する（オートストップ） <span class="muted">' + budgetHint + '</span></label>' +
        '<span class="muted">最終更新: ' + updatedText + '</span>' +
      '</div>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">' +
        '<div style="font-weight:700;font-size:0.9rem;margin-bottom:4px">🏠 サーバー別 課金機能コントロール（特定サーバーのみ停止）</div>' +
        '<div class="muted" style="font-size:0.78rem;margin-bottom:6px">全体の課金機能が ON のまま、指定したサーバーからの Gemini API 利用だけをブロックできます。</div>' +
        guildRowsHtml +
      '</div>' +
    '</div>'
  );
}

async function removeMonitor(kind, id) {
  if (!confirm("この監視登録 (" + kind + " / " + id + ") を削除しますか？")) return;
  await api("/api/monitors/" + encodeURIComponent(kind) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function removeTask(kind, id) {
  if (!confirm("この項目 (" + kind + " / " + id + ") を削除/解除しますか？")) return;
  await api("/api/tasks/" + encodeURIComponent(kind) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function createReminderDirect() {
  const channelId = document.getElementById("rem-ch")?.value?.trim() || "";
  const message = document.getElementById("rem-msg")?.value?.trim() || "";
  const remindAtRaw = document.getElementById("rem-at")?.value?.trim() || "";
  const repeat = document.getElementById("rem-repeat")?.value || "";
  if (!channelId || !message || !remindAtRaw) {
    alert("通知先チャンネル・内容・通知日時を入力してください");
    return;
  }
  try {
    await api("/api/tasks/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channelId,
        message,
        remindAt: new Date(remindAtRaw).toISOString(),
        repeat: repeat || undefined,
      }),
    });
    ["rem-msg", "rem-at"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    await refreshAll();
  } catch (err) {
    alert("リマインダー登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function saveDigestDirect() {
  const channelId = document.getElementById("dig-ch")?.value?.trim() || "";
  const time = document.getElementById("dig-time")?.value?.trim() || "";
  const topic = document.getElementById("dig-topic")?.value?.trim() || "";
  if (!channelId || !time || !topic) {
    alert("通知先チャンネル・配信時刻・テーマを入力してください");
    return;
  }
  try {
    await api("/api/tasks/digests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId, time, topic }),
    });
    const topicEl = document.getElementById("dig-topic");
    if (topicEl) topicEl.value = "";
    await refreshAll();
  } catch (err) {
    alert("ダイジェスト登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function toLocalDateTimeInput(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

async function saveScheduledEdit(id) {
  const sendAtRaw = document.getElementById("sched-edit-at")?.value?.trim() || "";
  const content = document.getElementById("sched-edit-content")?.value || "";
  const embedTitle = document.getElementById("sched-edit-title")?.value;
  const embedDescription = document.getElementById("sched-edit-desc")?.value;
  const payload = { content };
  if (sendAtRaw) payload.sendAt = new Date(sendAtRaw).toISOString();
  if (embedTitle !== undefined) payload.embedTitle = embedTitle;
  if (embedDescription !== undefined) payload.embedDescription = embedDescription;
  try {
    await api("/api/tasks/scheduled/" + encodeURIComponent(id), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    editingSchedId = "";
    await refreshAll();
  } catch (err) {
    alert("予約投稿の更新エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function sendScheduledNow(id) {
  if (!confirm("この予約投稿を今すぐ Discord へ繰り上げ送信しますか？")) return;
  try {
    await api("/api/tasks/scheduled/" + encodeURIComponent(id) + "/send-now", {
      method: "POST",
    });
    if (editingSchedId === id) editingSchedId = "";
    alert("予約投稿を即時送信しました！");
    await refreshAll();
  } catch (err) {
    alert("即時送信エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function addMemory() {
  const channelId = document.getElementById("mem-ch").value.trim();
  const text = document.getElementById("mem-text").value.trim();
  if (!channelId || !text) { alert("チャンネルIDとメモ内容を入力してください"); return; }
  await api("/api/memories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, text }),
  });
  document.getElementById("mem-text").value = "";
  await refreshAll();
}

async function removeMemory(channelId, id) {
  if (!confirm("この記憶メモを削除しますか？")) return;
  await api("/api/memories/" + encodeURIComponent(channelId) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function saveMemoryInlineEdit(channelId, id) {
  const text = document.getElementById("mem-edit-text")?.value?.trim() || "";
  if (!text) { alert("メモ内容を入力してください"); return; }
  await api("/api/memories/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, id, text }),
  });
  editingMemKey = "";
  await refreshAll();
}

async function copyMemoryToChannel(fromChannelId, id) {
  const toChannelId = document.getElementById("mem-copy-ch")?.value?.trim() || "";
  if (!toChannelId) { alert("コピー先チャンネルを選択してください"); return; }
  await api("/api/memories/copy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fromChannelId, id, toChannelId }),
  });
  copyingMemKey = "";
  alert("記憶メモをコピーしました！");
  await refreshAll();
}

async function importMemoriesFile(inputEl) {
  const file = inputEl?.files?.[0];
  if (!file) return;
  try {
    const rawText = await file.text();
    const parsed = JSON.parse(rawText);
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    if (items.length === 0) {
      alert("有効な記憶メモ配列 (items) が見つかりませんでした");
      return;
    }
    const res = await api("/api/memories/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    alert("インポート完了: 追加 " + res.imported + "件 / スキップ(重複等) " + res.skipped + "件");
    await refreshAll();
  } catch (err) {
    alert("JSON インポートエラー: " + (err instanceof Error ? err.message : String(err)));
  } finally {
    inputEl.value = "";
  }
}

async function submitSuggestionReview(id) {
  const status = document.getElementById("sug-st-" + id)?.value || "open";
  const reviewNote = document.getElementById("sug-note-" + id)?.value?.trim() || "";
  const notifyDiscord = Boolean(document.getElementById("sug-notify-" + id)?.checked);
  const res = await api("/api/suggestions/" + encodeURIComponent(id) + "/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, reviewNote, notifyDiscord }),
  });
  const sync = res.discordSync || {};
  const msg = sync.messageUpdated || sync.notified
    ? "更新しました（元投稿反映: " + (sync.messageUpdated ? "✅" : "-") + " / Discord通知: " + (sync.notified ? "✅" : "-") + "）"
    : "ステータス・コメントを更新しました";
  alert(msg);
  await refreshAll();
}

async function removeQuote(scopeId, id) {
  if (!confirm("この名言を削除しますか？")) return;
  await api("/api/quotes/" + encodeURIComponent(scopeId) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function runManualBackup() {
  const res = await api("/api/ops/backup", { method: "POST" });
  alert("バックアップを作成しました: " + res.fileName + " (" + res.sizeKb + " KB)");
  await refreshAll();
}

async function restoreBackup(fileName) {
  if (!confirm("バックアップ「" + fileName + "」から復元しますか？\\n（現在の状態は自動で事前退避されます）")) return;
  const res = await api("/api/ops/backup/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName }),
  });
  backupDiffPreview = null;
  alert("復元しました: " + res.restoredFrom + "\\n事前退避: " + res.preRestoreBackup);
  await refreshAll();
}

async function saveBackupRetentionDirect() {
  const val = Number(document.getElementById("bk-max-gen")?.value);
  if (!Number.isFinite(val) || val < 1 || val > 90) {
    alert("保存世代数は 1〜90 の整数で指定してください");
    return;
  }
  try {
    const res = await api("/api/ops/backup/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxGenerations: Math.trunc(val) }),
    });
    alert(
      "💾 バックアップ保存世代数を " + res.maxGenerations + " 世代に更新しました" +
      (res.prunedCount > 0 ? "（古いバックアップ " + res.prunedCount + " 件を整理）" : ""),
    );
    await refreshAll();
  } catch (err) {
    alert("保存世代数の更新に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function previewBackupDiff(fileName) {
  try {
    backupDiffPreview = await api(
      "/api/ops/backup/diff?file=" + encodeURIComponent(fileName),
    );
    render();
  } catch (err) {
    alert("差分プレビュー取得エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function runSchedulerNowDirect(name) {
  try {
    const res = await api(
      "/api/ops/schedulers/" + encodeURIComponent(name) + "/run",
      { method: "POST" },
    );
    alert(
      res.ok
        ? "✅ スケジューラー「" + name + "」を実行しました (" + (res.durationMs ?? 0) + " ms)"
        : "⚠️ スケジューラー「" + name + "」でエラーが発生しました: " + (res.error || "不明なエラー"),
    );
    await refreshAll();
  } catch (err) {
    alert("スケジューラー実行エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function resetErrorSummaryDirect(clear) {
  if (!clear && !confirm("全エラー履歴サマリーの集計を現在時刻からリセットしますか？\\n（ログファイル本体は削除されません）")) return;
  try {
    await api("/api/logs/error-summary/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: Boolean(clear) }),
    });
    await refreshAll();
  } catch (err) {
    alert("エラーサマリーリセット失敗: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function clearAuditLogs() {
  if (!confirm("ダッシュボード操作監査ログをすべてクリアしますか？")) return;
  await api("/api/audit-log", { method: "DELETE" });
  await refreshAll();
}

async function saveChannelAiSettings() {
  const channelId = document.getElementById("ai-ch")?.value?.trim() || "";
  if (!channelId) { alert("対象チャンネルを選択してください"); return; }
  const model = document.getElementById("ai-model")?.value?.trim() || "default";
  const thinkingLevel = document.getElementById("ai-thinking")?.value || "high";
  await api("/api/ai-settings/channel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, model, thinkingLevel }),
  });
  await refreshAll();
}

async function toggleGuildGuard(guildId, nextEnabled) {
  await api("/api/guild-admin/guard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled: nextEnabled }),
  });
  await refreshAll();
}

async function toggleGuildMatrix(guildId, guildName, feature, nextEnabled) {
  if (nextEnabled && (feature === "audit" || feature === "welcome" || feature === "tempvc")) {
    matrixPendingEnable = { guildId, guildName, feature };
    render();
    return;
  }
  await api("/api/guild-admin/matrix-toggle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, feature, enabled: nextEnabled }),
  });
  if (matrixPendingEnable && matrixPendingEnable.guildId === guildId && matrixPendingEnable.feature === feature) {
    matrixPendingEnable = null;
  }
  await refreshAll();
}

async function confirmMatrixEnable() {
  if (!matrixPendingEnable) return;
  const channelId = document.getElementById("matrix-ch-input")?.value?.trim() || "";
  if (!channelId) { alert("対象チャンネルを選択または入力してください"); return; }
  try {
    await api("/api/guild-admin/matrix-toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guildId: matrixPendingEnable.guildId,
        feature: matrixPendingEnable.feature,
        enabled: true,
        channelId,
      }),
    });
    matrixPendingEnable = null;
    await refreshAll();
  } catch (e) {
    alert("有効化エラー: " + (e instanceof Error ? e.message : String(e)));
  }
}

async function bulkToggleMatrixFeature(feature, enabled) {
  const guilds = state.guildadmin?.guilds || [];
  if (guilds.length === 0) return;
  const label = feature === "guard" ? "Guard" : feature === "automod" ? "AutoMod" : "Ticket";
  if (!confirm("全 " + guilds.length + " サーバーの " + label + " を一括 " + (enabled ? "ON" : "OFF") + " にしますか？")) return;
  await Promise.all(
    guilds.map((g) =>
      api("/api/guild-admin/matrix-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: g.guildId, feature, enabled }),
      }),
    ),
  );
  await refreshAll();
}

function onSelectAdjustUser() {
  const sel = document.getElementById("adj-user-select");
  const uid = sel?.value || "";
  if (!uid) return;
  const u = (state.community?.knownUsers || []).find((x) => x.userId === uid);
  const idEl = document.getElementById("adj-user-id");
  const nameEl = document.getElementById("adj-user-name");
  if (idEl) idEl.value = uid;
  if (nameEl && u) nameEl.value = u.userName || "";
}

function quickFillAdjust(fieldId, delta) {
  const el = document.getElementById(fieldId);
  if (!el) return;
  const cur = Number(el.value || "0");
  el.value = String((Number.isFinite(cur) ? cur : 0) + delta);
}

async function submitCommunityAdjust() {
  const guildId = state.community?.selectedGuildId || "";
  const userId = document.getElementById("adj-user-id")?.value?.trim() || "";
  const userName = document.getElementById("adj-user-name")?.value?.trim() || "";
  const coinDelta = Number(document.getElementById("adj-coin")?.value || "0");
  const xpDelta = Number(document.getElementById("adj-xp")?.value || "0");
  const setLevelRaw = document.getElementById("adj-level")?.value?.trim() || "";
  const setLevel = setLevelRaw ? Number(setLevelRaw) : null;
  const memo = document.getElementById("adj-memo")?.value?.trim() || "";

  if (!guildId || !userId) {
    alert("対象サーバーとユーザーを選択（またはユーザーIDを入力）してください");
    return;
  }
  if (coinDelta === 0 && xpDelta === 0 && setLevel === null) {
    alert("コイン増減・XP増減・レベル指定のいずれかを入力してください");
    return;
  }
  try {
    const res = await api("/api/community/adjust", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, userId, userName, coinDelta, xpDelta, setLevel, memo }),
    });
    const e = res.entry;
    alert(
      "調整を適用しました！\\n" +
      e.userName + ": Coin " + e.beforeBalance + " → " + e.afterBalance +
      " / Lv." + e.beforeLevel + " → Lv." + e.afterLevel + " (" + e.afterXp + " XP)\\n" +
      "メモ: " + e.memo
    );
    ["adj-coin", "adj-xp", "adj-level", "adj-memo"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    await refreshAll();
  } catch (err) {
    alert("調整エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function saveRankRoleReward() {
  const guildId = state.community?.selectedGuildId || "";
  const level = Number(document.getElementById("rr-level")?.value || "0");
  const roleId = document.getElementById("rr-role")?.value?.trim() || "";
  if (!guildId || !Number.isFinite(level) || level < 1 || level > 500 || !roleId) {
    alert("達成レベル (1〜200) と付与するロールを選択してください");
    return;
  }
  try {
    await api("/api/community/rank-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action: "upsert", level, roleId }),
    });
    const lvEl = document.getElementById("rr-level");
    if (lvEl) lvEl.value = "";
    await refreshAll();
  } catch (err) {
    alert("保存エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function removeRankRoleReward(level) {
  const guildId = state.community?.selectedGuildId || "";
  if (!guildId || !confirm("Lv." + level + " のロール報酬を削除しますか？")) return;
  await api("/api/community/rank-rewards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, action: "remove", level }),
  });
  await refreshAll();
}

async function saveRankNotifyConfig() {
  const guildId = state.community?.selectedGuildId || "";
  if (!guildId) return;
  const notifyLevelUp = Boolean(document.getElementById("rr-notify")?.checked);
  const notifyChannelId = document.getElementById("rr-notify-ch")?.value?.trim() || null;
  await api("/api/community/rank-rewards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, action: "notify", notifyLevelUp, notifyChannelId }),
  });
  await refreshAll();
}

async function createEventDirect() {
  const channelId = document.getElementById("ev-ch")?.value?.trim() || "";
  const title = document.getElementById("ev-title")?.value?.trim() || "";
  const eventAtRaw = document.getElementById("ev-at")?.value?.trim() || "";
  const capRaw = document.getElementById("ev-cap")?.value?.trim() || "";
  const description = document.getElementById("ev-desc")?.value?.trim() || "";
  if (!channelId || !title || !eventAtRaw) {
    alert("通知チャンネル・タイトル・開催日時を入力してください");
    return;
  }
  try {
    await api("/api/guild-admin/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channelId,
        title,
        eventAt: new Date(eventAtRaw).toISOString(),
        capacity: capRaw ? Number(capRaw) : null,
        description: description || undefined,
      }),
    });
    ["ev-title", "ev-at", "ev-cap", "ev-desc"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    await refreshAll();
  } catch (err) {
    alert("イベント登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleEventClosed(id, nextClosed) {
  await api("/api/guild-admin/events/" + encodeURIComponent(id) + "/toggle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ closed: nextClosed }),
  });
  await refreshAll();
}

async function removeEventDirect(id) {
  if (!confirm("このイベントを削除しますか？")) return;
  await api("/api/guild-admin/events/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function sendEventRemindDirect(id) {
  const message = document.getElementById("ev-rem-msg")?.value?.trim() || "";
  const mentionJoined = Boolean(document.getElementById("ev-rem-join")?.checked);
  const mentionMaybe = Boolean(document.getElementById("ev-rem-maybe")?.checked);
  try {
    const res = await api("/api/guild-admin/events/" + encodeURIComponent(id) + "/remind", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, mentionJoined, mentionMaybe }),
    });
    const inp = document.getElementById("ev-rem-msg");
    if (inp) inp.value = "";
    alert("📣 イベント告知を送信しました！（メンション対象: " + (res.mentionedCount || 0) + "人）");
  } catch (err) {
    alert("イベント告知送信エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleSchedulePollCloseDirect(id) {
  await api("/api/guild-admin/schedule-polls/" + encodeURIComponent(id) + "/toggle-close", { method: "POST" });
  await refreshAll();
}

async function removeSchedulePollDirect(id) {
  if (!confirm("この日程調整投票を削除しますか？")) return;
  await api("/api/guild-admin/schedule-polls/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function saveBirthdayDirect() {
  const guildId = document.getElementById("bd-guild")?.value?.trim() || "";
  const userId = document.getElementById("bd-uid")?.value?.trim() || "";
  const userName = document.getElementById("bd-name")?.value?.trim() || "";
  const month = Number(document.getElementById("bd-m")?.value || "0");
  const day = Number(document.getElementById("bd-d")?.value || "0");
  const repeat = document.getElementById("bd-repeat")?.value === "once" ? "once" : "yearly";
  const note = document.getElementById("bd-note")?.value?.trim() || "";
  if (!guildId || !userId || month < 1 || month > 12 || day < 1 || day > 31) {
    alert("サーバー・ユーザーID・月(1-12)・日(1-31)を入力してください");
    return;
  }
  try {
    await api("/api/guild-admin/birthdays", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, userId, userName, month, day, repeat, note }),
    });
    ["bd-uid", "bd-name", "bd-m", "bd-d", "bd-note"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    await refreshAll();
  } catch (err) {
    alert("誕生日登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleBirthdayRepeatDirect(guildId, userId, currentRepeat) {
  const nextRepeat = currentRepeat === "once" ? "yearly" : "once";
  await api("/api/guild-admin/birthdays/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(userId), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repeat: nextRepeat }),
  });
  await refreshAll();
}

async function editBirthdayNoteDirect(guildId, userId, currentNote) {
  const next = prompt("お祝いメッセージに反映するメモを入力（空欄で削除）:", currentNote || "");
  if (next === null) return;
  await api("/api/guild-admin/birthdays/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(userId), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note: next }),
  });
  await refreshAll();
}

function loadBirthdayConfigFormForGuild() {
  const guildId = document.getElementById("bdc-guild")?.value?.trim() || "";
  const cfg = (state.guildadmin?.birthdayConfigs || []).find((c) => c.guildId === guildId);
  const chEl = document.getElementById("bdc-ch");
  const hourEl = document.getElementById("bdc-hour");
  const roleEl = document.getElementById("bdc-role");
  if (chEl) chEl.value = cfg?.channelId || "";
  if (hourEl) hourEl.value = cfg ? String(cfg.hour) : "8";
  if (roleEl) roleEl.value = cfg?.mentionRoleId || "";
}

async function saveBirthdayConfigDirect(enabled) {
  const guildId = document.getElementById("bdc-guild")?.value?.trim() || "";
  if (!guildId) {
    alert("サーバーを選択してください");
    return;
  }
  if (!enabled) {
    await api("/api/guild-admin/birthday-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, enabled: false }),
    });
    await refreshAll();
    return;
  }
  const channelId = document.getElementById("bdc-ch")?.value?.trim() || "";
  const hour = Number(document.getElementById("bdc-hour")?.value ?? "8");
  const mentionRoleId = document.getElementById("bdc-role")?.value?.trim() || "";
  if (!channelId) {
    alert("お祝い投稿先チャンネルを選択してください");
    return;
  }
  await api("/api/guild-admin/birthday-config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled: true, channelId, hour, mentionRoleId: mentionRoleId || null }),
  });
  await refreshAll();
}

function loadQuoteConfigForGuild() {
  const guildId = document.getElementById("qc-guild")?.value?.trim() || "";
  const g = (state.guildadmin?.guilds || []).find((x) => x.guildId === guildId);
  const el = document.getElementById("qc-threshold");
  if (el) el.value = String(g?.quoteThreshold ?? 2);
}

async function saveQuoteConfigDirect() {
  const guildId = document.getElementById("qc-guild")?.value?.trim() || "";
  const threshold = Number(document.getElementById("qc-threshold")?.value || "2");
  if (!guildId || threshold < 1 || threshold > 20) {
    alert("サーバーとしきい値 (1〜20) を入力してください");
    return;
  }
  await api("/api/guild-admin/quote-config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, threshold }),
  });
  await refreshAll();
}

function loadRecapConfigForGuild() {
  const guildId = document.getElementById("rc-guild")?.value?.trim() || "";
  const cfg = (state.guildadmin?.recapConfigs || []).find((c) => c.guildId === guildId);
  const chEl = document.getElementById("rc-ch");
  const hourEl = document.getElementById("rc-hour");
  if (chEl) chEl.value = cfg?.channelId || "";
  if (hourEl) hourEl.value = cfg ? String(cfg.hour) : "9";
}

async function saveRecapConfigDirect(enabled) {
  const guildId = document.getElementById("rc-guild")?.value?.trim() || "";
  if (!guildId) { alert("サーバーを選択してください"); return; }
  if (!enabled) {
    await api("/api/guild-admin/recap-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, enabled: false }),
    });
    await refreshAll();
    return;
  }
  const channelId = document.getElementById("rc-ch")?.value?.trim() || "";
  const hour = Number(document.getElementById("rc-hour")?.value ?? "9");
  if (!channelId) { alert("投稿先チャンネルを選択してください"); return; }
  await api("/api/guild-admin/recap-config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled: true, channelId, hour }),
  });
  await refreshAll();
}

async function loadRecapPreviewDirect() {
  const guildId = document.getElementById("rc-guild")?.value?.trim() || state.guildadmin?.guilds?.[0]?.guildId || "";
  const monthKey = document.getElementById("rc-month")?.value?.trim() || recapPreviewMonth;
  if (!guildId) { alert("サーバーを選択してください"); return; }
  recapPreviewMonth = monthKey;
  try {
    recapPreview = await api(
      "/api/guild-admin/recap/preview?guildId=" +
        encodeURIComponent(guildId) +
        "&month=" +
        encodeURIComponent(monthKey),
    );
    render();
  } catch (err) {
    alert("月間新聞プレビュー取得エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function publishRecapDirect() {
  const guildId = document.getElementById("rc-guild")?.value?.trim() || recapPreview?.guildId || "";
  const channelId = document.getElementById("rc-ch")?.value?.trim() || "";
  const monthKey = document.getElementById("rc-month")?.value?.trim() || recapPreviewMonth;
  const customEditorial = document.getElementById("rc-editorial")?.value?.trim() || recapCustomEditorial.trim();
  if (!guildId || !channelId) {
    alert("サーバーと配信チャンネルを選択してください");
    return;
  }
  if (!confirm(monthKey + " の月間ハイライト新聞を指定チャンネルへ即時発行しますか？")) return;
  try {
    const res = await api("/api/guild-admin/recap/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guildId,
        channelId,
        monthKey,
        useAi: recapUseAi,
        customEditorial: customEditorial || undefined,
      }),
    });
    alert("📰 " + (res.monthLabel || monthKey) + " の月間ハイライト新聞を発行しました！");
  } catch (err) {
    alert("月間新聞発行エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function addTrainAlertDirect() {
  const channelId = document.getElementById("tr-ch")?.value?.trim() || "";
  const lineName = document.getElementById("tr-line")?.value?.trim() || "";
  const commuteOnly = document.getElementById("tr-commute")?.value === "commute";
  const mentionRoleId = document.getElementById("tr-role")?.value?.trim() || "";
  if (!channelId || !lineName) {
    alert("通知チャンネルと路線名（例: 山手線）を入力してください");
    return;
  }
  await api("/api/guild-admin/train-alerts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, lineName, commuteOnly, mentionRoleId: mentionRoleId || null }),
  });
  const lineEl = document.getElementById("tr-line");
  if (lineEl) lineEl.value = "";
  await refreshAll();
}

async function toggleTrainCommuteDirect(id, currentCommute) {
  await api("/api/guild-admin/train-alerts/" + encodeURIComponent(id), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commuteOnly: !currentCommute }),
  });
  await refreshAll();
}

async function removeTrainAlertDirect(id) {
  if (!confirm("この電車遅延アラートを削除しますか？")) return;
  await api("/api/guild-admin/train-alerts/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function removeBirthdayDirect(guildId, userId) {
  if (!confirm("この誕生日登録を削除しますか？")) return;
  await api("/api/guild-admin/birthdays/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(userId), { method: "DELETE" });
  await refreshAll();
}

function exportGuildConfigDirect() {
  const guildId = document.getElementById("gexp-guild")?.value?.trim() || "";
  if (!guildId) { alert("エクスポートするサーバーを選択してください"); return; }
  location.href = withToken("/api/guild-admin/export?guildId=" + encodeURIComponent(guildId));
}

async function importGuildConfigFile(inputEl) {
  const file = inputEl?.files?.[0];
  if (!file) return;
  const targetGuildId = document.getElementById("gimp-guild")?.value?.trim() || "";
  if (!targetGuildId) {
    alert("インポート先のサーバーを選択してください");
    inputEl.value = "";
    return;
  }
  const targetMemoryChannelId = document.getElementById("gimp-mem-ch")?.value?.trim() || "";
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== "object") {
      throw new Error("不正な JSON 形式です");
    }
    const srcLabel = parsed.sourceGuildName || parsed.sourceGuildId || file.name;
    if (!confirm("「" + srcLabel + "」の設定をサーバーへインポート（上書き・追加）しますか？")) {
      inputEl.value = "";
      return;
    }
    const res = await api("/api/guild-admin/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetGuildId,
        targetMemoryChannelId: targetMemoryChannelId || null,
        config: parsed,
      }),
    });
    const a = res.applied || {};
    alert(
      "📦 インポート完了！\\n" +
      "• Guard: " + (a.adminGuard ? "反映" : "-") +
      " / AutoMod: " + (a.autoMod ? "反映" : "-") +
      " / Welcome: " + (a.welcome ? "反映" : "-") + "\\n" +
      "• 誕生日: " + (a.birthdays || 0) + "件 / ランク報酬: " + (a.rankConfig ? "反映" : "-") + " / 記憶メモ: " + (a.memories || 0) + "件"
    );
    await refreshAll();
  } catch (err) {
    alert("サーバー設定インポートエラー: " + (err instanceof Error ? err.message : String(err)));
  } finally {
    inputEl.value = "";
  }
}

async function createCountdownDirect() {
  const channelId = document.getElementById("cd-ch")?.value?.trim() || "";
  const title = document.getElementById("cd-title")?.value?.trim() || "";
  const targetDate = document.getElementById("cd-date")?.value?.trim() || "";
  const mode = document.getElementById("cd-mode")?.value || "milestones";
  const hour = Number(document.getElementById("cd-hour")?.value || "8");
  if (!channelId || !title || !targetDate) {
    alert("通知チャンネル・タイトル・目標日を入力してください");
    return;
  }
  try {
    await api("/api/guild-admin/countdowns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId, title, targetDate, mode, hour }),
    });
    ["cd-title", "cd-date"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    await refreshAll();
  } catch (err) {
    alert("カウントダウン登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function removeCountdownDirect(id) {
  if (!confirm("このカウントダウンを削除しますか？")) return;
  await api("/api/guild-admin/countdowns/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

function onRolePanelChannelChange(chId) {
  const prevGuild = (state.overview?.textChannels || []).find((c) => c.id === rolePanelDraft.channelId)?.guildId || "";
  const nextGuild = (state.overview?.textChannels || []).find((c) => c.id === chId)?.guildId || "";
  rolePanelDraft.channelId = chId;
  if (prevGuild && nextGuild && prevGuild !== nextGuild) {
    rolePanelDraft.items = [];
  }
  render();
}

function addRolePanelItem() {
  if (rolePanelDraft.items.length >= 5) {
    alert("ボタンは最大 5 個まで追加できます");
    return;
  }
  const roleId = document.getElementById("rp-role-select")?.value?.trim() || "";
  if (!roleId) {
    alert("追加するロールを選択してください");
    return;
  }
  if (rolePanelDraft.items.some((x) => x.id === roleId)) {
    alert("そのロールはすでに追加されています");
    return;
  }
  const roleMeta = (state.overview?.roles || []).find((r) => r.id === roleId);
  const label = document.getElementById("rp-label")?.value?.trim() || "";
  rolePanelDraft.items.push({
    id: roleId,
    name: roleMeta?.name || roleId,
    label: label || roleMeta?.name || roleId,
  });
  const lblEl = document.getElementById("rp-label");
  if (lblEl) lblEl.value = "";
  render();
}

function removeRolePanelItem(roleId) {
  rolePanelDraft.items = rolePanelDraft.items.filter((x) => x.id !== roleId);
  render();
}

async function submitRolePanel() {
  const channelId = rolePanelDraft.channelId || document.getElementById("rp-ch")?.value?.trim() || "";
  const title = (document.getElementById("rp-title")?.value || rolePanelDraft.title || "").trim();
  const description = (document.getElementById("rp-desc")?.value || rolePanelDraft.description || "").trim();
  if (!channelId || !title || rolePanelDraft.items.length === 0) {
    alert("送信先チャンネル・タイトル・ロールボタン（1個以上）を設定してください");
    return;
  }
  try {
    const res = await api("/api/ops/role-panel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channelId,
        title,
        description: description || undefined,
        roles: rolePanelDraft.items.map((x) => ({ id: x.id, label: x.label })),
      }),
    });
    rolePanelDraft.title = "";
    rolePanelDraft.description = "";
    rolePanelDraft.items = [];
    alert("ロールパネルを投稿しました！（ボタン " + res.roleCount + "個 / Message ID: " + res.messageId + "）");
    render();
  } catch (err) {
    alert("ロールパネル投稿エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function loadTicketFormForGuild() {
  const guildId = document.getElementById("tk-guild")?.value?.trim() || "";
  const g = (state.guildadmin?.guilds || []).find((x) => x.guildId === guildId);
  const roleEl = document.getElementById("tk-role");
  const chEl = document.getElementById("tk-log-ch");
  if (roleEl) roleEl.value = g?.ticketSupportRoleId || "";
  if (chEl) chEl.value = g?.ticketLogChannelId || "";
}

async function saveTicketDirect(enabled) {
  const guildId = document.getElementById("tk-guild")?.value?.trim() || "";
  if (!guildId) { alert("対象サーバーを選択してください"); return; }
  const supportRoleId = document.getElementById("tk-role")?.value?.trim() || null;
  const logChannelId = document.getElementById("tk-log-ch")?.value?.trim() || null;
  await api("/api/guild-admin/ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled, supportRoleId, logChannelId }),
  });
  await refreshAll();
}

function loadTempVcFormForGuild() {
  const guildId = document.getElementById("tvc-guild")?.value?.trim() || "";
  const g = (state.guildadmin?.guilds || []).find((x) => x.guildId === guildId);
  const lobbyEl = document.getElementById("tvc-lobby");
  const tplEl = document.getElementById("tvc-tpl");
  const limEl = document.getElementById("tvc-limit");
  if (lobbyEl) lobbyEl.value = g?.tempVcLobbyId || "";
  if (tplEl) tplEl.value = g?.tempVcNameTemplate || "🔊 {user} の部屋";
  if (limEl) limEl.value = g?.tempVcUserLimit ? String(g.tempVcUserLimit) : "";
}

async function saveTempVcDirect(enabled) {
  const guildId = document.getElementById("tvc-guild")?.value?.trim() || "";
  if (!guildId) { alert("対象サーバーを選択してください"); return; }
  const lobbyChannelId = document.getElementById("tvc-lobby")?.value?.trim() || "";
  if (enabled && !lobbyChannelId) { alert("ロビーボイスチャンネルを選択または入力してください"); return; }
  const nameTemplate = document.getElementById("tvc-tpl")?.value?.trim() || "🔊 {user} の部屋";
  const limitRaw = document.getElementById("tvc-limit")?.value?.trim() || "";
  const userLimit = limitRaw ? Number(limitRaw) : null;
  await api("/api/guild-admin/tempvc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled, lobbyChannelId, nameTemplate, userLimit }),
  });
  await refreshAll();
}

async function savePresence(mode) {
  const kind = document.getElementById("presence-kind")?.value || "playing";
  const text = document.getElementById("presence-text")?.value?.trim() || "";
  if (mode === "manual" && !text) { alert("表示文言を入力してください"); return; }
  await api("/api/ops/presence", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(mode === "manual" ? { mode, kind, text } : { mode: "auto" }),
  });
  await refreshAll();
}

async function clearChannelHistory(channelId) {
  if (!confirm("チャンネル (" + channelId + ") の会話履歴をリセットしますか？")) return;
  await api("/api/history/" + encodeURIComponent(channelId), { method: "DELETE" });
  await refreshAll();
}

async function triggerPoll(kind) {
  const res = await api("/api/ops/poll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind }),
  });
  alert(kind + " 手動チェック完了: 確認 " + res.checked + "件 / 通知 " + res.notified + "件 / エラー " + res.errors + "件");
  await refreshAll();
}

async function refreshPriceAlertsDirect() {
  try {
    const res = await api("/api/monitors/price/refresh", { method: "POST" });
    alert("💹 価格アラートの現在価格を更新しました（更新 " + (res.updated || 0) + "件 / エラー " + (res.errors || 0) + "件）");
    await refreshAll();
  } catch (err) {
    alert("価格更新エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function triggerBatchPoll() {
  const checks = [...document.querySelectorAll(".mon-health-chk:checked")].map((el) => el.value);
  if (checks.length === 0) {
    alert("テスト実行する監視タイプを 1 つ以上選択してください");
    return;
  }
  const res = await api("/api/ops/poll-batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kinds: checks }),
  });
  const lines = (res.results || []).map(
    (r) => "• " + r.kind + ": 確認 " + r.checked + " / 通知 " + r.notified + " / エラー " + r.errors,
  );
  alert("▶️ 選択監視の一括チェック完了！\\n" + lines.join("\\n"));
  await refreshAll();
}

async function sendAnnouncement() {
  const channelId = document.getElementById("ann-ch")?.value?.trim() || "";
  const message = document.getElementById("ann-msg")?.value?.trim() || "";
  const title = document.getElementById("ann-emb-title")?.value?.trim() || "";
  const description = document.getElementById("ann-emb-desc")?.value?.trim() || "";
  const color = document.getElementById("ann-emb-color")?.value || "#58a6ff";
  const footer = document.getElementById("ann-emb-footer")?.value?.trim() || "";
  const imageUrl = document.getElementById("ann-emb-img")?.value?.trim() || "";
  const sendAtRaw = document.getElementById("ann-send-at")?.value?.trim() || "";
  const hasEmbed = Boolean(title || description || footer || imageUrl);
  if (!channelId || (!message && !hasEmbed)) {
    alert("送信先チャンネルと本文または Embed 内容を入力してください");
    return;
  }
  const body = {
    channelId,
    message: message || undefined,
    embed: hasEmbed ? { title, description, color, footer, imageUrl } : undefined,
    sendAt: sendAtRaw ? new Date(sendAtRaw).toISOString() : undefined,
  };
  const res = await api("/api/ops/announce", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  ["ann-msg", "ann-emb-title", "ann-emb-desc", "ann-emb-footer", "ann-emb-img", "ann-send-at"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  alert(res.scheduled ? "予約投稿を登録しました！ (" + new Date(res.sendAt).toLocaleString() + ")" : "アナウンスを送信しました！");
  await refreshAll();
}

function updateEmbedPreview() {
  const box = document.getElementById("ann-preview-box");
  if (!box) return;
  const title = document.getElementById("ann-emb-title")?.value?.trim() || "";
  const desc = document.getElementById("ann-emb-desc")?.value?.trim() || "";
  const color = document.getElementById("ann-emb-color")?.value || "#58a6ff";
  const footer = document.getElementById("ann-emb-footer")?.value?.trim() || "";
  const img = document.getElementById("ann-emb-img")?.value?.trim() || "";
  box.style.borderLeftColor = color;
  if (!title && !desc && !footer && !img) {
    box.innerHTML = '<div class="muted">Embed タイトルや説明を入力するとここに Discord 風プレビューが表示されます</div>';
    return;
  }
  box.innerHTML =
    (title ? '<div class="embed-preview-title">' + esc(title) + '</div>' : '') +
    (desc ? '<div class="embed-preview-desc">' + esc(desc) + '</div>' : '') +
    (img && /^https?:\\/\\//i.test(img) ? '<img src="' + esc(img) + '" style="max-width:100%;max-height:180px;border-radius:6px;margin-top:8px" />' : '') +
    (footer ? '<div class="embed-preview-footer">' + esc(footer) + '</div>' : '');
}

async function resyncCommands() {
  if (!confirm("参加中の全サーバーへスラッシュコマンドを再登録しますか？")) return;
  const res = await api("/api/ops/resync-commands", { method: "POST" });
  alert("スラッシュコマンドを再登録しました (" + res.commandCount + "コマンド / " + res.guildCount + "サーバー)");
}

function loadPersonaForChannel() {
  const channelId = document.getElementById("persona-ch")?.value?.trim() || "";
  const ch = (state.ai?.channels || []).find((c) => c.channelId === channelId);
  const presetEl = document.getElementById("persona-preset");
  const customEl = document.getElementById("persona-custom");
  if (presetEl) presetEl.value = ch?.personaPreset && ch.personaPreset !== "custom" ? ch.personaPreset : "default";
  if (customEl) customEl.value = ch?.personaInstruction || "";
}

async function saveChannelPersona(mode) {
  const channelId = document.getElementById("persona-ch")?.value?.trim() || "";
  if (!channelId) { alert("対象チャンネルを選択してください"); return; }
  const payload = { channelId };
  if (mode === "custom") {
    const customInstruction = document.getElementById("persona-custom")?.value?.trim() || "";
    if (!customInstruction) { alert("カスタムシステムプロンプトを入力してください"); return; }
    payload.customInstruction = customInstruction;
  } else {
    payload.presetKey = document.getElementById("persona-preset")?.value || "default";
  }
  const res = await api("/api/ai-settings/persona", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  alert("ペルソナを更新しました: " + (res.persona?.label || "完了"));
  await refreshAll();
}

async function runAiPlayground() {
  if (playgroundRunning) return;
  const prompt = (document.getElementById("pg-prompt")?.value || "").trim();
  if (!prompt) { alert("テストするプロンプトを入力してください"); return; }
  playgroundDraft.channelId = document.getElementById("pg-ch")?.value || "";
  playgroundDraft.model = document.getElementById("pg-model")?.value?.trim() || playgroundDraft.model;
  playgroundDraft.modelA = document.getElementById("pg-model-a")?.value?.trim() || playgroundDraft.modelA;
  playgroundDraft.modelB = document.getElementById("pg-model-b")?.value?.trim() || playgroundDraft.modelB;
  playgroundDraft.presetKey = document.getElementById("pg-preset")?.value || "";
  playgroundDraft.thinkingLevel = document.getElementById("pg-thinking")?.value || "";
  playgroundDraft.customInstruction = document.getElementById("pg-sys")?.value || "";
  playgroundDraft.prompt = prompt;

  playgroundRunning = true;
  playgroundError = "";
  render();
  try {
    if (playgroundMode === "compare") {
      const res = await api("/api/ai/playground/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          channelId: playgroundDraft.channelId || undefined,
          presetKey: playgroundDraft.presetKey || undefined,
          thinkingLevel: playgroundDraft.thinkingLevel || undefined,
          customInstruction: playgroundDraft.customInstruction.trim() || undefined,
          modelA: playgroundDraft.modelA || "gemini-2.5-flash",
          modelB: playgroundDraft.modelB || "gemini-2.5-pro",
        }),
      });
      playgroundCompareResult = { ...res, prompt };
    } else {
      const res = await api("/api/ai/playground", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          channelId: playgroundDraft.channelId || undefined,
          model: playgroundDraft.model || undefined,
          presetKey: playgroundDraft.presetKey || undefined,
          thinkingLevel: playgroundDraft.thinkingLevel || undefined,
          customInstruction: playgroundDraft.customInstruction.trim() || undefined,
        }),
      });
      playgroundResult = { ...res, prompt };
    }
  } catch (e) {
    playgroundError = e instanceof Error ? e.message : String(e);
  } finally {
    playgroundRunning = false;
    await refreshAll();
  }
}

function savePgTemplate() {
  const name = (document.getElementById("pg-tpl-name")?.value || "").trim();
  const prompt = (document.getElementById("pg-prompt")?.value || playgroundDraft.prompt || "").trim();
  if (!name || !prompt) {
    alert("テンプレート名とプロンプト本文を入力してください");
    return;
  }
  const tpl = {
    id: "tpl-" + Date.now(),
    name: name.slice(0, 60),
    prompt,
    customInstruction: document.getElementById("pg-sys")?.value || "",
    presetKey: document.getElementById("pg-preset")?.value || "",
    model: document.getElementById("pg-model")?.value?.trim() || "",
    thinkingLevel: document.getElementById("pg-thinking")?.value || "",
  };
  customPgTemplates = [tpl, ...customPgTemplates].slice(0, 30);
  persistPgTemplates(customPgTemplates);
  const nameEl = document.getElementById("pg-tpl-name");
  if (nameEl) nameEl.value = "";
  render();
}

function applyPgTemplate(id) {
  const all = BUILTIN_PG_TEMPLATES.concat(customPgTemplates);
  const tpl = all.find((t) => t.id === id);
  if (!tpl) return;
  playgroundDraft.prompt = tpl.prompt || "";
  playgroundDraft.customInstruction = tpl.customInstruction || "";
  playgroundDraft.presetKey = tpl.presetKey || "";
  if (tpl.model) playgroundDraft.model = tpl.model;
  playgroundDraft.thinkingLevel = tpl.thinkingLevel || "";
  render();
}

function deletePgTemplate(id) {
  if (!confirm("このテンプレートを削除しますか？")) return;
  customPgTemplates = customPgTemplates.filter((t) => t.id !== id);
  persistPgTemplates(customPgTemplates);
  render();
}

async function setChannelMuteDirect(muted) {
  const channelId = document.getElementById("ctrl-ch")?.value?.trim() || "";
  if (!channelId) { alert("対象チャンネルを選択してください"); return; }
  await api("/api/ai-settings/mute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, muted }),
  });
  await refreshAll();
}

async function setTranslateBridgeDirect() {
  const channelId = document.getElementById("ctrl-ch")?.value?.trim() || "";
  const pair = document.getElementById("ctrl-bridge")?.value || "off";
  if (!channelId) { alert("対象チャンネルを選択してください"); return; }
  await api("/api/ai-settings/translate-bridge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, pair }),
  });
  await refreshAll();
}

function loadStickyFormForChannel() {
  const channelId = document.getElementById("sticky-ch")?.value?.trim() || "";
  const ch = (state.ai?.channels || []).find((c) => c.channelId === channelId);
  const titleEl = document.getElementById("sticky-title");
  const contentEl = document.getElementById("sticky-content");
  const cdEl = document.getElementById("sticky-cd");
  if (titleEl) titleEl.value = ch?.stickyTitle || "";
  if (contentEl) contentEl.value = ch?.stickyContent || "";
  if (cdEl) cdEl.value = String(ch?.stickyCooldownSec || 10);
  updateStickyPreview();
}

function updateStickyPreview() {
  const box = document.getElementById("sticky-preview-box");
  if (!box) return;
  const title = (document.getElementById("sticky-title")?.value || "").trim() || "このチャンネルの案内";
  const content = (document.getElementById("sticky-content")?.value || "").replace(/\\n/g, "\\n").trim() || "ここに固定表示される案内文のプレビューが表示されます。";
  const cd = Number(document.getElementById("sticky-cd")?.value || "10") || 10;
  box.innerHTML =
    '<div class="embed-preview-title">📌 ' + esc(title) + '</div>' +
    '<div class="embed-preview-desc" style="white-space:pre-wrap">' + esc(content) + '</div>' +
    '<div class="muted" style="margin-top:6px;font-size:0.75rem">固定案内メッセージ (/sticky) ・ 再掲クールダウン: ' + cd + '秒</div>';
}

async function saveStickyDirect(enabled, postNow = false) {
  const channelId = document.getElementById("sticky-ch")?.value?.trim() || "";
  if (!channelId) { alert("対象チャンネルを選択してください"); return; }
  const title = document.getElementById("sticky-title")?.value?.trim() || "";
  const content = document.getElementById("sticky-content")?.value?.trim() || "";
  const cooldownSec = Number(document.getElementById("sticky-cd")?.value || "10");
  if (enabled && !content) { alert("固定メッセージ本文を入力してください"); return; }
  const res = await api("/api/ai-settings/sticky", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channelId, enabled, title, content, cooldownSec, postNow: Boolean(postNow) }),
  });
  if (postNow && res?.postedNow) {
    alert("📌 固定メッセージを保存し、チャンネルへ即時投稿しました！");
  }
  await refreshAll();
}

function onVerifyPanelChannelChange(chId) {
  const prevGuild = (state.overview?.textChannels || []).find((c) => c.id === verifyPanelDraft.channelId)?.guildId || "";
  const nextGuild = (state.overview?.textChannels || []).find((c) => c.id === chId)?.guildId || "";
  verifyPanelDraft.channelId = chId;
  if (prevGuild && nextGuild && prevGuild !== nextGuild) {
    verifyPanelDraft.roleId = "";
  }
  render();
}

async function submitVerifyPanel() {
  const channelId = verifyPanelDraft.channelId || document.getElementById("vp-ch")?.value?.trim() || "";
  const roleId = verifyPanelDraft.roleId || document.getElementById("vp-role")?.value?.trim() || "";
  const title = (document.getElementById("vp-title")?.value || verifyPanelDraft.title || "").trim();
  const description = (document.getElementById("vp-desc")?.value || verifyPanelDraft.description || "").trim();
  const challenge = Boolean(document.getElementById("vp-challenge")?.checked ?? verifyPanelDraft.challenge);
  if (!channelId || !roleId) {
    alert("投稿先チャンネルと認証ロールを選択してください");
    return;
  }
  try {
    const res = await api("/api/ops/verify-panel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId, roleId, title, description, challenge }),
    });
    alert("⚖️ 認証パネルを投稿しました！（付与ロール: @" + (res.roleName || roleId) + "）");
    verifyPanelDraft.title = "";
    verifyPanelDraft.description = "";
    await refreshAll();
  } catch (err) {
    alert("認証パネル投稿エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function saveAutoModDirect(enabled) {
  const guildId = document.getElementById("am-guild")?.value?.trim() || "";
  if (!guildId) { alert("対象サーバーを選択してください"); return; }
  await api("/api/guild-admin/automod", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guildId,
      enabled,
      blockInvites: Boolean(document.getElementById("am-inv")?.checked),
      blockSpam: Boolean(document.getElementById("am-spam")?.checked),
      deleteOffending: Boolean(document.getElementById("am-del")?.checked),
      spamMaxMessages: Number(document.getElementById("am-max")?.value || "5"),
      spamWindowSec: Number(document.getElementById("am-win")?.value || "8"),
    }),
  });
  await refreshAll();
}

function expandWelcomePreview(tpl, serverName) {
  return String(tpl || "")
    .replace(/\\n/g, "\\n")
    .replace(/\{user\}/gi, "@サンプルユーザー")
    .replace(/\{username\}/gi, "サンプルユーザー")
    .replace(/\{server\}/gi, serverName || "テストサーバー")
    .replace(/\{memberCount\}/gi, "42");
}

function loadWelcomeFormForGuild() {
  const guildId = document.getElementById("wel-guild")?.value?.trim() || "";
  const g = (state.guildadmin?.guilds || []).find((x) => x.guildId === guildId);
  const chEl = document.getElementById("wel-ch");
  const joinEl = document.getElementById("wel-join");
  const leaveEl = document.getElementById("wel-leave");
  const sendLeaveEl = document.getElementById("wel-send-leave");
  if (chEl) chEl.value = g?.welcomeChannelId || "";
  if (joinEl) joinEl.value = g?.welcomeMessage || "";
  if (leaveEl) leaveEl.value = g?.welcomeLeaveMessage || "";
  if (sendLeaveEl) sendLeaveEl.checked = Boolean(g?.welcomeSendLeave);
  updateWelcomePreview();
}

function updateWelcomePreview() {
  const box = document.getElementById("wel-preview-box");
  if (!box) return;
  const guildId = document.getElementById("wel-guild")?.value?.trim() || "";
  const g = (state.guildadmin?.guilds || []).find((x) => x.guildId === guildId);
  const serverName = g?.guildName || "このサーバー";
  const rawJoin = (document.getElementById("wel-join")?.value || "").trim() ||
    "ようこそ {user} さん！**{server}** へ参加ありがとうございます！🎉\\nまずはルールやロール取得チャンネルをチェックしてね（現在 **{memberCount} 人目** のメンバーです）。";
  const rawLeave = (document.getElementById("wel-leave")?.value || "").trim() ||
    "👋 **{username}** さんが **{server}** を退出しました（現在のメンバー数: {memberCount} 人）。";
  const sendLeave = Boolean(document.getElementById("wel-send-leave")?.checked);
  const joinHtml =
    '<div class="embed-preview" style="border-left-color:#34a853">' +
      '<div class="embed-preview-title">👋 ようこそ、サンプルユーザー さん！</div>' +
      '<div class="embed-preview-desc" style="white-space:pre-wrap">' + esc(expandWelcomePreview(rawJoin, serverName)) + '</div>' +
      '<div class="embed-preview-footer">' + esc(serverName) + '｜メンバー #42</div>' +
    '</div>';
  const leaveHtml = sendLeave
    ? '<div class="embed-preview" style="border-left-color:#9e9e9e">' +
        '<div class="embed-preview-title">👋 メンバー退出</div>' +
        '<div class="embed-preview-desc" style="white-space:pre-wrap">' + esc(expandWelcomePreview(rawLeave, serverName)) + '</div>' +
        '<div class="embed-preview-footer">' + esc(serverName) + '｜残りメンバー 42 人</div>' +
      '</div>'
    : '';
  box.innerHTML = joinHtml + leaveHtml;
}

async function testWelcomeDirect() {
  const channelId = document.getElementById("wel-ch")?.value?.trim() || "";
  if (!channelId) { alert("テスト送信先チャンネルを選択してください"); return; }
  const welcomeMessage = document.getElementById("wel-join")?.value?.trim() || "";
  const leaveMessage = document.getElementById("wel-leave")?.value?.trim() || "";
  const sendLeave = Boolean(document.getElementById("wel-send-leave")?.checked);
  try {
    const res = await api("/api/guild-admin/welcome/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId, welcomeMessage, leaveMessage, sendLeave }),
    });
    alert("🧪 テスト送信しました！（Embed " + (res.embedCount || 1) + " 件）");
  } catch (err) {
    alert("テスト送信エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function saveWelcomeDirect(enabled) {
  const guildId = document.getElementById("wel-guild")?.value?.trim() || "";
  const channelId = document.getElementById("wel-ch")?.value?.trim() || "";
  if (!guildId) { alert("対象サーバーを選択してください"); return; }
  if (enabled && !channelId) { alert("通知先チャンネルを選択してください"); return; }
  await api("/api/guild-admin/welcome", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guildId,
      enabled,
      channelId,
      welcomeMessage: document.getElementById("wel-join")?.value?.trim() || "",
      leaveMessage: document.getElementById("wel-leave")?.value?.trim() || "",
      sendLeave: Boolean(document.getElementById("wel-send-leave")?.checked),
    }),
  });
  await refreshAll();
}

async function runMemoryCleanup() {
  const res = await api("/api/ops/cleanup", { method: "POST" });
  alert(
    "インメモリ掃除完了: 合計 " + res.totalRemoved + "件削除\\n" +
    "(pet=" + res.petCooldowns + ", coin=" + res.coinCooldowns + ", rank=" + res.rankCooldowns + ", automod=" + res.autoModTrackers + ", reply=" + res.replyContexts + ")"
  );
  await refreshAll();
}

async function createMonitorEntry() {
  const kind = monitorCreateKind;
  const channelId = document.getElementById("mon-ch")?.value?.trim() || "";
  if (!channelId) { alert("通知先チャンネルIDを入力してください"); return; }
  const body = { kind, channelId };
  if (kind === "github") {
    body.repo = document.getElementById("mon-val")?.value?.trim() || "";
    body.mode = document.getElementById("mon-sub")?.value || "releases";
  } else if (kind === "rss") {
    body.feedUrl = document.getElementById("mon-val")?.value?.trim() || "";
    body.title = document.getElementById("mon-title")?.value?.trim() || "";
  } else if (kind === "train") {
    body.lineName = document.getElementById("mon-val")?.value?.trim() || "";
    body.commuteOnly = (document.getElementById("mon-sub")?.value || "commute") === "commute";
  } else if (kind === "weather") {
    body.areaKey = document.getElementById("mon-area")?.value || "";
  } else if (kind === "watch") {
    body.platform = watchCreatePlatform;
    body.target = document.getElementById("mon-val")?.value?.trim() || "";
    body.displayName = document.getElementById("mon-title")?.value?.trim() || "";
    body.mentionRoleId = document.getElementById("mon-role")?.value?.trim() || "";
    if (body.platform === "youtube") {
      body.includeShorts = Boolean(document.getElementById("mon-inc-shorts")?.checked);
      body.includeLive = Boolean(document.getElementById("mon-inc-live")?.checked);
    }
  } else if (kind === "steam") {
    body.appId = document.getElementById("mon-val")?.value?.trim() || "";
    body.name = document.getElementById("mon-title")?.value?.trim() || "";
  } else if (kind === "price") {
    body.symbol = document.getElementById("mon-val")?.value?.trim() || "";
    body.targetPrice = Number(document.getElementById("mon-price")?.value || "0");
    body.direction = document.getElementById("mon-sub")?.value || "above";
    body.currency = document.getElementById("mon-currency")?.value?.trim() || "JPY";
  } else if (kind === "quake") {
    body.minScale = Number(document.getElementById("mon-sub")?.value || "30");
    body.prefectureFilter = document.getElementById("mon-val")?.value?.trim() || "";
  }
  try {
    await api("/api/monitors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    ["mon-val", "mon-title", "mon-price"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    await refreshAll();
  } catch (e) {
    alert("登録エラー: " + (e instanceof Error ? e.message : String(e)));
  }
}

async function toggleWatchOption(id, patch) {
  await api("/api/monitors/watch/options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...patch }),
  });
  await refreshAll();
}

async function saveWatchDetail(id, platform) {
  const channelId = document.getElementById("wd-ch")?.value?.trim() || "";
  const displayName = document.getElementById("wd-name")?.value?.trim() || "";
  const mentionRoleId = document.getElementById("wd-role")?.value?.trim() || "";
  const payload = {
    id,
    channelId: channelId || undefined,
    displayName: displayName || undefined,
    mentionRoleId: mentionRoleId || null,
  };
  if (platform === "youtube") {
    payload.includeShorts = Boolean(document.getElementById("wd-shorts")?.checked);
    payload.includeLive = Boolean(document.getElementById("wd-live")?.checked);
  }
  await api("/api/monitors/watch/options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  editingWatchId = "";
  await refreshAll();
}

function playErrorBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {}
}

async function toggleLogNotify() {
  if (logNotify) {
    logNotify = false;
    render();
    return;
  }
  if (!("Notification" in window)) {
    alert("このブラウザはデスクトップ通知に対応していません");
    return;
  }
  if (Notification.permission === "default") {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      alert("ブラウザ通知が許可されませんでした");
      return;
    }
  } else if (Notification.permission !== "granted") {
    alert("ブラウザ設定で通知がブロックされています");
    return;
  }
  logNotify = true;
  render();
}

function formatAxisTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return hh + ":" + mm + ":" + ss;
}

function buildSparklineSvg(points, color, unit) {
  if (!points || points.length === 0) return '<div class="muted">データ収集中...</div>';
  const w = 360, h = 136;
  const padL = 48, padR = 12, padT = 10, padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const vals = points.map((p) => p.v);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const yMin = rawMin === rawMax ? Math.max(0, Math.floor(rawMin - 1)) : Math.floor(rawMin * 10) / 10;
  const yMax = rawMin === rawMax ? Math.ceil(rawMax + 1) : Math.ceil(rawMax * 10) / 10;
  const yMid = Number(((yMin + yMax) / 2).toFixed(1));
  const yRange = Math.max(0.001, yMax - yMin);

  const xy = points.map((p, i) => {
    const x = points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
    const y = padT + plotH - ((p.v - yMin) / yRange) * plotH;
    return { x, y, v: p.v, ts: p.ts };
  });

  const yTicks = [
    { val: yMax, y: padT },
    { val: yMid, y: padT + plotH / 2 },
    { val: yMin, y: padT + plotH },
  ];
  const gridHtml = yTicks.map((t) =>
    '<line x1="' + padL + '" y1="' + t.y.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + t.y.toFixed(1) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="2,3" />' +
    '<text x="' + (padL - 5) + '" y="' + (t.y + 3).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="9.5">' + t.val + unit.trim() + '</text>'
  ).join("");

  const xLabels = [];
  if (points.length === 1) {
    xLabels.push({ x: padL + plotW / 2, text: formatAxisTime(points[0].ts), anchor: "middle" });
  } else {
    const midIdx = Math.floor((points.length - 1) / 2);
    xLabels.push({ x: padL, text: formatAxisTime(points[0].ts), anchor: "start" });
    if (points.length >= 3) {
      xLabels.push({ x: padL + plotW / 2, text: formatAxisTime(points[midIdx].ts), anchor: "middle" });
    }
    xLabels.push({ x: w - padR, text: formatAxisTime(points[points.length - 1].ts), anchor: "end" });
  }
  const xAxisHtml = xLabels.map((lx) =>
    '<text x="' + lx.x.toFixed(1) + '" y="' + (h - 6) + '" text-anchor="' + lx.anchor + '" fill="var(--muted)" font-size="9.5">' + esc(lx.text) + '</text>'
  ).join("");

  const polylinePoints = xy.map((p) => p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
  const dotsHtml = xy.map((p) =>
    '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.6" fill="' + color + '"><title>' + esc(formatAxisTime(p.ts)) + ' — ' + p.v + unit + '</title></circle>'
  ).join("");

  const latest = vals[vals.length - 1];
  return (
    '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:136px;display:block">' +
      gridHtml +
      '<line x1="' + padL + '" y1="' + padT + '" x2="' + padL + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1" />' +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-width="1" />' +
      '<polyline fill="none" stroke="' + color + '" stroke-width="2" points="' + polylinePoints + '" />' +
      dotsHtml +
      xAxisHtml +
    '</svg>' +
    '<div class="muted">最新: ' + latest + unit + ' / 最小: ' + rawMin + unit + ' / 最大: ' + rawMax + unit + ' (' + points.length + '点)</div>'
  );
}

function renderOverview() {
  const o = state.overview;
  const cbRows = o.circuitBreakers.length === 0
    ? '<tr><td colspan="5" class="muted">まだ外部 API ポーリング履歴はありません</td></tr>'
    : o.circuitBreakers.map((c) => '<tr>' +
        '<td><code>' + esc(c.key) + '</code></td>' +
        '<td><span class="badge ' + (c.state === "open" ? "open" : "ok") + '">' + esc(c.state.toUpperCase()) + '</span></td>' +
        '<td>' + c.consecutiveFailures + '回 / スキップ ' + c.totalSkipped + '回</td>' +
        '<td class="muted">' + esc(c.lastErrorMessage || "-") + '</td>' +
        '<td><button onclick="resetBreaker(\\'' + esc(c.key) + '\\')">リセット</button></td>' +
      '</tr>').join("");
  const permRows = (o.permissionChecks || []).length === 0
    ? '<tr><td colspan="2" class="muted">参加サーバーなし / 未取得</td></tr>'
    : o.permissionChecks.map((p) => '<tr><td>' + esc(p.guildName) + '</td><td>' + (p.missing.length === 0 ? '<span class="badge ok">✅ すべて OK</span>' : '<span class="badge open">⚠️ 不足: ' + esc(p.missing.join("・")) + '</span>') + '</td></tr>').join("");
  const env = o.environment || {};
  const envChecklist = env.checklist || [];
  const envConfiguredCount = envChecklist.filter((c) => c.configured).length;
  const envRows = envChecklist.length === 0
    ? '<tr><td colspan="4" class="muted">情報なし</td></tr>'
    : envChecklist.map((c) => '<tr>' +
        '<td><code>' + esc(c.key) + '</code>' + (c.secret ? ' <span class="badge warn">🔒 マスク</span>' : '') + (c.required ? ' <span class="badge open">必須</span>' : '') + '</td>' +
        '<td>' + (c.configured ? '<span class="badge ok">✅ 設定済み</span>' : '<span class="badge">⚪ 未設定</span>') + '</td>' +
        '<td><code>' + esc(c.displayValue) + '</code></td>' +
        '<td class="muted">' + esc(c.hint) + '</td>' +
      '</tr>').join("");
  const mh = o.metricsHistory || [];
  const rssSvg = buildSparklineSvg(mh.map((p) => ({ v: p.rssMb, ts: p.ts })), "var(--accent)", " MB");
  const heapSvg = buildSparklineSvg(mh.map((p) => ({ v: p.heapMb, ts: p.ts })), "var(--ok)", " MB");
  const pingSvg = buildSparklineSvg(mh.map((p) => ({ v: p.pingMs, ts: p.ts })), "var(--warn)", " ms");
  const acts = o.recentActivities || [];
  const actKinds = [...new Set(acts.map((a) => a.kind).filter(Boolean))];
  const actGuilds = [...new Set(acts.map((a) => a.guildName).filter(Boolean))];
  const filteredActs = acts.filter((a) =>
    (!actKindFilter || a.kind === actKindFilter) &&
    (!actGuildFilter || a.guildName === actGuildFilter)
  );
  const actKindOpts = ['<option value="">全種別</option>']
    .concat(actKinds.map((k) => '<option value="' + esc(k) + '"' + (actKindFilter === k ? " selected" : "") + '>' + esc(k) + '</option>'))
    .join("");
  const actGuildOpts = ['<option value="">全サーバー</option>']
    .concat(actGuilds.map((g) => '<option value="' + esc(g) + '"' + (actGuildFilter === g ? " selected" : "") + '>' + esc(g) + '</option>'))
    .join("");
  const actRows = filteredActs.length === 0
    ? '<tr><td colspan="4" class="muted">該当するアクティビティはありません</td></tr>'
    : filteredActs.slice(0, 30).map((a) => '<tr>' +
        '<td class="muted" style="white-space:nowrap">' + esc(formatAxisTime(a.ts)) + '</td>' +
        '<td><span class="badge ok">' + esc(a.kind) + '</span></td>' +
        '<td>' + esc(a.guildName) + (a.channelName ? ' / #' + esc(a.channelName) : '') + (a.userName ? '<div class="muted">' + esc(a.userName) + '</div>' : '') + '</td>' +
        '<td><code>' + esc(a.summary) + '</code></td>' +
      '</tr>').join("");
  return (
    renderGeminiBillingCard("ov") +
    '<div class="grid">' +
      '<div class="card"><div class="muted">稼働時間</div><div class="kpi">' + Math.floor(o.uptimeSec / 60) + ' 分</div></div>' +
      '<div class="card"><div class="muted">メモリ (RSS / Heap)</div><div class="kpi">' + o.memoryMb.rss + ' / ' + o.memoryMb.heapUsed + ' MB</div></div>' +
      '<div class="card"><div class="muted">参加サーバー / Ping</div><div class="kpi">' + o.client.guilds + ' / ' + o.client.pingMs + ' ms</div></div>' +
      '<div class="card"><div class="muted">稼働スケジューラ</div><div class="kpi">' + o.schedulers.length + ' 件</div></div>' +
    '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between"><h2>📈 リソース推移（30秒サンプリング・直近60点）</h2><button onclick="runMemoryCleanup()">🧹 今すぐインメモリ掃除</button></div>' +
      '<div class="grid">' +
        '<div><div class="muted">RSS メモリ</div>' + rssSvg + '</div>' +
        '<div><div class="muted">Heap 使用量</div>' + heapSvg + '</div>' +
        '<div><div class="muted">Discord Ping</div>' + pingSvg + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between"><h2>🔌 外部 API サーキットブレーカー</h2><button onclick="resetBreaker()">全リセット</button></div>' +
    '<table><thead><tr><th>キー</th><th>状態</th><th>失敗 / スキップ</th><th>直近エラー</th><th>操作</th></tr></thead><tbody>' + cbRows + '</tbody></table></div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🔍 サーバー権限セルフチェック</h2><table><thead><tr><th>サーバー</th><th>権限状態</th></tr></thead><tbody>' + permRows + '</tbody></table></div>' +
      '<div class="card"><h2>⚙️ モデル・永続化環境</h2>' +
        '<div><strong>メインモデル:</strong> <code>' + esc(env.geminiModel || "-") + '</code></div>' +
        '<div style="margin-top:6px"><strong>フォールバック:</strong> <code>' + esc((env.fallbackModels || []).join(", ") || "なし") + '</code></div>' +
        '<div style="margin-top:6px"><strong>永続化モード:</strong> ' + (env.splitByGuild ? '<span class="badge ok">ギルド別分離 (data/guilds/*.json)</span>' : '<span class="badge">単一ファイル (data/state.json)</span>') + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2>⚡ リアルタイム・ライブアクティビティ (' + filteredActs.length + ' / ' + acts.length + '件)</h2><div class="row"><select onchange="actKindFilter=this.value;render()">' + actKindOpts + '</select><select onchange="actGuildFilter=this.value;render()">' + actGuildOpts + '</select></div></div><table><thead><tr><th>時刻</th><th>種別</th><th>場所・ユーザー</th><th>内容</th></tr></thead><tbody>' + actRows + '</tbody></table></div>' +
    '<div class="card"><h2>🔐 環境変数・設定チェックリスト（設定済み ' + envConfiguredCount + ' / ' + envChecklist.length + '・秘密値マスク表示）</h2><table><thead><tr><th>環境変数</th><th>状態</th><th>現在値</th><th>用途・ヒント</th></tr></thead><tbody>' + envRows + '</tbody></table></div>' +
    (() => {
      const schList = o.schedulers || [];
      const schErrCount = schList.filter((s) => s.status === "error" || (s.consecutiveErrors || 0) > 0).length;
      const schOkCount = schList.filter((s) => s.status === "ok").length;
      const fmtInterval = (ms) => {
        const sec = Math.round((ms || 0) / 1000);
        if (sec < 60) return sec + "秒";
        if (sec % 3600 === 0) return (sec / 3600) + "時間";
        if (sec % 60 === 0) return (sec / 60) + "分";
        return Math.floor(sec / 60) + "分" + (sec % 60) + "秒";
      };
      const schRows = schList.length === 0
        ? '<tr><td colspan="7" class="muted">登録されている定期スケジューラーはありません</td></tr>'
        : schList.map((s) => {
            const stBadge = s.status === "running"
              ? '<span class="badge warn">🔵 実行中</span>'
              : s.status === "error"
                ? '<span class="badge open">🔴 エラー (連続' + (s.consecutiveErrors || 1) + '回)</span>'
                : s.status === "ok"
                  ? '<span class="badge ok">🟢 正常</span>'
                  : '<span class="badge">⚪ 待機中</span>';
            const runInfo = (s.runCount || 0) + '回' +
              ((s.errorCount || 0) > 0 ? ' / <span style="color:#ef4444">誤' + s.errorCount + '</span>' : '') +
              (s.lastDurationMs != null ? ' <span class="muted">(' + s.lastDurationMs + 'ms)</span>' : '');
            const timeInfo = (s.lastRunAt ? new Date(s.lastRunAt).toLocaleTimeString("ja-JP") : "未実行") +
              (s.nextRunAt ? '<div class="muted" style="font-size:0.74rem">次回: ' + new Date(s.nextRunAt).toLocaleTimeString("ja-JP") + '</div>' : '');
            const errInfo = s.lastErrorMessage
              ? '<span style="color:#ef4444;font-size:0.78rem" title="' + esc(s.lastErrorMessage) + '">' + esc(s.lastErrorMessage.slice(0, 60)) + '</span>'
              : '<span class="muted">なし</span>';
            return '<tr>' +
              '<td><code>' + esc(s.name) + '</code></td>' +
              '<td>' + esc(fmtInterval(s.intervalMs)) + '</td>' +
              '<td>' + stBadge + '</td>' +
              '<td>' + runInfo + '</td>' +
              '<td style="white-space:nowrap">' + timeInfo + '</td>' +
              '<td>' + errInfo + '</td>' +
              '<td><button type="button" onclick="runSchedulerNowDirect(\\'' + esc(s.name) + '\\')">▶️ 今すぐ実行</button></td>' +
            '</tr>';
          }).join("");
      return '<div class="card">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
          '<h2 style="margin:0">⏱️ スケジューラー稼働モニター (' + schList.length + '件)</h2>' +
          '<div class="row">' +
            '<span class="badge ok">🟢 正常 ' + schOkCount + '</span>' +
            (schErrCount > 0 ? '<span class="badge open">🔴 エラー ' + schErrCount + '</span>' : '<span class="badge">エラーなし</span>') +
          '</div>' +
        '</div>' +
        '<table><thead><tr><th>ジョブ名</th><th>間隔</th><th>状態</th><th>実行 / 誤</th><th>最終実行 / 次回</th><th>直近エラー</th><th>操作</th></tr></thead><tbody>' + schRows + '</tbody></table>' +
      '</div>';
    })()
  );
}

function renderUsage() {
  const u = state.usage;
  const opts = u.availableMonths.map((m) => '<option value="' + esc(m) + '"' + (m === u.monthKey ? " selected" : "") + '>' + esc(m) + '</option>').join("");
  const pct = u.budgetPercent != null ? Math.min(100, u.budgetPercent) : 0;
  const budgetClass = u.budgetPercent >= 100 ? "err" : u.budgetPercent >= 80 ? "warn" : "ok";
  const inPct = u.ioRatio.inputPercent;
  const outPct = u.ioRatio.outputPercent;

  const modelRows = u.models.length === 0
    ? '<tr><td colspan="4" class="muted">データなし</td></tr>'
    : u.models.map((m) => '<tr><td><code>' + esc(m.model) + '</code></td><td>' + m.requests + '回</td><td>' + m.totalTokens.toLocaleString() + '</td><td>$' + m.costUsd.toFixed(4) + ' (¥' + m.costJpy.toLocaleString() + ')</td></tr>').join("");

  const featureRows = u.heavyFeatures.length === 0
    ? '<tr><td colspan="4" class="muted">データなし</td></tr>'
    : u.heavyFeatures.map((f) => '<tr><td>' + esc(f.feature) + '</td><td>' + f.requests + '回</td><td>' + f.avgTokens.toLocaleString() + ' tok/回</td><td>' + f.totalTokens.toLocaleString() + '</td></tr>').join("");

  const trendRows = u.trend.map((t) => '<tr><td>' + esc(t.month) + '</td><td>' + t.requests + '回</td><td>' + t.totalTokens.toLocaleString() + '</td><td>$' + t.costUsd.toFixed(4) + ' (¥' + t.costJpy.toLocaleString() + ')</td></tr>').join("");

  const maxHour = Math.max(1, ...(u.hourBuckets || []).map((b) => b.count));
  const hourBars = (u.hourBuckets || []).map((b) => {
    const hPct = Math.round((b.count / maxHour) * 100);
    return '<div class="mini-bar-col" title="' + esc(b.label) + '時: ' + b.count + '回"><div class="mini-bar" style="height:' + Math.max(3, hPct) + '%"></div><div class="mini-bar-lbl">' + esc(b.label) + '</div></div>';
  }).join("");
  const userRows = (u.topUsers || []).length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : u.topUsers.map((x, i) => '<tr><td>#' + (i + 1) + ' ' + esc(x.name) + '</td><td>' + x.requests + '回</td><td>' + x.totalTokens.toLocaleString() + '</td></tr>').join("");
  const filteredByGuild = (u.byGuild || []).filter((x) => !globalGuildFilter || x.guildId === globalGuildFilter || x.name === getGlobalGuildName());
  const guildRows = filteredByGuild.length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : filteredByGuild.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + x.requests + '回</td><td>' + x.totalTokens.toLocaleString() + '</td></tr>').join("");

  const h = u.healthSummary;
  const healthHtml = !h
    ? '<div class="muted">この月の健全性データはまだありません</div>'
    : '<div class="grid">' +
        '<div><div class="muted">成功率</div><div class="kpi">' + h.successRate + '%</div><div class="muted">成功 ' + h.successCount + ' / エラー ' + h.errorCount + '</div></div>' +
        '<div><div class="muted">平均 / P95 応答</div><div class="kpi">' + h.avgLatencyMs + ' / ' + h.p95LatencyMs + ' ms</div><div class="muted">最遅: ' + h.maxLatencyMs + ' ms (' + esc(h.maxLatencyFeature || "-") + ')</div></div>' +
        '<div><div class="muted">エラー内訳</div><div class="muted">429: ' + h.errorsByType.rate_limit + ' / 503: ' + h.errorsByType.overloaded + ' / Timeout: ' + h.errorsByType.timeout + ' / 他: ' + h.errorsByType.other + '</div></div>' +
        '<div><div class="muted">フォールバック</div><div class="kpi">' + h.fallbackCount + ' 回</div><div class="muted">' + esc(h.topFallbackRoute || "切替なし") + '</div></div>' +
      '</div>';

  const hmDays = u.dailyHeatmap || [];
  const hmLeadingEmpty = hmDays.length > 0 ? hmDays[0].weekday : 0;
  const hmHeads = ["日", "月", "火", "水", "木", "金", "土"]
    .map((w) => '<div class="cal-head">' + w + '</div>')
    .join("");
  const hmEmptyCells = Array.from({ length: hmLeadingEmpty }, () => '<div class="cal-empty"></div>').join("");
  const hmCells = hmDays.map((d) => {
    const tip = d.date + ": " + d.requests + "回 / " + d.totalTokens.toLocaleString() + " tokens / ¥" + d.costJpy.toLocaleString() + " ($" + d.costUsd.toFixed(4) + ")";
    const meta = d.requests > 0 ? ("¥" + d.costJpy.toLocaleString() + " / " + d.requests + "回") : "-";
    return '<div class="cal-cell cal-lv' + d.intensity + '" title="' + esc(tip) + '">' +
      '<div class="cal-day">' + d.day + '</div>' +
      '<div class="cal-meta">' + esc(meta) + '</div>' +
    '</div>';
  }).join("");
  const hmLegend =
    '<span class="cal-legend">少 ' +
      '<span class="cal-swatch cal-lv0"></span>' +
      '<span class="cal-swatch cal-lv1"></span>' +
      '<span class="cal-swatch cal-lv2"></span>' +
      '<span class="cal-swatch cal-lv3"></span>' +
      '<span class="cal-swatch cal-lv4"></span> 多' +
    '</span>';

  const unFreqLabel = {
    daily: "📅 毎日",
    weekly: "🗓️ 毎週月曜",
    monthly: "📆 毎月1日",
  };
  const unList = (u.usageNotifies || []).filter((n) => n.targetType === "dm" || isChannelInGlobalGuild(n.targetId));
  const unRows = unList.length === 0
    ? '<tr><td colspan="6" class="muted">登録されている使用量定期通知はありません</td></tr>'
    : unList.map((n) => '<tr>' +
        '<td>' + (n.targetType === "dm" ? '✉️ DM: <code>' + esc(n.targetId) + '</code>' : '📢 ' + esc(getChannelLabel(n.targetId))) + '</td>' +
        '<td><span class="badge ok">' + esc(unFreqLabel[n.frequency] || n.frequency) + '</span></td>' +
        '<td><code>' + esc(n.time) + '</code></td>' +
        '<td><button type="button" style="padding:2px 8px;font-size:0.76rem" title="クリックで0件スキップを切替" onclick="toggleUsageNotifySkipDirect(\\'' + esc(n.id) + '\\')">' + (n.skipIfEmpty ? '⏭️ スキップON' : '📨 毎回送信') + '</button></td>' +
        '<td class="muted">' + (n.lastSentDate ? esc(n.lastSentDate) : '未送信') + '</td>' +
        '<td><div class="row">' +
          '<button type="button" onclick="testUsageNotifyDirect(\\'' + esc(n.id) + '\\')">🧪 テスト送信</button>' +
          '<button type="button" class="danger" onclick="removeUsageNotifyDirect(\\'' + esc(n.id) + '\\')">削除</button>' +
        '</div></td>' +
      '</tr>').join("");
  const usageNotifyCardHtml =
    '<div class="card">' +
      '<h2>📬 使用量定期通知 (/usage notify) (' + unList.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<select id="un-target-type" onchange="usageNotifyTargetType=this.value;render()">' +
          '<option value="channel"' + (usageNotifyTargetType === "channel" ? " selected" : "") + '>📢 チャンネル</option>' +
          '<option value="dm"' + (usageNotifyTargetType === "dm" ? " selected" : "") + '>✉️ DM (ユーザーID)</option>' +
        '</select>' +
        (usageNotifyTargetType === "dm"
          ? '<input id="un-dm-id" placeholder="送信先ユーザーID" style="min-width:170px" />'
          : buildChannelPicker("un-ch-id", "通知先チャンネル")) +
        '<select id="un-freq">' +
          '<option value="monthly">📆 毎月1日</option>' +
          '<option value="weekly">🗓️ 毎週月曜</option>' +
          '<option value="daily">📅 毎日</option>' +
        '</select>' +
        '<input id="un-time" type="time" value="09:00" title="送信時刻 (HH:MM)" />' +
        '<label style="font-size:0.82rem"><input id="un-skip-empty" type="checkbox" /> 利用0件のときはスキップ</label>' +
        '<button type="button" onclick="saveUsageNotifyDirect()">＋ 追加 / 更新</button>' +
      '</div>' +
      '<table><thead><tr><th>送信先</th><th>頻度</th><th>時刻</th><th>0件スキップ</th><th>最終送信日</th><th>操作</th></tr></thead><tbody>' + unRows + '</tbody></table>' +
    '</div>';
  const taRaw = u.tokenAlerts || { rules: [], triggered: [] };
  const taRules = (taRaw.rules || []).filter((r) => r.scope !== "guild" || isInGlobalGuild(r.targetId));
  const taGuildOpts = getAllKnownGuilds()
    .map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === globalGuildFilter ? " selected" : "") + '>🏠 ' + esc(g.guildName) + '</option>')
    .join("");
  const taRows = taRules.length === 0
    ? '<tr><td colspan="5" class="muted">設定されているトークン消費上限アラートはありません（超過するとヘッダーの🔔アラートセンターへ通知されます）</td></tr>'
    : taRules.map((r) => {
        const pct = Math.min(100, Math.round(r.usagePercent || 0));
        const cls = r.status === "exceeded" ? "err" : r.status === "warning" ? "warn" : "ok";
        const badge = r.status === "exceeded"
          ? '<span class="badge open">🔴 超過 (' + r.usagePercent + '%)</span>'
          : r.status === "warning"
            ? '<span class="badge warn">🟡 80%超 (' + r.usagePercent + '%)</span>'
            : '<span class="badge ok">🟢 正常 (' + r.usagePercent + '%)</span>';
        return '<tr>' +
          '<td>' + (r.scope === "guild" ? "🏠 " : "👤 ") + '<strong>' + esc(r.targetName) + '</strong> <span class="muted">(' + esc(r.targetId) + ')</span></td>' +
          '<td>' + (r.period === "daily" ? "📅 1日あたり" : "📆 月間") + '</td>' +
          '<td style="min-width:170px"><div>' + Number(r.currentTokens || 0).toLocaleString() + ' / ' + Number(r.maxTokens || 0).toLocaleString() + ' tok</div><div class="bar-bg"><div class="bar-fill ' + cls + '" style="width:' + pct + '%"></div></div></td>' +
          '<td>' + badge + '</td>' +
          '<td><button type="button" class="danger" onclick="removeUsageTokenAlertDirect(\\'' + esc(r.id) + '\\')">削除</button></td>' +
        '</tr>';
      }).join("");
  const tokenAlertCardHtml =
    '<div class="card">' +
      '<h2>🚨 サーバー別・ユーザー別 トークン消費上限アラート (' + taRules.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<select id="ta-scope" onchange="tokenAlertScope=this.value;render()">' +
          '<option value="guild"' + (tokenAlertScope === "guild" ? " selected" : "") + '>🏠 サーバー</option>' +
          '<option value="user"' + (tokenAlertScope === "user" ? " selected" : "") + '>👤 ユーザー</option>' +
        '</select>' +
        (tokenAlertScope === "guild"
          ? (taGuildOpts ? '<select id="ta-guild-id" style="min-width:190px">' + taGuildOpts + '</select>' : '<input id="ta-guild-id" placeholder="サーバーID" style="min-width:160px" />')
          : '<input id="ta-user-id" placeholder="ユーザーID" style="min-width:150px" /><input id="ta-user-label" placeholder="表示名メモ (任意)" style="width:130px" />') +
        '<select id="ta-period">' +
          '<option value="daily">📅 1日あたり</option>' +
          '<option value="monthly">📆 月間</option>' +
        '</select>' +
        '<input id="ta-max-tokens" type="number" min="1000" step="10000" value="100000" placeholder="上限トークン数" style="width:140px" />' +
        '<button type="button" onclick="saveUsageTokenAlertDirect()">＋ ルール追加</button>' +
      '</div>' +
      '<table><thead><tr><th>対象</th><th>期間</th><th>消費状況 / 上限</th><th>状態</th><th>操作</th></tr></thead><tbody>' + taRows + '</tbody></table>' +
    '</div>';

  return (
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row"><strong>対象月:</strong><select onchange="selectedMonth=this.value;refreshAll()">' + opts + '</select>' +
        '<a href="' + withToken("/api/usage/csv?type=daily&month=" + encodeURIComponent(u.monthKey)) + '"><button type="button">📥 日別CSV</button></a>' +
        '<a href="' + withToken("/api/usage/csv?type=feature&month=" + encodeURIComponent(u.monthKey)) + '"><button type="button">📥 機能別CSV</button></a>' +
        '<a href="' + withToken("/api/usage/csv?type=monthly") + '"><button type="button">📥 月別CSV</button></a>' +
      '</div>' +
      '<div class="row"><strong>月間予算 (JPY):</strong><input id="budget-input" type="number" min="0" value="' + (u.budgetJpy ?? "") + '" placeholder="未設定" /><button onclick="saveBudget()">保存</button></div>' +
    '</div>' +
    '<div class="grid">' +
      '<div class="card"><div class="muted">リクエスト数</div><div class="kpi">' + u.total.requests.toLocaleString() + '</div></div>' +
      '<div class="card"><div class="muted">総トークン</div><div class="kpi">' + u.total.totalTokens.toLocaleString() + '</div></div>' +
      '<div class="card"><div class="muted">概算コスト</div><div class="kpi">¥' + u.costJpy.toLocaleString() + ' <span class="muted">($' + u.costUsd.toFixed(4) + ')</span></div></div>' +
      '<div class="card"><div class="muted">💡 Flash 節約試算</div><div class="kpi">¥' + (u.flashSavings?.savedJpy ?? 0).toLocaleString() + '</div><div class="muted">全件Flashなら ¥' + (u.flashSavings?.flashEstJpy ?? 0).toLocaleString() + '</div></div>' +
    '</div>' +
    (u.budgetJpy ? '<div class="card"><div class="muted">月間予算進捗: ¥' + u.costJpy.toLocaleString() + ' / ¥' + u.budgetJpy.toLocaleString() + ' (' + u.budgetPercent + '%)</div><div class="bar-bg"><div class="bar-fill ' + budgetClass + '" style="width:' + pct + '%"></div></div></div>' : '') +
    renderGeminiBillingCard("us") +
    usageNotifyCardHtml +
    tokenAlertCardHtml +
    '<div class="card"><div class="row" style="justify-content:space-between"><h2>🗓️ 日別コストカレンダー（' + esc(u.monthKey) + ' ヒートマップ）</h2>' + hmLegend + '</div><div class="cal-grid">' + hmHeads + hmEmptyCells + hmCells + '</div></div>' +
    '<div class="card"><h3>⚖️ 入力 / 出力トークン比率</h3><div class="muted">入力 ' + inPct + '% (' + u.total.promptTokens.toLocaleString() + ') / 出力 ' + outPct + '% (' + u.total.candidatesTokens.toLocaleString() + ')</div><div class="split-bar"><div class="split-in" style="width:' + inPct + '%"></div><div class="split-out" style="width:' + outPct + '%"></div></div></div>' +
    '<div class="card"><h2>🩺 API 健全性レポート</h2>' + healthHtml + '</div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🧠 モデル別内訳</h2><table><thead><tr><th>モデル</th><th>回数</th><th>トークン</th><th>コスト</th></tr></thead><tbody>' + modelRows + '</tbody></table></div>' +
      '<div class="card"><h2>🔥 1回あたり重い機能 Top 5</h2><table><thead><tr><th>機能</th><th>回数</th><th>平均</th><th>合計</th></tr></thead><tbody>' + featureRows + '</tbody></table></div>' +
    '</div>' +
    '<div class="card"><h2>🕒 時間帯別アクティビティ（3時間ごと）</h2><div class="mini-bars">' + hourBars + '</div></div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>👤 ヘビーユーザー Top 10</h2><table><thead><tr><th>ユーザー</th><th>回数</th><th>総トークン</th></tr></thead><tbody>' + userRows + '</tbody></table></div>' +
      '<div class="card"><h2>🏠 サーバー別内訳</h2><table><thead><tr><th>サーバー</th><th>回数</th><th>総トークン</th></tr></thead><tbody>' + guildRows + '</tbody></table></div>' +
    '</div>' +
    '<div class="card"><h2>📈 直近 6 ヶ月トレンド</h2><table><thead><tr><th>月</th><th>回数</th><th>総トークン</th><th>概算コスト</th></tr></thead><tbody>' + trendRows + '</tbody></table></div>'
  );
}

function renderPets() {
  const rawPets = state.pets;
  const data = {
    ...rawPets,
    active: (rawPets.active || []).filter((p) => isInGlobalGuild(p.guildId)),
    hallOfFame: (rawPets.hallOfFame || []).filter((h) => isInGlobalGuild(h.guildId)),
  };
  const activeHtml = data.active.length === 0
    ? '<div class="card muted">育成中のペットはいません</div>'
    : data.active.map((p) => {
        const gifUrl = withToken("/api/pets/" + encodeURIComponent(p.guildId) + "/gif?t=" + gifCacheBust);
        return (
          '<div class="pet-card">' +
            '<img class="pet-gif" src="' + gifUrl + '" alt="' + esc(p.name) + '" />' +
            '<div>' +
              '<div class="row" style="justify-content:space-between"><strong>' + esc(p.name) + (p.shiny ? ' ✨色違い' : '') + ' — Lv.' + p.level + ' (' + esc(p.stageTitle) + ')</strong><span class="muted">' + esc(p.guildName || p.guildId) + '</span></div>' +
              '<div class="muted" style="margin:4px 0 8px">' + esc(p.speciesLabel) + ' / ' + esc(p.personality) + ' / 天気: ' + esc(p.weather) + ' / ' + (p.inAdventure ? '🎒 冒険中' : '🏠 在宅') + (p.isSick ? ' / 🤒 かぜ中' : '') + '</div>' +
              '<div class="muted">🍖 おなか ' + p.hunger + '%</div><div class="bar-bg"><div class="bar-fill ' + (p.hunger < 30 ? 'err' : 'ok') + '" style="width:' + p.hunger + '%"></div></div>' +
              '<div class="muted">💖 ごきげん ' + p.happiness + '%</div><div class="bar-bg"><div class="bar-fill ' + (p.happiness < 30 ? 'warn' : '') + '" style="width:' + p.happiness + '%"></div></div>' +
              '<div class="muted">✨ せいけつ ' + p.cleanliness + '%</div><div class="bar-bg"><div class="bar-fill ok" style="width:' + p.cleanliness + '%"></div></div>' +
            '</div>' +
          '</div>'
        );
      }).join("");

  const hofRows = data.hallOfFame.length === 0
    ? '<tr><td colspan="5" class="muted">殿堂入りペットはまだいません</td></tr>'
    : data.hallOfFame.map((h) => '<tr><td>第' + h.generation + '代 ' + esc(h.name) + (h.isShiny ? ' ✨' : '') + '</td><td>' + esc(h.guildName || h.guildId) + '</td><td>' + esc(h.speciesLabel) + '</td><td>Lv.' + h.finalLevel + '</td><td class="muted">' + new Date(h.graduatedAt).toLocaleDateString() + '</td></tr>').join("");

  return (
    '<div class="card"><h2>🐾 育成中のペット (' + data.active.length + '匹)</h2>' + activeHtml + '</div>' +
    '<div class="card"><h2>🏛️ 殿堂入りギャラリー (' + data.hallOfFame.length + '匹)</h2><table><thead><tr><th>世代・名前</th><th>サーバー</th><th>種族</th><th>最終Lv</th><th>卒業日</th></tr></thead><tbody>' + hofRows + '</tbody></table></div>'
  );
}

async function refreshMemberSearch() {
  const inp = document.getElementById("member-search-input");
  if (inp) memberQuery = inp.value;
  state.members = await api(
    "/api/community/members" + (memberQuery.trim() ? "?q=" + encodeURIComponent(memberQuery.trim()) : ""),
  );
  if (activeTab === "community") render();
}

function renderMemberSearchSection() {
  const m = state.members || { totalMembers: 0, matchedCount: 0, members: [] };
  const list = m.members || [];
  const selected = selectedMemberId ? list.find((x) => x.userId === selectedMemberId) : null;
  const detailHtml = selected
    ? '<div style="background:var(--card2);border:1px solid var(--accent);border-radius:10px;padding:12px;margin-bottom:10px">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<div><strong>👤 ' + esc(selected.name) + '</strong> <span class="muted">(<code>' + esc(selected.userId) + '</code>)</span> ' +
            (selected.guilds.length > 0 ? selected.guilds.map((gn) => '<span class="badge">' + esc(gn) + '</span>').join(" ") : '') +
          '</div>' +
          '<button type="button" onclick="selectedMemberId=\\'\\';render()">閉じる</button>' +
        '</div>' +
        '<div class="grid">' +
          '<div class="card"><div class="muted">🪙 保有コイン</div><div class="kpi">' + selected.totalCoins.toLocaleString() + ' C</div><div class="muted">累計 ' + selected.totalEarnedCoins.toLocaleString() + ' C</div></div>' +
          '<div class="card"><div class="muted">⭐ XP / レベル</div><div class="kpi">Lv.' + selected.maxLevel + '</div><div class="muted">' + selected.totalXp.toLocaleString() + ' XP / 発言 ' + selected.totalMessages.toLocaleString() + '回</div></div>' +
          '<div class="card"><div class="muted">🎰 ガチャ図鑑</div><div class="kpi">' + selected.gachaUnique + ' / ' + selected.gachaTotal + '</div><div class="muted">達成率 ' + selected.gachaPercent + '% / UR ' + selected.gachaUrCount + '種 / 称号 ' + selected.titleCount + '</div></div>' +
          '<div class="card"><div class="muted">🤖 AI 利用回数</div><div class="kpi">' + selected.aiRequests.toLocaleString() + ' 回</div><div class="muted">今月 ' + selected.aiRequestsThisMonth.toLocaleString() + '回 / ' + selected.aiTokens.toLocaleString() + ' tokens</div></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="card"><strong>🎂 誕生日</strong><div style="margin-top:6px">' +
            (selected.birthdays.length === 0
              ? '<span class="muted">未登録</span>'
              : selected.birthdays.map((b) => '<div>' + b.month + '月' + b.day + '日 (' + (b.repeat === "once" ? "1回きり" : "毎年") + ') — ' + esc(b.guildName) + (b.note ? ' / 📝 ' + esc(b.note) : '') + '</div>').join("")) +
          '</div></div>' +
          '<div class="card"><strong>🎮 ゲーム戦績（計 ' + selected.games.totalPlays + ' 回）</strong><div style="margin-top:6px" class="muted">' +
            '大喜利: ' + selected.games.ogiriPlays + '回 (優勝 ' + selected.games.ogiriWins + ' / 最高 ' + selected.games.ogiriBestScore + '点)<br/>' +
            'ランキング: ' + selected.games.rankingPlays + '回 (優勝 ' + selected.games.rankingWins + ' / 最高 ' + selected.games.rankingBestPoints + 'pt)<br/>' +
            'シンクロ: ' + selected.games.synchroPlays + '回 (一致 ' + selected.games.synchroMatches + '回)' +
          '</div></div>' +
        '</div>' +
      '</div>'
    : '';
  const rows = list.length === 0
    ? '<tr><td colspan="7" class="muted">該当するメンバーは見つかりませんでした</td></tr>'
    : list.slice(0, 20).map((u) => {
        const bdText = u.birthdays.length > 0 ? u.birthdays.map((b) => b.month + '/' + b.day).join(', ') : '-';
        return '<tr' + (selectedMemberId === u.userId ? ' style="background:var(--hover-bg)"' : '') + '>' +
          '<td><strong>' + esc(u.name) + '</strong><div class="muted" style="font-size:0.75rem"><code>' + esc(u.userId) + '</code></div></td>' +
          '<td>' + u.totalCoins.toLocaleString() + ' C</td>' +
          '<td>Lv.' + u.maxLevel + ' <span class="muted">(' + u.totalXp.toLocaleString() + ')</span></td>' +
          '<td>' + u.gachaUnique + '/' + u.gachaTotal + ' <span class="muted">(' + u.gachaPercent + '%)</span></td>' +
          '<td class="muted">' + esc(bdText) + '</td>' +
          '<td>' + u.aiRequests.toLocaleString() + '回 / 🎮' + u.games.totalPlays + '</td>' +
          '<td><button type="button" onclick="selectedMemberId=selectedMemberId===\\'' + esc(u.userId) + '\\'?\\'\\':\\'' + esc(u.userId) + '\\';render()">' + (selectedMemberId === u.userId ? '閉じる' : '詳細') + '</button></td>' +
        '</tr>';
      }).join("");
  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🔎 メンバー横断プロフィール検索 (' + m.matchedCount + ' / ' + m.totalMembers + '人)</h2>' +
        '<div class="row">' +
          '<input id="member-search-input" value="' + esc(memberQuery) + '" placeholder="ユーザー名 / ユーザーID / サーバー名で検索..." style="min-width:260px" onkeydown="if(event.key===\\'Enter\\')refreshMemberSearch()" />' +
          '<button type="button" onclick="refreshMemberSearch()">🔍 検索</button>' +
          (memberQuery ? '<button type="button" onclick="memberQuery=\\'\\';refreshMemberSearch()">クリア</button>' : '') +
        '</div>' +
      '</div>' +
      detailHtml +
      '<table><thead><tr><th>メンバー</th><th>コイン</th><th>Lv / XP</th><th>ガチャ図鑑</th><th>誕生日</th><th>AI / ゲーム</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '</div>'
  );
}

function calcRankXpForLevel(level) {
  if (level <= 1) return 0;
  const n = level - 1;
  return 100 * n + 25 * n * (n - 1);
}

function calcRankLevelFromXp(xp) {
  const safe = Math.max(0, Math.floor(Number(xp) || 0));
  let lv = 1;
  while (calcRankXpForLevel(lv + 1) <= safe && lv < 500) lv += 1;
  const floor = calcRankXpForLevel(lv);
  const next = calcRankXpForLevel(lv + 1);
  const span = Math.max(1, next - floor);
  return {
    level: lv,
    currentLevelXp: safe - floor,
    nextLevelXp: span,
    progressPercent: Math.min(100, Math.round(((safe - floor) / span) * 100)),
  };
}

function buildRankCurveSvg(curve) {
  const pts = curve && Array.isArray(curve.points) ? curve.points : [];
  if (pts.length < 2) return '<div class="muted">曲線データがありません</div>';
  const W = 640;
  const H = 200;
  const padL = 54;
  const padR = 16;
  const padT = 22;
  const padB = 28;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxXp = Math.max(100, pts[pts.length - 1].requiredXp || 100);
  const xAt = (idx) => padL + (idx / (pts.length - 1)) * innerW;
  const yAt = (xp) => padT + innerH - (xp / maxXp) * innerH;

  const lineCoords = pts.map((p, i) => xAt(i).toFixed(1) + "," + yAt(p.requiredXp).toFixed(1)).join(" ");
  const areaCoords =
    xAt(0).toFixed(1) + "," + (padT + innerH).toFixed(1) + " " +
    lineCoords + " " +
    xAt(pts.length - 1).toFixed(1) + "," + (padT + innerH).toFixed(1);

  const yTicks = [0, 0.5, 1].map((r) => {
    const val = Math.round(maxXp * r);
    const y = yAt(val).toFixed(1);
    return '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="rgba(139,148,158,0.22)" stroke-dasharray="3 3" />' +
      '<text x="' + (padL - 6) + '" y="' + (Number(y) + 4) + '" text-anchor="end" fill="#8b949e" font-size="10">' + val.toLocaleString() + '</text>';
  }).join("");

  const xStep = Math.max(1, Math.ceil(pts.length / 8));
  const xTicks = pts
    .filter((_, i) => i === 0 || i === pts.length - 1 || i % xStep === 0)
    .map((p) => {
      const idx = p.level - 1;
      const x = xAt(idx).toFixed(1);
      return '<text x="' + x + '" y="' + (H - 8) + '" text-anchor="middle" fill="#8b949e" font-size="10">Lv.' + p.level + '</text>';
    }).join("");

  const rewardMarkers = pts
    .filter((p) => Boolean(p.roleId))
    .map((p) => {
      const x = xAt(p.level - 1).toFixed(1);
      const y = yAt(p.requiredXp).toFixed(1);
      const rName = getRoleLabel(p.roleId);
      return '<line x1="' + x + '" y1="' + padT + '" x2="' + x + '" y2="' + (padT + innerH) + '" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="4 3" />' +
        '<circle cx="' + x + '" cy="' + y + '" r="5" fill="#f59e0b" stroke="#0b0e14" stroke-width="1.5"><title>Lv.' + p.level + ' (' + p.requiredXp.toLocaleString() + ' XP) / ' + esc(rName) + ' / 到達 ' + p.achievedUsers + '人</title></circle>' +
        '<text x="' + x + '" y="' + (padT - 6) + '" text-anchor="middle" fill="#f59e0b" font-size="10" font-weight="700">Lv.' + p.level + '🎖️</text>';
    }).join("");

  let highestMarker = "";
  if (curve.highestMemberLevel >= 1 && curve.highestMemberLevel <= pts.length) {
    const hp = pts[curve.highestMemberLevel - 1];
    const hx = xAt(hp.level - 1).toFixed(1);
    const hy = yAt(hp.requiredXp).toFixed(1);
    highestMarker =
      '<circle cx="' + hx + '" cy="' + hy + '" r="4.5" fill="#22c55e" stroke="#0b0e14" stroke-width="1.5"><title>現在のサーバー最高: Lv.' + hp.level + ' (' + hp.requiredXp.toLocaleString() + ' XP〜)</title></circle>';
  }

  return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;max-height:220px;display:block;background:var(--bg);border:1px solid var(--border);border-radius:8px">' +
    yTicks +
    '<polygon points="' + areaCoords + '" fill="rgba(88,101,242,0.16)" />' +
    '<polyline fill="none" stroke="#5865f2" stroke-width="2.5" points="' + lineCoords + '" />' +
    rewardMarkers +
    highestMarker +
    xTicks +
  '</svg>';
}

function renderCommunity() {
  const c = state.community;
  const memberSearchHtml = renderMemberSearchSection();
  if (c.guilds.length === 0) {
    return memberSearchHtml + '<div class="card muted">サーバーのランキング・統計データはまだありません</div>';
  }
  const opts = c.guilds.map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === c.selectedGuildId ? ' selected' : '') + '>' + esc(g.guildName) + '</option>').join("");
  const coinRows = c.topCoins.length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : c.topCoins.map((u, i) => '<tr><td>#' + (i + 1) + ' ' + esc(u.userName) + '</td><td>' + u.balance.toLocaleString() + ' C</td><td class="muted">累計 ' + u.totalEarned.toLocaleString() + ' C</td></tr>').join("");
  const xpRows = c.topXp.length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : c.topXp.map((u, i) => '<tr><td>#' + (i + 1) + ' ' + esc(u.userName) + '</td><td>Lv.' + u.level + '</td><td class="muted">' + u.xp.toLocaleString() + ' XP</td></tr>').join("");
  const maxMsg = Math.max(1, ...c.activity14d.map((d) => d.count));
  const bars = c.activity14d.map((d) => {
    const hPct = Math.round((d.count / maxMsg) * 100);
    return '<div class="mini-bar-col" title="' + esc(d.date) + ': ' + d.count + '件"><div class="mini-bar" style="height:' + Math.max(3, hPct) + '%"></div><div class="mini-bar-lbl">' + esc(d.date.slice(5)) + '</div></div>';
  }).join("");

  const userOpts = ['<option value="">既知ユーザーから選択...</option>']
    .concat((c.knownUsers || []).map((u) => '<option value="' + esc(u.userId) + '">' + esc(u.userName) + ' (Coin: ' + u.balance.toLocaleString() + ' / Lv.' + u.level + ')</option>'))
    .join("");
  const adjLogs = c.adjustmentLogs || [];
  const adjRows = adjLogs.length === 0
    ? '<tr><td colspan="5" class="muted">まだ手動調整の履歴はありません</td></tr>'
    : adjLogs.map((l) => {
        const changes = [];
        if (l.coinDelta !== 0) changes.push("Coin " + (l.coinDelta > 0 ? "+" : "") + l.coinDelta + " (" + l.beforeBalance + "→" + l.afterBalance + ")");
        if (l.xpDelta !== 0 || l.setLevel !== null) changes.push("XP " + (l.xpDelta >= 0 ? "+" : "") + l.xpDelta + " (Lv." + l.beforeLevel + "→Lv." + l.afterLevel + ")");
        return '<tr>' +
          '<td class="muted" style="white-space:nowrap">' + esc(formatAxisTime(l.ts)) + '</td>' +
          '<td>' + esc(l.guildName) + '</td>' +
          '<td>' + esc(l.userName) + ' <span class="muted">(' + esc(l.userId) + ')</span></td>' +
          '<td><code>' + esc(changes.join(" / ")) + '</code></td>' +
          '<td>' + esc(l.memo) + '</td>' +
        '</tr>';
      }).join("");

  const rc = c.rankConfig || { notifyLevelUp: false, notifyChannelId: null, roleRewards: [] };
  const guildRoles = (state.overview?.roles || []).filter((r) => r.guildId === c.selectedGuildId);
  const rrRolePicker =
    guildRoles.length > 0
      ? '<select id="rr-role" style="min-width:210px"><option value="">付与するロールを選択...</option>' +
          guildRoles.map((r) => '<option value="' + esc(r.id) + '">@' + esc(r.name) + '</option>').join("") +
        '</select>'
      : '<input id="rr-role" placeholder="ロールID" style="min-width:190px" />';
  const guildChsForRank = (state.overview?.textChannels || []).filter((ch) => ch.guildId === c.selectedGuildId);
  const rrChPicker =
    guildChsForRank.length > 0
      ? '<select id="rr-notify-ch" style="min-width:190px"><option value="">発言チャンネルへ通知</option>' +
          guildChsForRank.map((ch) => '<option value="' + esc(ch.id) + '"' + (rc.notifyChannelId === ch.id ? " selected" : "") + '>#' + esc(ch.name) + '</option>').join("") +
        '</select>'
      : '<input id="rr-notify-ch" value="' + esc(rc.notifyChannelId || "") + '" placeholder="通知チャンネルID (任意)" style="width:170px" />';
  const milestoneMap = new Map(
    ((c.rankCurve && c.rankCurve.rewardMilestones) || []).map((m) => [m.level, m]),
  );
  const rrRows = rc.roleRewards.length === 0
    ? '<tr><td colspan="6" class="muted">レベル達成ロール報酬はまだ設定されていません</td></tr>'
    : rc.roleRewards.map((r) => {
        const ms = milestoneMap.get(r.level);
        const reqXp = ms ? ms.requiredXp : calcRankXpForLevel(r.level);
        const estMsgs = ms ? ms.estimatedMessages : Math.ceil(reqXp / 20);
        const achieved = ms ? ms.achievedUsers : 0;
        const titleTxt = ms ? ms.title : "-";
        return '<tr>' +
          '<td><strong>Lv.' + r.level + '</strong></td>' +
          '<td>' + reqXp.toLocaleString() + ' XP <span class="muted">(約' + estMsgs.toLocaleString() + '発言)</span></td>' +
          '<td class="muted">' + esc(titleTxt) + '</td>' +
          '<td>' + esc(getRoleLabel(r.roleId)) + '</td>' +
          '<td><span class="badge ok">' + achieved + '人到達</span></td>' +
          '<td><button class="danger" onclick="removeRankRoleReward(' + r.level + ')">削除</button></td>' +
        '</tr>';
      }).join("");
  const rankCurveSvgHtml = c.rankCurve ? buildRankCurveSvg(c.rankCurve) : "";
  const simCur = calcRankLevelFromXp(rankSimXp);
  const simTargetLvSafe = Math.max(1, Math.min(500, Math.floor(Number(rankSimTargetLv) || 10)));
  const simTargetXp = calcRankXpForLevel(simTargetLvSafe);
  const simRemainXp = Math.max(0, simTargetXp - Math.max(0, Number(rankSimXp) || 0));
  const simDailySafe = Math.max(1, Math.floor(Number(rankSimDailyMsgs) || 15));
  const simEstMsgs = Math.ceil(simRemainXp / 20);
  const simEstDays = Math.ceil(simEstMsgs / simDailySafe);
  const simNextReward = rc.roleRewards.find((r) => r.level > simCur.level);
  const rankSimHtml =
    '<div style="margin-top:12px;padding:12px;border:1px solid var(--border);border-radius:8px;background:var(--bg)">' +
      '<div style="font-weight:700;font-size:0.9rem;margin-bottom:8px">🧮 XP・到達日数シミュレーター（1発言 = 平均 20 XP 換算）</div>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<label style="font-size:0.82rem">現在XP: <input type="number" min="0" value="' + rankSimXp + '" style="width:105px" oninput="rankSimXp=Math.max(0,Number(this.value)||0);render()" /></label>' +
        '<label style="font-size:0.82rem">目標Lv: <input type="number" min="1" max="500" value="' + simTargetLvSafe + '" style="width:72px" oninput="rankSimTargetLv=Math.max(1,Math.min(500,Number(this.value)||1));render()" /></label>' +
        '<label style="font-size:0.82rem">1日の発言数: <input type="number" min="1" max="500" value="' + simDailySafe + '" style="width:72px" oninput="rankSimDailyMsgs=Math.max(1,Number(this.value)||1);render()" /></label>' +
        (simNextReward ? '<button type="button" onclick="rankSimTargetLv=' + simNextReward.level + ';render()">🎖️ 次の報酬 Lv.' + simNextReward.level + ' を目標に設定</button>' : '') +
      '</div>' +
      '<div class="grid" style="gap:8px">' +
        '<div class="card" style="margin:0;padding:8px"><div class="kpi-label">現在レベル</div><div class="kpi" style="font-size:1.2rem">Lv.' + simCur.level + '</div><div class="bar-bg" style="margin-top:4px"><div class="bar-fill" style="width:' + simCur.progressPercent + '%"></div></div><div class="muted" style="font-size:0.74rem;margin-top:2px">次Lvまで ' + (simCur.nextLevelXp - simCur.currentLevelXp).toLocaleString() + ' XP</div></div>' +
        '<div class="card" style="margin:0;padding:8px"><div class="kpi-label">目標 Lv.' + simTargetLvSafe + ' の必要XP</div><div class="kpi" style="font-size:1.2rem">' + simTargetXp.toLocaleString() + ' XP</div><div class="muted" style="font-size:0.74rem">残り ' + simRemainXp.toLocaleString() + ' XP</div></div>' +
        '<div class="card" style="margin:0;padding:8px"><div class="kpi-label">目安発言数</div><div class="kpi" style="font-size:1.2rem">' + (simRemainXp === 0 ? "到達済み 🎉" : "約 " + simEstMsgs.toLocaleString() + " 回") + '</div><div class="muted" style="font-size:0.74rem">1日 ' + simDailySafe + ' 発言ペース</div></div>' +
        '<div class="card" style="margin:0;padding:8px"><div class="kpi-label">到達予想日数</div><div class="kpi" style="font-size:1.2rem;color:var(--accent)">' + (simRemainXp === 0 ? "0 日" : "約 " + simEstDays.toLocaleString() + " 日") + '</div><div class="muted" style="font-size:0.74rem">' + (simNextReward ? "次の報酬: Lv." + simNextReward.level + " " + esc(getRoleLabel(simNextReward.roleId)) : "未獲得の報酬なし") + '</div></div>' +
      '</div>' +
    '</div>';

  return (
    memberSearchHtml +
    '<div class="card row"><strong>対象サーバー:</strong><select onchange="selectedGuildId=this.value;refreshAll()">' + opts + '</select><span class="muted">直近14日間 合計発言: ' + c.totalMessages14d.toLocaleString() + '件</span></div>' +
    '<div class="card"><h2>🎖️ ランク報酬（/rank）レベル曲線＆XPシミュレーター</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="rr-level" type="number" min="1" max="500" placeholder="達成Lv (例: 5)" style="width:130px" />' +
        rrRolePicker +
        '<button onclick="saveRankRoleReward()">＋ ロール報酬を追加／更新</button>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px">' +
        '<label><input id="rr-notify" type="checkbox"' + (rc.notifyLevelUp ? " checked" : "") + ' /> レベルアップ通知を ON にする</label>' +
        rrChPicker +
        '<button onclick="saveRankNotifyConfig()">💾 通知設定を保存</button>' +
      '</div>' +
      (rankCurveSvgHtml
        ? '<div style="margin-bottom:10px">' +
            '<div class="row" style="justify-content:space-between;font-size:0.8rem;margin-bottom:4px">' +
              '<strong>📈 レベル別 必要XP曲線（Lv.1〜' + c.rankCurve.maxLevel + '）</strong>' +
              '<span class="muted">青線: 累計必要XP ／ 🟡縦線: ロール報酬 ／ 🟢点: 最高到達 (Lv.' + c.rankCurve.highestMemberLevel + ')</span>' +
            '</div>' +
            rankCurveSvgHtml +
          '</div>'
        : '') +
      '<table><thead><tr><th>達成レベル</th><th>必要XP（目安発言）</th><th>称号</th><th>付与ロール</th><th>到達人数</th><th>操作</th></tr></thead><tbody>' + rrRows + '</tbody></table>' +
      rankSimHtml +
    '</div>' +
    '<div class="card"><h2>🎁 コイン・XP・レベル手動付与／調整（イベント景品配布）</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<select id="adj-user-select" style="min-width:240px" onchange="onSelectAdjustUser()">' + userOpts + '</select>' +
        '<input id="adj-user-id" placeholder="ユーザーID (手入力可)" style="min-width:170px" />' +
        '<input id="adj-user-name" placeholder="表示名 (任意)" style="min-width:140px" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="adj-coin" type="number" placeholder="コイン増減 (例: 500 / -100)" style="width:190px" />' +
        '<input id="adj-xp" type="number" placeholder="XP増減 (例: 300 / -50)" style="width:175px" />' +
        '<input id="adj-level" type="number" min="1" max="500" placeholder="レベル直接指定 (任意)" style="width:165px" />' +
        '<button type="button" onclick="quickFillAdjust(\\'adj-coin\\',100)">+100 C</button>' +
        '<button type="button" onclick="quickFillAdjust(\\'adj-coin\\',500)">+500 C</button>' +
        '<button type="button" onclick="quickFillAdjust(\\'adj-xp\\',100)">+100 XP</button>' +
        '<button type="button" onclick="quickFillAdjust(\\'adj-xp\\',500)">+500 XP</button>' +
      '</div>' +
      '<div class="row">' +
        '<input id="adj-memo" style="flex:1;min-width:240px" placeholder="監査メモ（例: 週末イベント優勝賞品 / 誤付与の補填）" />' +
        '<button onclick="submitCommunityAdjust()">🎁 付与／調整を実行</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>📈 直近 14 日間の日別発言アクティビティ</h2><div class="mini-bars">' + bars + '</div></div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🪙 コイン富豪 Top 10</h2><table><thead><tr><th>ユーザー</th><th>所持コイン</th><th>累計獲得</th></tr></thead><tbody>' + coinRows + '</tbody></table></div>' +
      '<div class="card"><h2>⭐ XP レベル Top 10</h2><table><thead><tr><th>ユーザー</th><th>レベル</th><th>総XP</th></tr></thead><tbody>' + xpRows + '</tbody></table></div>' +
    '</div>' +
    '<div class="card"><h2>📜 手動調整の監査履歴 (' + adjLogs.length + '件)</h2><table><thead><tr><th>時刻</th><th>サーバー</th><th>対象ユーザー</th><th>変更内容</th><th>監査メモ</th></tr></thead><tbody>' + adjRows + '</tbody></table></div>'
  );
}

function renderMonitors() {
  const rawMon = state.monitors;
  const m = globalGuildFilter
    ? {
        ...rawMon,
        watch: (rawMon.watch || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        github: (rawMon.github || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        rss: (rawMon.rss || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        steam: (rawMon.steam || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        weather: (rawMon.weather || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        quake: (rawMon.quake || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        price: (rawMon.price || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
      }
    : rawMon;
  const areas = m.weatherAreas || [];
  const healthList = m.health || [];
  const healthRows = healthList.map((h) => {
    const statusBadge = h.breakerState === "open"
      ? '<span class="badge open">🔴 バックオフ中</span>'
      : '<span class="badge ok">🟢 正常</span>';
    const failText = h.consecutiveFailures > 0 || h.totalSkipped > 0
      ? '連続失敗 ' + h.consecutiveFailures + '回 / スキップ ' + h.totalSkipped + '回' + (h.lastErrorMessage ? '<div class="muted">' + esc(h.lastErrorMessage.slice(0, 80)) + '</div>' : '')
      : '<span class="muted">失敗なし</span>';
    const lastText = h.lastCheckAt
      ? new Date(h.lastCheckAt).toLocaleTimeString("ja-JP") + (h.lastCheckSummary ? ' <span class="muted">(確認 ' + h.lastCheckSummary.checked + ' / 通知 ' + h.lastCheckSummary.notified + ' / 誤 ' + h.lastCheckSummary.errors + ')</span>' : '')
      : '<span class="muted">未実行</span>';
    const chk = h.canManualPoll
      ? '<input type="checkbox" class="mon-health-chk" value="' + esc(h.kind) + '"' + (h.count > 0 ? ' checked' : '') + ' />'
      : '<span class="muted">-</span>';
    const actions =
      (h.canManualPoll ? '<button type="button" onclick="triggerPoll(\\'' + esc(h.kind) + '\\')">🔄 実行</button>' : '<span class="muted">自動監視</span>') +
      (h.breakerState === "open" && h.breakerKeys?.[0] ? ' <button type="button" onclick="resetBreaker(\\'' + esc(h.breakerKeys[0]) + '\\')">🔁 解除</button>' : '');
    return '<tr>' +
      '<td>' + chk + '</td>' +
      '<td><strong>' + esc(h.label) + '</strong></td>' +
      '<td>' + h.count + ' 件</td>' +
      '<td>' + statusBadge + '</td>' +
      '<td>' + failText + '</td>' +
      '<td>' + lastText + '</td>' +
      '<td><div class="row">' + actions + '</div></td>' +
    '</tr>';
  }).join("");
  const healthHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🩺 全監視対象ヘルス一覧＆選択テスト実行</h2>' +
        '<button type="button" onclick="triggerBatchPoll()">▶️ 選択項目を一括テスト実行</button>' +
      '</div>' +
      '<table><thead><tr><th>選択</th><th>監視タイプ</th><th>登録数</th><th>状態</th><th>失敗状況</th><th>最終テスト</th><th>操作</th></tr></thead><tbody>' + healthRows + '</tbody></table>' +
    '</div>';
  let extraInputs = "";
  if (monitorCreateKind === "github") {
    extraInputs =
      '<input id="mon-val" placeholder="owner/repo (例: facebook/react)" style="min-width:220px" />' +
      '<select id="mon-sub"><option value="releases">リリース通知</option><option value="prs">新着PR通知</option></select>';
  } else if (monitorCreateKind === "rss") {
    extraInputs =
      '<input id="mon-val" placeholder="https://example.com/feed.xml" style="min-width:240px" />' +
      '<input id="mon-title" placeholder="表示名 (任意)" />';
  } else if (monitorCreateKind === "train") {
    extraInputs =
      '<input id="mon-val" placeholder="路線名 (例: 山手線)" />' +
      '<select id="mon-sub"><option value="commute">朝のみ (6-10時)</option><option value="allday">終日</option></select>';
  } else if (monitorCreateKind === "weather") {
    extraInputs =
      '<select id="mon-area">' + areas.map((a) => '<option value="' + esc(a.key) + '">' + esc(a.name) + '</option>').join("") + '</select>';
  } else if (monitorCreateKind === "watch") {
    const isYt = watchCreatePlatform === "youtube";
    extraInputs =
      '<select id="mon-sub" onchange="watchCreatePlatform=this.value;render()">' +
        '<option value="youtube"' + (isYt ? " selected" : "") + '>📺 YouTube</option>' +
        '<option value="twitch"' + (!isYt ? " selected" : "") + '>🟣 Twitch</option>' +
      '</select>' +
      '<input id="mon-val" placeholder="' + (isYt ? "YouTube URL / @ハンドル / UC...ID" : "Twitch URL / ユーザー名") + '" style="min-width:240px" />' +
      '<input id="mon-title" placeholder="表示名 (空=自動取得)" style="width:160px" />' +
      buildRolePicker("mon-role") +
      (isYt
        ? '<label title="YouTube Shorts も通知に含める"><input id="mon-inc-shorts" type="checkbox" /> Shorts含む</label>' +
          '<label title="YouTube ライブ配信・配信アーカイブも通知に含める"><input id="mon-inc-live" type="checkbox" checked /> 配信含む</label>'
        : "");
  } else if (monitorCreateKind === "steam") {
    extraInputs =
      '<input id="mon-val" placeholder="Steam AppID (例: 1245620)" style="min-width:170px" />' +
      '<input id="mon-title" placeholder="ゲーム名 (任意)" />';
  } else if (monitorCreateKind === "price") {
    extraInputs =
      '<input id="mon-val" placeholder="シンボル (例: BTC-USD, USDJPY=X)" style="min-width:190px" />' +
      '<input id="mon-price" type="number" step="any" placeholder="目標価格" style="width:110px" />' +
      '<select id="mon-sub"><option value="above">以上になったら</option><option value="below">以下になったら</option></select>' +
      '<input id="mon-currency" value="JPY" placeholder="通貨" style="width:72px" />';
  } else {
    extraInputs =
      '<select id="mon-sub">' +
        '<option value="10">震度 1 以上</option>' +
        '<option value="20">震度 2 以上</option>' +
        '<option value="30" selected>震度 3 以上</option>' +
        '<option value="40">震度 4 以上</option>' +
        '<option value="45">震度 5弱 以上</option>' +
        '<option value="50">震度 5強 以上</option>' +
        '<option value="55">震度 6弱 以上</option>' +
        '<option value="60">震度 6強 以上</option>' +
        '<option value="70">震度 7</option>' +
      '</select>' +
      '<input id="mon-val" placeholder="都道府県フィルタ (任意・空=全国)" style="min-width:200px" />';
  }

  const formHtml =
    '<div class="card"><h2>＋ 監視を新規登録（全8種対応）</h2><div class="row">' +
      '<select onchange="monitorCreateKind=this.value;render()">' +
        '<option value="github"' + (monitorCreateKind === "github" ? " selected" : "") + '>GitHub</option>' +
        '<option value="rss"' + (monitorCreateKind === "rss" ? " selected" : "") + '>RSS</option>' +
        '<option value="train"' + (monitorCreateKind === "train" ? " selected" : "") + '>電車遅延</option>' +
        '<option value="weather"' + (monitorCreateKind === "weather" ? " selected" : "") + '>天気アラート</option>' +
        '<option value="watch"' + (monitorCreateKind === "watch" ? " selected" : "") + '>YouTube / Twitch</option>' +
        '<option value="steam"' + (monitorCreateKind === "steam" ? " selected" : "") + '>Steam セール</option>' +
        '<option value="price"' + (monitorCreateKind === "price" ? " selected" : "") + '>価格アラート</option>' +
        '<option value="quake"' + (monitorCreateKind === "quake" ? " selected" : "") + '>地震アラート</option>' +
      '</select>' +
      buildChannelPicker("mon-ch", "通知先チャンネルID") +
      extraInputs +
      '<button onclick="createMonitorEntry()">＋ 登録</button>' +
    '</div></div>';

  const listsHtml = Object.entries(m)
    .filter(([kind]) => kind !== "weatherAreas")
    .map(([kind, items]) => {
      const body = items.length === 0
        ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
        : items.map((it) => {
            const watchControls =
              kind === "watch"
                ? (it.platform === "youtube"
                    ? '<button onclick="toggleWatchOption(\\'' + esc(it.id) + '\\',{includeShorts:' + (!it.includeShorts) + '})">' + (it.includeShorts ? "📱 Shorts含む" : "🚫 Shorts除外") + '</button>' +
                      '<button onclick="toggleWatchOption(\\'' + esc(it.id) + '\\',{includeLive:' + (!it.includeLive) + '})">' + (it.includeLive ? "🔴 配信含む" : "🚫 配信除外") + '</button>'
                    : "") +
                  '<button class="' + (editingWatchId === it.id ? "active" : "") + '" onclick="editingWatchId=editingWatchId===\\'' + esc(it.id) + '\\'?\\'\\':\\'' + esc(it.id) + '\\';render()">⚙️ 詳細</button>'
                : "";
            let detailCell = '<td class="muted">' + esc(it.detail) + '</td>';
            if (kind === "price") {
              if (it.progress && typeof it.lastPrice === "number") {
                const p = it.progress;
                const barCls = p.reached ? "ok" : p.progressPercent >= 90 ? "warn" : "";
                const statusTxt = p.reached
                  ? '<span class="badge ok">🎯 到達済み</span>'
                  : 'あと <strong>' + p.remainingPercent + '%</strong>';
                detailCell =
                  '<td style="min-width:210px">' +
                    '<div>現在 <strong>' + Number(it.lastPrice).toLocaleString() + ' ' + esc(it.currency || "") + '</strong> → 目標 ' + esc(it.detail) + '</div>' +
                    '<div class="muted" style="font-size:0.76rem;margin-top:2px">' + statusTxt + ' (' + p.progressPercent + '%)</div>' +
                    '<div class="bar-bg"><div class="bar-fill ' + barCls + '" style="width:' + Math.max(4, Math.min(100, p.progressPercent)) + '%"></div></div>' +
                  '</td>';
              } else {
                detailCell = '<td class="muted">' + esc(it.detail) + ' <span style="font-size:0.75rem">(価格未取得 — 右上の更新で取得)</span></td>';
              }
            }
            const mainRow = '<tr><td>' + esc(it.label) + '</td>' + detailCell + '<td class="muted">' + esc(getChannelLabel(it.channelId)) + '</td><td><div class="row">' + watchControls + '<button class="danger" onclick="removeMonitor(\\'' + esc(kind) + '\\',\\'' + esc(it.id) + '\\')">削除</button></div></td></tr>';
            if (kind === "watch" && editingWatchId === it.id) {
              const detailRow =
                '<tr style="background:var(--card2)"><td colspan="4">' +
                  '<div class="row" style="margin-bottom:8px;justify-content:space-between">' +
                    '<div class="muted">ID: <code>' + esc(it.id) + '</code> / 対象: <a href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(it.url) + '</a>' + (it.lastItemId ? ' / 最終検知: <code>' + esc(it.lastItemId) + '</code>' : '') + '</div>' +
                  '</div>' +
                  '<div class="row" style="margin-bottom:8px">' +
                    '<span class="muted">通知先:</span>' + buildChannelPicker("wd-ch", "チャンネルID", it.channelId) +
                    '<span class="muted">表示名:</span><input id="wd-name" value="' + esc(it.displayName || "") + '" style="min-width:170px" />' +
                    '<span class="muted">ロール:</span>' + buildRolePicker("wd-role", it.mentionRoleId || "") +
                  '</div>' +
                  '<div class="row">' +
                    (it.platform === "youtube"
                      ? '<label><input id="wd-shorts" type="checkbox"' + (it.includeShorts ? " checked" : "") + ' /> Shorts 通知を含む</label>' +
                        '<label><input id="wd-live" type="checkbox"' + (it.includeLive ? " checked" : "") + ' /> ライブ配信・アーカイブ通知を含む</label>'
                      : '<span class="muted">Twitch 配信開始通知（現在: ' + (it.isLive ? "🔴 配信中" : "⚪ オフライン") + '）</span>') +
                    '<button onclick="saveWatchDetail(\\'' + esc(it.id) + '\\',\\'' + esc(it.platform) + '\\')">💾 詳細を保存</button>' +
                    '<button onclick="editingWatchId=\\'\\';render()">閉じる</button>' +
                  '</div>' +
                '</td></tr>';
              return mainRow + detailRow;
            }
            return mainRow;
          }).join("");
      const pollBtn = kind === "watch"
        ? '<button onclick="triggerPoll(\\'watch\\')">🔄 今すぐチェック</button>'
        : kind === "price"
          ? '<button type="button" onclick="refreshPriceAlertsDirect()">🔄 現在価格を更新</button>'
          : "";
      return '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:6px"><h3>📡 ' + esc(kind) + ' (' + items.length + '件)</h3>' + pollBtn + '</div><table><thead><tr><th>対象</th><th>詳細</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + body + '</tbody></table></div>';
    }).join("");

  return healthHtml + formHtml + listsHtml;
}

function renderTasks() {
  const rawTasks = state.tasks;
  const t = globalGuildFilter
    ? {
        ...rawTasks,
        reminders: (rawTasks.reminders || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        digests: (rawTasks.digests || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        mutedChannels: (rawTasks.mutedChannels || []).filter((ch) => isChannelInGlobalGuild(ch)),
        scheduledAnnouncements: (rawTasks.scheduledAnnouncements || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
      }
    : rawTasks;
  const remRows = t.reminders.length === 0
    ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
    : t.reminders.map((r) => '<tr><td>' + esc(r.message) + '</td><td class="muted">' + new Date(r.fireAt).toLocaleString() + (r.repeatLabel ? ' (' + esc(r.repeatLabel) + ')' : '') + '</td><td class="muted">' + esc(getChannelLabel(r.channelId)) + '</td><td><button class="danger" onclick="removeTask(\\'reminder\\',\\'' + esc(r.id) + '\\')">削除</button></td></tr>').join("");
  const digRows = t.digests.length === 0
    ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
    : t.digests.map((d) => '<tr><td>' + esc(d.time) + ' / ' + esc(d.topic) + '</td><td class="muted">' + esc(d.location || "-") + '</td><td class="muted">' + esc(getChannelLabel(d.channelId)) + '</td><td><button class="danger" onclick="removeTask(\\'digest\\',\\'' + esc(d.channelId) + '\\')">解除</button></td></tr>').join("");
  const muteRows = t.mutedChannels.length === 0
    ? '<tr><td colspan="2" class="muted">ミュート中のチャンネルはありません</td></tr>'
    : t.mutedChannels.map((ch) => '<tr><td>' + esc(getChannelLabel(ch)) + ' <span class="muted">(' + esc(ch) + ')</span></td><td><button class="danger" onclick="removeTask(\\'mute\\',\\'' + esc(ch) + '\\')">ミュート解除</button></td></tr>').join("");

  const schedList = t.scheduledAnnouncements || [];
  const schedRows = schedList.length === 0
    ? '<tr><td colspan="4" class="muted">予約投稿はありません</td></tr>'
    : schedList.map((s) => {
        const mainRow =
          '<tr>' +
            '<td>' + esc(s.title ? "[" + s.title + "] " : "") + esc(s.content.slice(0, 80)) + '</td>' +
            '<td class="muted">' + new Date(s.sendAt).toLocaleString() + '</td>' +
            '<td class="muted">' + esc(getChannelLabel(s.channelId)) + '</td>' +
            '<td><div class="row">' +
              '<button class="' + (editingSchedId === s.id ? "active" : "") + '" onclick="editingSchedId=editingSchedId===\\'' + esc(s.id) + '\\'?\\'\\':\\'' + esc(s.id) + '\\';render()">✏️ 編集</button>' +
              '<button onclick="sendScheduledNow(\\'' + esc(s.id) + '\\')">🚀 今すぐ送信</button>' +
              '<button class="danger" onclick="removeTask(\\'scheduled\\',\\'' + esc(s.id) + '\\')">取消</button>' +
            '</div></td>' +
          '</tr>';
        if (editingSchedId === s.id) {
          const editRow =
            '<tr style="background:var(--card2)"><td colspan="4">' +
              '<div class="row" style="margin-bottom:6px">' +
                '<span class="muted">送信予定:</span>' +
                '<input id="sched-edit-at" type="datetime-local" value="' + esc(toLocalDateTimeInput(s.sendAt)) + '" />' +
                (s.hasEmbed ? '<span class="muted">Embedタイトル:</span><input id="sched-edit-title" value="' + esc(s.embedTitle || "") + '" style="min-width:180px" />' : '') +
              '</div>' +
              '<div class="row" style="margin-bottom:6px">' +
                '<textarea id="sched-edit-content" rows="2" style="flex:1;min-width:240px" placeholder="通常本文">' + esc(s.rawContent || "") + '</textarea>' +
                (s.hasEmbed ? '<textarea id="sched-edit-desc" rows="2" style="flex:1;min-width:240px" placeholder="Embed 説明文">' + esc(s.embedDescription || "") + '</textarea>' : '') +
              '</div>' +
              '<div class="row">' +
                '<button onclick="saveScheduledEdit(\\'' + esc(s.id) + '\\')">💾 変更を保存</button>' +
                '<button onclick="editingSchedId=\\'\\';render()">閉じる</button>' +
              '</div>' +
            '</td></tr>';
          return mainRow + editRow;
        }
        return mainRow;
      }).join("");

  return (
    '<div class="card"><h2>📢 予約投稿 (' + schedList.length + '件)</h2><table><thead><tr><th>内容</th><th>送信予定</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + schedRows + '</tbody></table></div>' +
    '<div class="card"><h2>⏰ リマインダー (' + t.reminders.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("rem-ch", "通知先チャンネル") +
        '<input id="rem-msg" placeholder="リマインド内容" style="flex:1;min-width:180px" />' +
        '<input id="rem-at" type="datetime-local" title="通知日時" />' +
        '<select id="rem-repeat"><option value="">1回のみ</option><option value="daily">毎日</option><option value="weekly">毎週</option><option value="monthly">毎月</option></select>' +
        '<button onclick="createReminderDirect()">＋ 追加</button>' +
      '</div>' +
      '<table><thead><tr><th>内容</th><th>通知予定</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + remRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🗞️ デイリーダイジェスト (' + t.digests.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("dig-ch", "配信先チャンネル") +
        '<input id="dig-time" type="time" value="07:30" title="毎朝の配信時刻" />' +
        '<input id="dig-topic" placeholder="配信テーマ（例: AI・テックニュース＆今日の天気）" style="flex:1;min-width:220px" />' +
        '<button onclick="saveDigestDirect()">💾 登録／更新</button>' +
      '</div>' +
      '<table><thead><tr><th>時刻・テーマ</th><th>最終送信</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + digRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🔕 ミュート中チャンネル (' + t.mutedChannels.length + '件)</h2><table><thead><tr><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + muteRows + '</tbody></table></div>'
  );
}

function renderCommands() {
  const list = state.commands || [];
  const an = state.commandAnalytics || {
    windowDays: 30,
    totalExecutions30d: 0,
    totalExecutionsAllTime: 0,
    totalRegisteredCommands: list.length,
    activeCommandCount: 0,
    activeCommandCountAllTime: 0,
    ranking: [],
    rankingAllTime: [],
    unused30d: [],
    unusedAllTime: [],
  };
  const isAll = cmdRankScope === "all";
  const scopeLabel = isAll ? "累計（全期間）" : "直近30日";
  const currentRanking = isAll ? (an.rankingAllTime || []) : (an.ranking || []);
  const rawUnused = isAll ? (an.unusedAllTime || []) : (an.unused30d || []);
  const currentUnused = isAll
    ? rawUnused
    : rawUnused.filter((u) => {
        if (cmdUnusedMode === "never") return Boolean(u.neverUsed);
        if (cmdUnusedMode === "dormant") return !u.neverUsed;
        return true;
      });
  const currentActiveCount = isAll
    ? (an.activeCommandCountAllTime ?? an.activeCommandCount)
    : an.activeCommandCount;
  const currentCoverage = isAll
    ? (an.coveragePercentAllTime ?? 0)
    : (an.coveragePercent30d ?? 0);
  const tr = an.trends || {
    totalCurrent7d: 0,
    totalPrevious7d: 0,
    overallDelta: 0,
    overallGrowthPercent: null,
    dailySeries14d: [],
    risingTop: [],
    fallingTop: [],
  };
  const overallGrowthLabel = tr.overallGrowthPercent != null
    ? (tr.overallGrowthPercent > 0 ? "+" : "") + tr.overallGrowthPercent + "%"
    : tr.totalCurrent7d > 0 ? "NEW" : "0%";
  const overallGrowthColor = tr.overallDelta > 0 ? "#22c55e" : tr.overallDelta < 0 ? "#ef4444" : "var(--muted)";
  const daily14 = tr.dailySeries14d || [];
  const maxDaily14 = Math.max(1, ...daily14.map((d) => d.count));
  const daily14BarsHtml = daily14.length === 0
    ? '<div class="muted">データなし</div>'
    : daily14.map((d, idx) => {
        const hPct = d.count > 0 ? Math.max(8, Math.round((d.count / maxDaily14) * 100)) : 2;
        const isRecent7 = idx >= 7;
        return '<div class="mini-bar-col" title="' + esc(d.date) + ': ' + d.count + '回 (' + (isRecent7 ? "直近7日" : "前7日") + ')">' +
          '<div class="mini-bar" style="height:' + hPct + '%;background:' + (isRecent7 ? "var(--accent)" : "rgba(139,148,158,0.45)") + '"></div>' +
          '<div class="muted" style="font-size:0.68rem">' + esc(d.date.slice(5)) + '</div>' +
        '</div>';
      }).join("");
  const formatTrendBadge = (t) => {
    if (t.status === "new") return '<span class="badge ok">🆕 NEW</span>';
    const pctText = t.growthPercent != null ? " (" + (t.growthPercent > 0 ? "+" : "") + t.growthPercent + "%)" : "";
    if (t.delta > 0) return '<span class="badge ok">📈 +' + t.delta + pctText + '</span>';
    if (t.delta < 0) return '<span class="badge open">📉 ' + t.delta + pctText + '</span>';
    return '<span class="badge">±0</span>';
  };
  const risingRows = (tr.risingTop || []).length === 0
    ? '<tr><td colspan="3" class="muted">直近7日で伸びた機能はまだありません</td></tr>'
    : tr.risingTop.map((t) => '<tr><td><code>' + esc(t.feature) + '</code></td><td>' + t.previous7d + ' → <strong>' + t.current7d + '</strong>回</td><td>' + formatTrendBadge(t) + '</td></tr>').join("");
  const fallingRows = (tr.fallingTop || []).length === 0
    ? '<tr><td colspan="3" class="muted">直近7日で減少した機能はありません</td></tr>'
    : tr.fallingTop.map((t) => '<tr><td><code>' + esc(t.feature) + '</code></td><td>' + t.previous7d + ' → <strong>' + t.current7d + '</strong>回</td><td>' + formatTrendBadge(t) + '</td></tr>').join("");
  const maxRankCount = Math.max(1, ...currentRanking.map((r) => r.count));
  const rankRows = currentRanking.length === 0
    ? '<tr><td colspan="4" class="muted">' + scopeLabel + 'のコマンド実行データはまだありません</td></tr>'
    : currentRanking.map((r, i) => {
        const wPct = Math.max(4, Math.round((r.count / maxRankCount) * 100));
        return '<tr>' +
          '<td>#' + (i + 1) + '</td>' +
          '<td><code>' + esc(r.feature) + '</code></td>' +
          '<td style="min-width:140px"><div>' + r.count.toLocaleString() + '回 <span class="muted">(' + r.sharePercent + '%)</span></div><div class="bar-bg"><div class="bar-fill" style="width:' + wPct + '%"></div></div></td>' +
          '<td class="muted">' + esc(r.lastUsedDate) + '</td>' +
        '</tr>';
      }).join("");
  const unusedRows = currentUnused.length === 0
    ? '<tr><td colspan="3" class="muted">' + scopeLabel + 'で該当する未使用コマンドはありません 🎉</td></tr>'
    : currentUnused.map((u) => {
        const stateCell = isAll
          ? '<span class="badge open">累計0回</span>'
          : (u.neverUsed
              ? '<span class="badge open">累計0回</span>'
              : '<span class="badge warn" title="最終利用: ' + esc(u.lastUsedDate || "-") + '">休眠 (' + esc(u.lastUsedDate || "-") + ')</span>');
        return '<tr><td><code>/' + esc(u.name) + '</code>' + (u.subcommandCount > 0 ? ' <span class="muted">(' + u.subcommandCount + '個)</span>' : '') + '</td><td>' + stateCell + '</td><td class="muted">' + esc(u.description) + '</td></tr>';
      }).join("");

  const q = cmdQuery.trim().toLowerCase();
  const filtered = !q
    ? list
    : list.filter((c) =>
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.subcommands.some((s) => s.path.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
      );
  const rows = filtered.length === 0
    ? '<tr><td colspan="3" class="muted">該当するコマンドがありません</td></tr>'
    : filtered.map((c) => {
        const subs = c.subcommands.length === 0
          ? '<span class="muted">-</span>'
          : c.subcommands.map((s) => '<div><code>' + esc(s.path) + '</code> <span class="muted">' + esc(s.description) + '</span></div>').join("");
        return '<tr><td><code>/' + esc(c.name) + '</code></td><td>' + esc(c.description) + '</td><td>' + subs + '</td></tr>';
      }).join("");
  return (
    '<div class="grid">' +
      '<div class="card"><div class="muted">直近30日 総実行回数</div><div class="kpi">' + an.totalExecutions30d.toLocaleString() + ' 回</div><div class="muted" style="font-size:0.78rem">直近7日: ' + tr.totalCurrent7d + '回 (<span style="color:' + overallGrowthColor + ';font-weight:700">' + overallGrowthLabel + '</span> vs 前7日 ' + tr.totalPrevious7d + '回)</div></div>' +
      '<div class="card"><div class="muted">累計 総実行回数（全期間）</div><div class="kpi">' + (an.totalExecutionsAllTime ?? an.totalExecutions30d).toLocaleString() + ' 回</div></div>' +
      '<div class="card"><div class="muted">コマンド利用率 (' + scopeLabel + ')</div><div class="kpi">' + currentActiveCount + ' / ' + an.totalRegisteredCommands + ' <span class="muted" style="font-size:0.9rem">(' + currentCoverage + '%)</span></div><div class="bar-bg" style="margin-top:4px"><div class="bar-fill ok" style="width:' + currentCoverage + '%"></div></div></div>' +
      '<div class="card"><div class="muted">未使用コマンド (' + scopeLabel + ')</div><div class="kpi">' + rawUnused.length + ' 件</div><div class="muted" style="font-size:0.78rem">累計0回: ' + (an.neverUsedCount ?? (an.unusedAllTime || []).length) + '件 / 休眠: ' + (an.dormantCount ?? 0) + '件</div></div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
        '<h2 style="margin:0">📈 機能別成長トレンド比較（直近7日 vs 前7日）</h2>' +
        '<span class="muted" style="font-size:0.8rem">青: 直近7日 (' + tr.totalCurrent7d + '回) / 灰: 前7日 (' + tr.totalPrevious7d + '回)</span>' +
      '</div>' +
      '<div class="mini-bars" style="margin-bottom:12px">' + daily14BarsHtml + '</div>' +
      '<div class="grid-2">' +
        '<div><h3 style="margin:0 0 6px">🔥 急上昇 Top 5</h3><table><thead><tr><th>機能</th><th>前7日→直近7日</th><th>増減</th></tr></thead><tbody>' + risingRows + '</tbody></table></div>' +
        '<div><h3 style="margin:0 0 6px">📉 減少 Top 5</h3><table><thead><tr><th>機能</th><th>前7日→直近7日</th><th>増減</th></tr></thead><tbody>' + fallingRows + '</tbody></table></div>' +
      '</div>' +
    '</div>' +
    '<div class="grid-2">' +
      '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2>🏆 コマンド利用ランキング（' + scopeLabel + '）</h2>' +
          '<div class="row">' +
            '<button type="button" class="' + (!isAll ? "active" : "") + '" onclick="cmdRankScope=\\'30d\\';render()">📅 直近30日</button>' +
            '<button type="button" class="' + (isAll ? "active" : "") + '" onclick="cmdRankScope=\\'all\\';render()">🏅 累計</button>' +
          '</div>' +
        '</div>' +
        '<table><thead><tr><th>順位</th><th>コマンド / 機能</th><th>回数</th><th>最終利用</th></tr></thead><tbody>' + rankRows + '</tbody></table>' +
      '</div>' +
      '<div class="card">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
          '<h2 style="margin:0">💤 ' + scopeLabel + ' 未使用コマンド (' + currentUnused.length + '件)</h2>' +
          (!isAll
            ? '<div class="row" style="gap:4px">' +
                '<button type="button" class="' + (cmdUnusedMode === "all" ? "active" : "") + '" onclick="cmdUnusedMode=\\'all\\';render()">すべて</button>' +
                '<button type="button" class="' + (cmdUnusedMode === "never" ? "active" : "") + '" onclick="cmdUnusedMode=\\'never\\';render()">累計0回</button>' +
                '<button type="button" class="' + (cmdUnusedMode === "dormant" ? "active" : "") + '" onclick="cmdUnusedMode=\\'dormant\\';render()">休眠のみ</button>' +
              '</div>'
            : '') +
        '</div>' +
        '<div style="max-height:420px;overflow:auto"><table><thead><tr><th>コマンド</th><th>状態</th><th>説明</th></tr></thead><tbody>' + unusedRows + '</tbody></table></div>' +
      '</div>' +
    '</div>' +
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row"><strong>コマンド検索:</strong><input id="cmd-search" style="min-width:260px" value="' + esc(cmdQuery) + '" placeholder="例: monitor / pet / weather / 監査" oninput="cmdQuery=this.value;render()" /></div>' +
      '<div class="muted">表示中: ' + filtered.length + ' / 全 ' + list.length + ' コマンド（Discord 上限 100）</div>' +
    '</div>' +
    '<div class="card"><table><thead><tr><th>コマンド</th><th>説明</th><th>サブコマンド</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
  );
}

function renderLogs() {
  const l = state.logs;
  const dateOpts = ['<option value="">最新ログ</option>']
    .concat(l.files.map((f) => {
      const key = f.replace(/\\.log$/, "");
      return '<option value="' + esc(key) + '"' + (key === logDate ? ' selected' : '') + '>' + esc(f) + '</option>';
    })).join("");
  const q = logQuery.trim().toLowerCase();
  const visibleLines = !q ? l.lines : l.lines.filter((line) => line.toLowerCase().includes(q));
  const formatted = visibleLines.length === 0
    ? '<span class="muted">該当するログ行はありません。</span>'
    : visibleLines.map((line) => {
        const cls = line.includes("[ERROR]") ? "log-err" : line.includes("[WARN]") ? "log-warn" : "";
        return '<div class="' + cls + '">' + esc(line) + '</div>';
      }).join("");
  const es = l.errorSummary || { scannedFiles: 0, totalErrors: 0, topErrors: [], resetAt: null };
  const resetHint = es.resetAt
    ? '<span class="muted" style="font-size:0.78rem">集計開始: ' + new Date(es.resetAt).toLocaleString("ja-JP") + ' 以降</span>'
    : '';
  const errSummaryRows = es.topErrors.length === 0
    ? '<tr><td colspan="3" class="muted">' + (es.resetAt ? 'リセット以降、エラーは発生していません 🎉' : '直近 ' + es.scannedFiles + ' 日間のログにエラーはありません 🎉') + '</td></tr>'
    : es.topErrors.map((e) => '<tr><td><span class="badge open">' + e.count + '回</span></td><td class="muted" style="white-space:nowrap">' + esc(e.lastSeen) + '</td><td><code>' + esc(e.sample || e.signature) + '</code></td></tr>').join("");
  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🔥 全エラー履歴サマリー（直近 ' + es.scannedFiles + ' 日間 / 合計 ' + es.totalErrors + ' 件・頻出 Top 5）</h2>' + resetHint + '</div>' +
        '<div class="row">' +
          '<button type="button" onclick="resetErrorSummaryDirect(false)">🧹 サマリーをリセット</button>' +
          (es.resetAt ? '<button type="button" onclick="resetErrorSummaryDirect(true)">↩️ 全期間に戻す</button>' : '') +
        '</div>' +
      '</div>' +
      '<table><thead><tr><th>回数</th><th>最終発生</th><th>エラー内容</th></tr></thead><tbody>' + errSummaryRows + '</tbody></table>' +
    '</div>' +
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row">' +
        '<strong>日付:</strong><select onchange="logDate=this.value;refreshLogs()">' + dateOpts + '</select>' +
        '<strong>レベル:</strong><select onchange="logLevel=this.value;refreshLogs()">' +
          '<option value="ERROR"' + (logLevel === "ERROR" ? " selected" : "") + '>ERROR のみ</option>' +
          '<option value="WARN"' + (logLevel === "WARN" ? " selected" : "") + '>WARN 以上</option>' +
          '<option value="ALL"' + (logLevel === "ALL" ? " selected" : "") + '>すべて</option>' +
        '</select>' +
        '<strong>行数:</strong><select onchange="logLines=Number(this.value);refreshLogs()">' +
          '<option value="20"' + (logLines === 20 ? " selected" : "") + '>20行</option>' +
          '<option value="50"' + (logLines === 50 ? " selected" : "") + '>50行</option>' +
          '<option value="100"' + (logLines === 100 ? " selected" : "") + '>100行</option>' +
        '</select>' +
        '<input id="log-search" value="' + esc(logQuery) + '" placeholder="キーワード絞り込み..." oninput="logQuery=this.value;render()" />' +
        '<button class="' + (logFollow ? "active" : "") + '" onclick="logFollow=!logFollow;render()">' + (logFollow ? "📡 追従 ON" : "⏸ 追従 OFF") + '</button>' +
        '<button class="' + (logSound ? "active" : "") + '" onclick="logSound=!logSound;if(logSound)playErrorBeep();render()">' + (logSound ? "🔊 警告音 ON" : "🔇 警告音 OFF") + '</button>' +
        '<button class="' + (logNotify ? "active" : "") + '" onclick="toggleLogNotify()">' + (logNotify ? "🔔 通知 ON" : "🔕 通知 OFF") + '</button>' +
      '</div>' +
      '<div class="muted">' + esc(l.fileName || "ログなし") + ' (表示 ' + visibleLines.length + '行 / ERROR ' + l.errorCount + ' / WARN ' + l.warnCount + ')</div>' +
    '</div>' +
    '<div id="log-stream-box" class="log-box">' + formatted + '</div>'
  );
}

async function removeOgiriHofDirect(scopeId, createdAt, userId) {
  if (!confirm("この大喜利 殿堂入り回答を削除しますか？")) return;
  await api(
    "/api/games/ogiri-hof/" +
      encodeURIComponent(scopeId) +
      "/" +
      encodeURIComponent(String(createdAt)) +
      (userId ? "/" + encodeURIComponent(userId) : ""),
    { method: "DELETE" },
  );
  await refreshAll();
}

function renderGames() {
  const rawGames = state.games;
  const g = globalGuildFilter
    ? {
        ...rawGames,
        gachaCollections: (rawGames.gachaCollections || []).filter((x) => isInGlobalGuild(x.guildId)),
        ogiriHallOfFame: (rawGames.ogiriHallOfFame || []).filter((x) => isInGlobalGuild(x.scopeId)),
        coinEconomy: rawGames.coinEconomy
          ? {
              ...rawGames.coinEconomy,
              byGuild: (rawGames.coinEconomy.byGuild || []).filter((x) => isInGlobalGuild(x.guildId)),
            }
          : rawGames.coinEconomy,
      }
    : rawGames;
  const lbRows = g.leaderboard.length === 0
    ? '<tr><td colspan="4" class="muted">ゲーム戦績はまだありません</td></tr>'
    : g.leaderboard.map((p, i) => '<tr><td>#' + (i + 1) + ' ' + esc(p.name) + '</td><td>' + p.ogiriPlays + '回 (平均 ' + p.ogiriAvg + ')</td><td>' + p.rankingPlays + '回 (最高 ' + p.rankingBest + ')</td><td>' + p.synchroPlays + '回 (一致 ' + p.synchroMatches + ')</td></tr>').join("");
  const gachaRows = g.gachaCollections.length === 0
    ? '<tr><td colspan="6" class="muted">ガチャ記録はまだありません</td></tr>'
    : g.gachaCollections.map((c, i) => '<tr>' +
        '<td>#' + (i + 1) + '</td>' +
        '<td><strong>' + esc(c.userName) + '</strong><div class="muted">' + esc(c.guildName) + '</div></td>' +
        '<td style="min-width:150px"><div>' + c.uniqueCount + ' / ' + c.totalItems + ' <strong>(' + c.completionPercent + '%)</strong></div><div class="bar-bg"><div class="bar-fill ' + (c.completionPercent >= 80 ? 'ok' : '') + '" style="width:' + Math.min(100, c.completionPercent) + '%"></div></div></td>' +
        '<td>UR ' + c.urCount + '種</td>' +
        '<td>' + esc(c.equippedTitle || "-") + '</td>' +
        '<td class="muted">' + c.titles.length + '個</td>' +
      '</tr>').join("");
  const eco = g.coinEconomy || {
    totalCirculatingCoins: 0,
    totalEarnedCoins: 0,
    totalHolders: 0,
    avgCoinsPerHolder: 0,
    totalGachaPulls: 0,
    rarityBreakdown: [],
    byGuild: [],
  };
  const maxEcoCoins = Math.max(1, ...(eco.byGuild || []).map((x) => x.circulatingCoins));
  const ecoGuildRows = (eco.byGuild || []).length === 0
    ? '<tr><td colspan="6" class="muted">コイン流通データはまだありません</td></tr>'
    : eco.byGuild.map((x) => {
        const wPct = Math.max(4, Math.round((x.circulatingCoins / maxEcoCoins) * 100));
        return '<tr>' +
          '<td><strong>' + esc(x.guildName) + '</strong></td>' +
          '<td style="min-width:150px"><div>' + x.circulatingCoins.toLocaleString() + ' C</div><div class="bar-bg"><div class="bar-fill ok" style="width:' + wPct + '%"></div></div></td>' +
          '<td class="muted">' + x.holders + '人 (平均 ' + x.avgCoins.toLocaleString() + ' C)</td>' +
          '<td>' + esc(x.topHolderName) + ' <span class="muted">(' + x.topHolderCoins.toLocaleString() + ' C)</span></td>' +
          '<td>' + x.avgGachaPercent + '%</td>' +
          '<td class="muted">' + x.gachaPulls.toLocaleString() + '回</td>' +
        '</tr>';
      }).join("");
  const rarityChips = (eco.rarityBreakdown || []).length === 0
    ? '<span class="muted">ガチャ排出データなし</span>'
    : eco.rarityBreakdown.map((r) => '<span class="badge ' + (r.rarity === 'UR' ? 'open' : r.rarity === 'SSR' ? 'warn' : 'ok') + '">' + esc(r.rarity) + ': ' + r.count.toLocaleString() + ' (' + r.sharePercent + '%)</span>').join(" ");
  const fortRows = g.todayFortunes.length === 0
    ? '<tr><td colspan="4" class="muted">今日 (' + esc(g.todayKey) + ') のおみくじ結果はありません</td></tr>'
    : g.todayFortunes.map((f) => '<tr><td><code>' + esc(f.userId) + '</code></td><td><span class="badge ok">' + esc(f.rank) + '</span></td><td>' + esc(f.summary) + '</td><td class="muted">' + esc(f.luckyItem) + ' / ' + esc(f.luckyColor) + '</td></tr>').join("");
  const allHof = g.ogiriHallOfFame || [];
  const hq = ogiriHofQuery.trim().toLowerCase();
  const filteredHof = !hq
    ? allHof
    : allHof.filter((e) =>
        (e.topic + " " + e.answer + " " + e.author + " " + e.tsukkomi + " " + e.guildName)
          .toLowerCase()
          .includes(hq),
      );
  const hofCards = filteredHof.length === 0
    ? '<div class="muted">' + (allHof.length === 0 ? '大喜利の殿堂入り回答はまだありません（/ogiri で高スコアが出ると自動で記録されます）' : '該当する殿堂入り回答はありません') + '</div>'
    : '<div class="grid-2">' + filteredHof.map((e) =>
        '<div style="background:var(--card2);border:1px solid var(--border);border-radius:10px;padding:12px">' +
          '<div class="row" style="justify-content:space-between;margin-bottom:6px">' +
            '<div class="row">' +
              '<span class="badge ok">💯 ' + e.score + '点</span>' +
              '<strong>' + esc(e.author) + '</strong>' +
              '<span class="muted">' + esc(e.guildName) + '</span>' +
            '</div>' +
            '<button type="button" class="danger" style="padding:2px 8px;font-size:0.74rem" onclick="removeOgiriHofDirect(\\'' + esc(e.scopeId) + '\\',' + Number(e.createdAt) + ',\\'' + esc(e.userId || "") + '\\')">削除</button>' +
          '</div>' +
          '<div class="muted" style="font-size:0.8rem;margin-bottom:6px">🎯 お題: ' + esc(e.topic) + '</div>' +
          (e.photoUrl ? '<div style="margin-bottom:6px"><a href="' + esc(e.photoUrl) + '" target="_blank" rel="noopener">🖼️ 写真お題を開く</a></div>' : '') +
          '<div style="font-size:0.96rem;font-weight:700;padding:8px 10px;border-left:3px solid var(--accent);background:var(--card);border-radius:6px;margin-bottom:6px">「' + esc(e.answer) + '」</div>' +
          '<div style="font-size:0.84rem;margin-bottom:6px">💬 <strong>' + esc(e.judgeLabel || "審査員") + '</strong>: ' + esc(e.tsukkomi) + '</div>' +
          '<div class="muted" style="font-size:0.74rem">' + new Date(e.createdAt).toLocaleString("ja-JP") + '</div>' +
        '</div>'
      ).join("") + '</div>';

  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:10px">' +
        '<h2>🎭 大喜利 (/ogiri) 殿堂入りギャラリー (' + filteredHof.length + ' / ' + allHof.length + '件)</h2>' +
        '<input id="ogiri-hof-search" value="' + esc(ogiriHofQuery) + '" placeholder="お題・回答・投稿者・ツッコミで検索..." style="min-width:240px" oninput="ogiriHofQuery=this.value;render()" />' +
      '</div>' +
      hofCards +
    '</div>' +
    '<div class="card"><h2>🏆 パーティゲーム通算戦績 Top 15</h2><table><thead><tr><th>プレイヤー</th><th>大喜利</th><th>ランキング</th><th>シンクロ</th></tr></thead><tbody>' + lbRows + '</tbody></table></div>' +
    '<div class="card"><h2>🪙 コイン経済＆サーバー別流通量</h2>' +
      '<div class="grid">' +
        '<div class="card"><div class="muted">総流通コイン（残高計）</div><div class="kpi">' + eco.totalCirculatingCoins.toLocaleString() + ' C</div></div>' +
        '<div class="card"><div class="muted">累計発行コイン</div><div class="kpi">' + eco.totalEarnedCoins.toLocaleString() + ' C</div></div>' +
        '<div class="card"><div class="muted">保有者数 / 平均残高</div><div class="kpi">' + eco.totalHolders + '人</div><div class="muted">平均 ' + eco.avgCoinsPerHolder.toLocaleString() + ' C</div></div>' +
        '<div class="card"><div class="muted">ガチャ総排出数</div><div class="kpi">' + eco.totalGachaPulls.toLocaleString() + ' 回</div></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px"><span class="muted">レア別排出:</span>' + rarityChips + '</div>' +
      '<table><thead><tr><th>サーバー</th><th>流通コイン</th><th>保有者 / 平均</th><th>トップ保有者</th><th>平均図鑑率</th><th>排出数</th></tr></thead><tbody>' + ecoGuildRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🎰 ガチャ図鑑コンプリート率ランキング</h2><table><thead><tr><th>順位</th><th>ユーザー</th><th>コンプ率</th><th>UR</th><th>装備中称号</th><th>所持数</th></tr></thead><tbody>' + gachaRows + '</tbody></table></div>' +
    '<div class="card"><h2>⛩️ 本日の AI おみくじ (' + esc(g.todayKey) + ')</h2><table><thead><tr><th>ユーザーID</th><th>運勢</th><th>総評</th><th>ラッキー</th></tr></thead><tbody>' + fortRows + '</tbody></table></div>'
  );
}

function renderAiSettings() {
  const rawAi = state.ai;
  const a = globalGuildFilter
    ? {
        ...rawAi,
        channels: (rawAi.channels || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        memories: (rawAi.memories || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
      }
    : rawAi;
  const chRows = a.channels.length === 0
    ? '<tr><td colspan="6" class="muted">カスタム設定のあるチャンネルはありません</td></tr>'
    : a.channels.map((c) => '<tr><td>' + formatChannelDisplay(c.channelId) + '</td><td>' + esc(c.model || "既定") + '</td><td>' + esc(c.persona || "既定") + '</td><td>' + esc(c.thinkingLevel || "既定") + '</td><td>' + esc(c.translateBridge || "-") + '</td><td>' + esc(c.stickyTitle || "-") + '</td></tr>').join("");
  const memChannels = [...new Set(a.memories.map((m) => m.channelId))];
  const mq = memQuery.trim().toLowerCase();
  const filteredMems = a.memories.filter((m) =>
    (!memChannelFilter || m.channelId === memChannelFilter) &&
    (!mq || m.text.toLowerCase().includes(mq) || getChannelLabel(m.channelId).toLowerCase().includes(mq) || String(m.addedBy || "").toLowerCase().includes(mq))
  );
  const memChFilterOpts = ['<option value="">全チャンネル</option>']
    .concat(memChannels.map((ch) => '<option value="' + esc(ch) + '"' + (memChannelFilter === ch ? " selected" : "") + '>' + esc(getChannelLabel(ch)) + '</option>'))
    .join("");
  const memRows = filteredMems.length === 0
    ? '<tr><td colspan="4" class="muted">' + (a.memories.length === 0 ? "登録済みの記憶メモはありません" : "該当する記憶メモはありません") + '</td></tr>'
    : filteredMems.map((m) => {
        const key = m.channelId + ":" + m.id;
        const mainRow =
          '<tr>' +
            '<td>' + esc(getChannelLabel(m.channelId)) + '</td>' +
            '<td>' + esc(m.text) + '</td>' +
            '<td class="muted">' + esc(m.addedBy) + '</td>' +
            '<td><div class="row">' +
              '<button class="' + (editingMemKey === key ? "active" : "") + '" onclick="editingMemKey=editingMemKey===\\'' + esc(key) + '\\'?\\'\\':\\'' + esc(key) + '\\';copyingMemKey=\\'\\';render()">✏️ 編集</button>' +
              '<button class="' + (copyingMemKey === key ? "active" : "") + '" onclick="copyingMemKey=copyingMemKey===\\'' + esc(key) + '\\'?\\'\\':\\'' + esc(key) + '\\';editingMemKey=\\'\\';render()">📋 コピー</button>' +
              '<button class="danger" onclick="removeMemory(\\'' + esc(m.channelId) + '\\',\\'' + esc(m.id) + '\\')">削除</button>' +
            '</div></td>' +
          '</tr>';
        if (editingMemKey === key) {
          return mainRow +
            '<tr style="background:var(--card2)"><td colspan="4"><div class="row">' +
              '<textarea id="mem-edit-text" rows="2" style="flex:1;min-width:240px">' + esc(m.text) + '</textarea>' +
              '<button onclick="saveMemoryInlineEdit(\\'' + esc(m.channelId) + '\\',\\'' + esc(m.id) + '\\')">💾 保存</button>' +
              '<button onclick="editingMemKey=\\'\\';render()">閉じる</button>' +
            '</div></td></tr>';
        }
        if (copyingMemKey === key) {
          return mainRow +
            '<tr style="background:var(--card2)"><td colspan="4"><div class="row">' +
              '<span class="muted">コピー先チャンネル:</span>' +
              buildChannelPicker("mem-copy-ch", "コピー先チャンネルID") +
              '<button onclick="copyMemoryToChannel(\\'' + esc(m.channelId) + '\\',\\'' + esc(m.id) + '\\')">📋 コピー実行</button>' +
              '<button onclick="copyingMemKey=\\'\\';render()">閉じる</button>' +
            '</div></td></tr>';
        }
        return mainRow;
      }).join("");
  const histRows = (a.conversations || []).length === 0
    ? '<tr><td colspan="3" class="muted">保持中の会話履歴はありません</td></tr>'
    : a.conversations.map((h) => '<tr><td>' + formatChannelDisplay(h.channelId) + '</td><td>' + h.messageCount + ' 件</td><td><button class="danger" onclick="clearChannelHistory(\\'' + esc(h.channelId) + '\\')">履歴リセット</button></td></tr>').join("");
  const presetOpts = (a.personaPresets || [])
    .map((p) => '<option value="' + esc(p.key) + '">' + esc(p.label) + '</option>')
    .join("");
  const personaChPicker = buildChannelPicker("persona-ch", "チャンネルID").replace(
    'id="persona-ch"',
    'id="persona-ch" onchange="loadPersonaForChannel()"',
  );
  return (
    '<div class="card"><h2>⚙️ チャンネル別 AI・固定設定 (' + a.channels.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:10px">' +
        buildChannelPicker("ai-ch", "チャンネルID") +
        '<input id="ai-model" placeholder="モデルID (空=既定)" style="min-width:190px" />' +
        '<select id="ai-thinking"><option value="high">思考: high (既定)</option><option value="medium">思考: medium</option><option value="low">思考: low</option></select>' +
        '<button onclick="saveChannelAiSettings()">💾 設定保存</button>' +
      '</div>' +
      '<table><thead><tr><th>チャンネル</th><th>モデル</th><th>キャラ</th><th>思考レベル</th><th>翻訳ブリッジ</th><th>固定案内</th></tr></thead><tbody>' + chRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🎭 チャンネル別ペルソナ（キャラ設定）直接編集</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        personaChPicker +
        '<select id="persona-preset">' + presetOpts + '</select>' +
        '<button onclick="saveChannelPersona(\\'preset\\')">🎭 プリセット適用</button>' +
      '</div>' +
      '<div class="row">' +
        '<textarea id="persona-custom" rows="3" style="flex:1;min-width:260px" placeholder="カスタムシステムプロンプトを入力（例: 関西弁で簡潔に答えるシニアエンジニアとして振る舞って）"></textarea>' +
        '<button onclick="saveChannelPersona(\\'custom\\')">💾 カスタム保存</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>🔕 チャンネル別ミュート＆自動翻訳ブリッジ</h2><div class="row">' +
      buildChannelPicker("ctrl-ch", "チャンネルID") +
      '<button onclick="setChannelMuteDirect(true)">🔕 ミュートON</button>' +
      '<button onclick="setChannelMuteDirect(false)">🔔 ミュートOFF</button>' +
      '<select id="ctrl-bridge"><option value="off">翻訳ブリッジ: OFF</option><option value="ja-en">日 ⇔ 英</option><option value="ja-ko">日 ⇔ 韓</option><option value="ja-zh">日 ⇔ 中</option><option value="en-ko">英 ⇔ 韓</option></select>' +
      '<button onclick="setTranslateBridgeDirect()">🌐 翻訳切替</button>' +
    '</div></div>' +
    '<div class="card"><h2>📌 固定メッセージ (/sticky) ビルダー＆編集</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("sticky-ch", "チャンネルID").replace('id="sticky-ch"', 'id="sticky-ch" onchange="loadStickyFormForChannel()"') +
        '<input id="sticky-title" placeholder="タイトル (任意)" oninput="updateStickyPreview()" />' +
        '<input id="sticky-cd" type="number" min="3" max="300" value="10" style="width:90px" title="再掲待ち秒数 (3〜300秒)" oninput="updateStickyPreview()" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<textarea id="sticky-content" rows="2" style="flex:1;min-width:260px" placeholder="チャンネル最下部に固定表示する案内文" oninput="updateStickyPreview()"></textarea>' +
        '<button onclick="saveStickyDirect(true, false)">💾 保存</button>' +
        '<button onclick="saveStickyDirect(true, true)">🚀 保存＆即時投稿</button>' +
        '<button class="danger" onclick="saveStickyDirect(false, false)">解除</button>' +
      '</div>' +
      '<div id="sticky-preview-box" class="embed-preview" style="border-left-color:#fbbc04">' +
        '<div class="embed-preview-title">📌 このチャンネルの案内</div>' +
        '<div class="embed-preview-desc">チャンネルを選択すると既存の固定メッセージを読み込み、入力内容がリアルタイムでプレビューされます。</div>' +
      '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🧠 記憶メモ管理 (' + filteredMems.length + ' / ' + a.memories.length + '件)</h2>' +
        '<div class="row">' +
          '<a href="' + withToken("/api/memories/export" + (memChannelFilter ? "?channelId=" + encodeURIComponent(memChannelFilter) : "")) + '"><button type="button">📥 JSON エクスポート</button></a>' +
          '<button type="button" onclick="document.getElementById(\\'mem-import-file\\').click()">📤 JSON インポート</button>' +
          '<input id="mem-import-file" type="file" accept=".json,application/json" style="display:none" onchange="importMemoriesFile(this)" />' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="mem-search" value="' + esc(memQuery) + '" placeholder="🔍 チャンネル横断で記憶メモを検索..." style="flex:1;min-width:220px" oninput="memQuery=this.value;render()" />' +
        '<select onchange="memChannelFilter=this.value;render()">' + memChFilterOpts + '</select>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px">' + buildChannelPicker("mem-ch", "チャンネルID") + '<input id="mem-text" style="flex:1;min-width:220px" placeholder="追加する前提知識・メモ" /><button onclick="addMemory()">＋ 追加</button></div>' +
      '<table><thead><tr><th>チャンネル</th><th>内容</th><th>登録者</th><th>操作</th></tr></thead><tbody>' + memRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>💬 チャンネル会話履歴 (' + (a.conversations || []).length + '件)</h2><table><thead><tr><th>チャンネルID</th><th>保持メッセージ数</th><th>操作</th></tr></thead><tbody>' + histRows + '</tbody></table></div>'
  );
}

function renderPlayground() {
  const a = state.ai || { personaPresets: [], defaultModel: "" };
  const chList = state.overview?.textChannels || [];
  const chOpts = ['<option value="">(チャンネル設定を引き継がない)</option>']
    .concat(chList.map((c) => '<option value="' + esc(c.id) + '"' + (playgroundDraft.channelId === c.id ? " selected" : "") + '>' + esc(c.guildName) + ' / #' + esc(c.name) + '</option>'))
    .join("");
  const presetOpts = ['<option value="">(チャンネル既定 / 標準)</option>']
    .concat((a.personaPresets || []).map((p) => '<option value="' + esc(p.key) + '"' + (playgroundDraft.presetKey === p.key ? " selected" : "") + '>' + esc(p.label) + '</option>'))
    .join("");
  const thinkOpts = [
    ["", "思考レベル: 自動 (チャンネル既定 / high)"],
    ["high", "思考レベル: high"],
    ["medium", "思考レベル: medium"],
    ["low", "思考レベル: low"],
  ].map(([v, label]) => '<option value="' + v + '"' + (playgroundDraft.thinkingLevel === v ? " selected" : "") + '>' + label + '</option>').join("");

  const renderSideResult = (label, r) => {
    if (!r) return '<div class="pg-output muted">未実行</div>';
    if (!r.ok) {
      return '<div class="row" style="margin-bottom:6px"><span class="badge open">' + label + ': ' + esc(r.requestedModel) + '</span></div>' +
        '<div class="pg-output log-err">❌ ' + esc(r.error || "エラー") + '</div>';
    }
    return '<div class="row" style="margin-bottom:6px">' +
        '<span class="badge ok">' + label + ': ' + esc(r.usedModel) + '</span>' +
        '<span class="badge warn">' + r.latencyMs + ' ms</span>' +
        '<span class="muted">' + String(r.text || "").length + ' 文字</span>' +
      '</div>' +
      '<div class="pg-output">' + esc(r.text) + '</div>';
  };

  let resultHtml = "";
  if (playgroundRunning) {
    resultHtml = '<div class="pg-output muted">⏳ Gemini に問い合わせ中...</div>';
  } else if (playgroundError) {
    resultHtml = '<div class="pg-output log-err">❌ エラー: ' + esc(playgroundError) + '</div>';
  } else if (playgroundMode === "compare") {
    if (playgroundCompareResult) {
      const cr = playgroundCompareResult;
      const diffBadge =
        cr.resultA?.ok && cr.resultB?.ok
          ? '<span class="badge ok">⚡ ' +
              (cr.resultA.latencyMs <= cr.resultB.latencyMs
                ? "モデル A が " + (cr.resultB.latencyMs - cr.resultA.latencyMs) + " ms 高速"
                : "モデル B が " + (cr.resultA.latencyMs - cr.resultB.latencyMs) + " ms 高速") +
            '</span>'
          : "";
      resultHtml =
        '<div class="row" style="margin-bottom:8px">' +
          '<span class="badge">思考: ' + esc(cr.appliedThinkingLevel || "-") + '</span>' +
          '<span class="badge">ペルソナ: ' + esc(cr.appliedPersonaLabel || "標準") + '</span>' +
          diffBadge +
        '</div>' +
        '<div class="grid-2">' +
          '<div>' + renderSideResult("🅰️ モデル A", cr.resultA) + '</div>' +
          '<div>' + renderSideResult("🅱️ モデル B", cr.resultB) + '</div>' +
        '</div>';
    } else {
      resultHtml = '<div class="pg-output muted">2 つのモデル（例: Flash vs Pro）を並列実行し、応答品質と速度を左右比較します。</div>';
    }
  } else if (playgroundResult) {
    resultHtml =
      '<div class="row" style="margin-bottom:8px">' +
        '<span class="badge ok">モデル: ' + esc(playgroundResult.usedModel) + '</span>' +
        '<span class="badge">思考: ' + esc(playgroundResult.appliedThinkingLevel || "-") + '</span>' +
        '<span class="badge">ペルソナ: ' + esc(playgroundResult.appliedPersonaLabel || "標準") + '</span>' +
        '<span class="badge warn">応答: ' + playgroundResult.latencyMs + ' ms</span>' +
      '</div>' +
      '<div class="pg-output">' + esc(playgroundResult.text) + '</div>';
  } else {
    resultHtml = '<div class="pg-output muted">ここに Gemini の応答結果が表示されます（Discord には投稿されません。使用量は「AIプレイグラウンド」として集計されます）。</div>';
  }

  const allTemplates = BUILTIN_PG_TEMPLATES.concat(customPgTemplates);
  const tplChips = allTemplates.map((t) =>
    '<div class="row" style="gap:4px;background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:4px 8px">' +
      '<button type="button" style="border:none;background:transparent;padding:2px 4px" onclick="applyPgTemplate(\\'' + esc(t.id) + '\\')">' + esc(t.name) + '</button>' +
      (t.builtin ? '' : '<button type="button" class="danger" style="padding:1px 6px;font-size:0.72rem" onclick="deletePgTemplate(\\'' + esc(t.id) + '\\')">×</button>') +
    '</div>'
  ).join("");

  const modelInputs = playgroundMode === "compare"
    ? '<input id="pg-model-a" style="min-width:170px" value="' + esc(playgroundDraft.modelA) + '" placeholder="モデル A (例: gemini-2.5-flash)" oninput="playgroundDraft.modelA=this.value" />' +
      '<span class="muted">vs</span>' +
      '<input id="pg-model-b" style="min-width:170px" value="' + esc(playgroundDraft.modelB) + '" placeholder="モデル B (例: gemini-2.5-pro)" oninput="playgroundDraft.modelB=this.value" />'
    : '<input id="pg-model" style="min-width:190px" value="' + esc(playgroundDraft.model) + '" placeholder="モデルID (空=' + esc(a.defaultModel || "既定") + ')" oninput="playgroundDraft.model=this.value" />';

  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>📚 プロンプトテンプレート集（ワンクリック呼出＆保存）</h2>' +
        '<div class="row"><input id="pg-tpl-name" placeholder="保存するテンプレート名" style="min-width:180px" /><button type="button" onclick="savePgTemplate()">💾 現在のプロンプトを保存</button></div>' +
      '</div>' +
      '<div class="row">' + tplChips + '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🧪 AI プレイグラウンド（Gemini 直接テスト）</h2>' +
        '<div class="row">' +
          '<button class="' + (playgroundMode === "single" ? "active" : "") + '" onclick="playgroundMode=\\'single\\';render()">🧪 シングル実行</button>' +
          '<button class="' + (playgroundMode === "compare" ? "active" : "") + '" onclick="playgroundMode=\\'compare\\';render()">⚖️ A/B 左右比較 (Flash vs Pro)</button>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<select id="pg-ch" style="min-width:220px" onchange="playgroundDraft.channelId=this.value">' + chOpts + '</select>' +
        '<select id="pg-preset" onchange="playgroundDraft.presetKey=this.value">' + presetOpts + '</select>' +
        modelInputs +
        '<select id="pg-thinking" onchange="playgroundDraft.thinkingLevel=this.value">' + thinkOpts + '</select>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<textarea id="pg-sys" rows="2" style="width:100%" placeholder="カスタムシステムプロンプト（任意・入力するとプリセットより優先）" oninput="playgroundDraft.customInstruction=this.value">' + esc(playgroundDraft.customInstruction) + '</textarea>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px">' +
        '<textarea id="pg-prompt" rows="4" style="width:100%" placeholder="テストしたいプロンプトを入力..." oninput="playgroundDraft.prompt=this.value">' + esc(playgroundDraft.prompt) + '</textarea>' +
      '</div>' +
      '<div class="row">' +
        '<button onclick="runAiPlayground()"' + (playgroundRunning ? " disabled" : "") + '>' + (playgroundRunning ? "⏳ 実行中..." : playgroundMode === "compare" ? "⚖️ 左右比較を実行" : "▶ テスト実行") + '</button>' +
        '<button onclick="playgroundResult=null;playgroundCompareResult=null;playgroundError=\\'\\';render()">🗑️ 結果クリア</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>💬 応答プレビュー</h2>' + resultHtml + '</div>'
  );
}

function renderGuildAdmin() {
  const rawGa = state.guildadmin;
  const g = globalGuildFilter
    ? (() => {
        const filteredSugs = (rawGa.suggestions || []).filter((x) => isInGlobalGuild(x.guildId));
        const openC = filteredSugs.filter((s) => s.status === "open").length;
        const revC = filteredSugs.filter((s) => s.status === "reviewing").length;
        const accC = filteredSugs.filter((s) => s.status === "accepted").length;
        const decC = filteredSugs.filter((s) => s.status === "declined").length;
        const decidedC = accC + decC;
        return {
          ...rawGa,
          guilds: (rawGa.guilds || []).filter((x) => isInGlobalGuild(x.guildId)),
          activeTempVcs: (rawGa.activeTempVcs || []).filter((x) => isInGlobalGuild(x.guildId)),
          suggestions: filteredSugs,
          suggestionStats: {
            total: filteredSugs.length,
            openCount: openC,
            reviewingCount: revC,
            pendingCount: openC + revC,
            acceptedCount: accC,
            declinedCount: decC,
            decidedCount: decidedC,
            acceptanceRate: decidedC > 0 ? Math.round((accC / decidedC) * 1000) / 10 : null,
            overallAcceptanceRate: filteredSugs.length > 0 ? Math.round((accC / filteredSugs.length) * 1000) / 10 : 0,
            totalUpvotes: filteredSugs.reduce((s, x) => s + (x.upvotes || 0), 0),
            totalDownvotes: filteredSugs.reduce((s, x) => s + (x.downvotes || 0), 0),
            topRated: filteredSugs.slice().sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 5),
          },
          quotes: (rawGa.quotes || []).filter((x) => isInGlobalGuild(x.scopeId)),
          events: (rawGa.events || []).filter((x) => isInGlobalGuild(x.guildId)),
          birthdays: (rawGa.birthdays || []).filter((x) => isInGlobalGuild(x.guildId)),
          birthdayConfigs: (rawGa.birthdayConfigs || []).filter((x) => isInGlobalGuild(x.guildId)),
          recapConfigs: (rawGa.recapConfigs || []).filter((x) => isInGlobalGuild(x.guildId)),
          trainAlerts: (rawGa.trainAlerts || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
          countdowns: (rawGa.countdowns || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
          schedulePolls: (rawGa.schedulePolls || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        };
      })()
    : rawGa;
  const countEnabled = (x) =>
    (x.adminGuard ? 1 : 0) +
    (x.autoModEnabled ? 1 : 0) +
    (x.auditLogChannelId ? 1 : 0) +
    (x.welcomeChannelId ? 1 : 0) +
    (x.ticketEnabled ? 1 : 0) +
    (x.tempVcLobbyId ? 1 : 0);
  const totalSlots = g.guilds.length * 6;
  const enabledSlots = g.guilds.reduce((s, x) => s + countEnabled(x), 0);
  const coveragePct = totalSlots > 0 ? Math.round((enabledSlots / totalSlots) * 100) : 0;
  const visibleGuilds = matrixOnlyIncomplete
    ? g.guilds.filter((x) => countEnabled(x) < 6)
    : g.guilds;

  const mxCell = (x, feature, isOn, tip) =>
    '<td><button class="mx-btn ' + (isOn ? "mx-on" : "mx-off") + '" title="' + esc(tip || "") + '" onclick="toggleGuildMatrix(\\'' + esc(x.guildId) + '\\',\\'' + esc(x.guildName) + '\\',\\'' + feature + '\\',' + (!isOn) + ')">' + (isOn ? "✅ ON" : "⚪ OFF") + '</button></td>';

  const gRows = visibleGuilds.length === 0
    ? '<tr><td colspan="8" class="muted">' + (matrixOnlyIncomplete ? "未設定のあるサーバーはありません 🎉" : "管理設定のあるサーバーはありません") + '</td></tr>'
    : visibleGuilds.map((x) => {
        const cnt = countEnabled(x);
        return '<tr>' +
          '<td><strong>' + esc(x.guildName) + '</strong></td>' +
          '<td><span class="badge ' + (cnt === 6 ? "ok" : cnt >= 3 ? "warn" : "open") + '">' + cnt + '/6</span></td>' +
          mxCell(x, "guard", x.adminGuard, "管理者ガード (/mod guard)") +
          mxCell(x, "automod", x.autoModEnabled, "AutoMod (招待リンク・連投対策)") +
          mxCell(x, "audit", Boolean(x.auditLogChannelId), x.auditLogChannelId ? "ログ先: " + getChannelLabel(x.auditLogChannelId) : "クリックして監査ログを有効化") +
          mxCell(x, "welcome", Boolean(x.welcomeChannelId), x.welcomeChannelId ? "通知先: " + getChannelLabel(x.welcomeChannelId) : "クリックしてウェルカムを有効化") +
          mxCell(x, "ticket", x.ticketEnabled, "問い合わせチケット機能") +
          mxCell(x, "tempvc", Boolean(x.tempVcLobbyId), x.tempVcLobbyId ? "ロビーVC: " + getChannelLabel(x.tempVcLobbyId) : "クリックして TempVC ロビーを設定") +
        '</tr>';
      }).join("");

  let pendingMatrixBar = "";
  if (matrixPendingEnable) {
    const p = matrixPendingEnable;
    const featName = p.feature === "audit" ? "監査ログ (Audit)" : p.feature === "welcome" ? "ウェルカム (Welcome)" : "TempVC ロビー";
    const guildChs = (state.overview?.textChannels || []).filter((c) => c.guildId === p.guildId);
    const guildVcs = (state.overview?.voiceChannels || []).filter((c) => c.guildId === p.guildId);
    const chInput =
      p.feature === "tempvc" && guildVcs.length > 0
        ? '<select id="matrix-ch-input" style="min-width:220px">' +
            guildVcs.map((c) => '<option value="' + esc(c.id) + '">🔊 ' + esc(c.name) + '</option>').join("") +
          '</select>'
        : p.feature !== "tempvc" && guildChs.length > 0
          ? '<select id="matrix-ch-input" style="min-width:220px">' +
              guildChs.map((c) => '<option value="' + esc(c.id) + '">#' + esc(c.name) + '</option>').join("") +
            '</select>'
          : '<input id="matrix-ch-input" style="min-width:220px" placeholder="' + (p.feature === "tempvc" ? "ロビーボイスチャンネルID" : "送信先チャンネルID") + '" />';
    pendingMatrixBar =
      '<div class="row" style="margin-top:10px;padding:10px;border-radius:8px;background:var(--card2);border:1px solid var(--accent)">' +
        '<strong>🔧 ' + esc(p.guildName) + ' — ' + featName + ' を有効化:</strong>' +
        chInput +
        '<button onclick="confirmMatrixEnable()">✅ 有効化</button>' +
        '<button onclick="matrixPendingEnable=null;render()">キャンセル</button>' +
      '</div>';
  }
  const sugStatusMeta = {
    open: { label: "💡 受付中", badge: "ok", color: "#5865f2" },
    reviewing: { label: "🔎 検討中", badge: "warn", color: "#f59e0b" },
    accepted: { label: "✅ 採用", badge: "ok", color: "#22c55e" },
    declined: { label: "❌ 見送り", badge: "open", color: "#ef4444" },
  };
  const sugStats = g.suggestionStats || {
    total: g.suggestions.length,
    openCount: g.suggestions.filter((s) => s.status === "open").length,
    reviewingCount: g.suggestions.filter((s) => s.status === "reviewing").length,
    pendingCount: g.suggestions.filter((s) => s.status === "open" || s.status === "reviewing").length,
    acceptedCount: g.suggestions.filter((s) => s.status === "accepted").length,
    declinedCount: g.suggestions.filter((s) => s.status === "declined").length,
    decidedCount: g.suggestions.filter((s) => s.status === "accepted" || s.status === "declined").length,
    acceptanceRate: null,
    overallAcceptanceRate: 0,
    totalUpvotes: g.suggestions.reduce((sum, s) => sum + (s.upvotes || 0), 0),
    totalDownvotes: g.suggestions.reduce((sum, s) => sum + (s.downvotes || 0), 0),
    topRated: [],
  };
  const sugAccRatePct = sugStats.acceptanceRate != null ? sugStats.acceptanceRate : 0;
  const sugDistSegments = [
    { key: "open", label: "💡 受付中", count: sugStats.openCount, color: "#5865f2" },
    { key: "reviewing", label: "🔎 検討中", count: sugStats.reviewingCount, color: "#f59e0b" },
    { key: "accepted", label: "✅ 採用", count: sugStats.acceptedCount, color: "#22c55e" },
    { key: "declined", label: "❌ 見送り", count: sugStats.declinedCount, color: "#ef4444" },
  ];
  const sugDistBarHtml = sugStats.total === 0
    ? ""
    : '<div style="margin:12px 0">' +
        '<div style="display:flex;height:12px;border-radius:999px;overflow:hidden;background:var(--bg);border:1px solid var(--border)">' +
          sugDistSegments.map((seg) => {
            const pct = sugStats.total > 0 ? Math.round((seg.count / sugStats.total) * 1000) / 10 : 0;
            return seg.count > 0
              ? '<div title="' + esc(seg.label) + ': ' + seg.count + '件 (' + pct + '%)" style="width:' + pct + '%;background:' + seg.color + '"></div>'
              : "";
          }).join("") +
        '</div>' +
        '<div class="row" style="margin-top:6px;gap:12px;font-size:0.8rem">' +
          sugDistSegments.map((seg) => {
            const pct = sugStats.total > 0 ? Math.round((seg.count / sugStats.total) * 1000) / 10 : 0;
            return '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + seg.color + ';margin-right:4px"></span>' + esc(seg.label) + ': <strong>' + seg.count + '</strong> (' + pct + '%)</span>';
          }).join("") +
        '</div>' +
      '</div>';
  const sugTopMaxScore = Math.max(1, ...(sugStats.topRated || []).map((t) => Math.max(0, t.score)));
  const sugTopHtml = !sugStats.topRated || sugStats.topRated.length === 0
    ? '<div class="muted" style="font-size:0.85rem;margin-bottom:12px">高評価ランキングの対象投稿はまだありません</div>'
    : '<div style="margin:12px 0 14px;padding:12px;border:1px solid var(--border);border-radius:8px;background:var(--bg)">' +
        '<div style="font-weight:700;margin-bottom:8px;font-size:0.92rem">🏆 高評価 Top 5</div>' +
        '<div style="display:flex;flex-direction:column;gap:8px">' +
          sugStats.topRated.map((t, idx) => {
            const meta = sugStatusMeta[t.status] || { label: t.status, badge: "ok", color: "#5865f2" };
            const barPct = t.score > 0 ? Math.max(8, Math.min(100, Math.round((t.score / sugTopMaxScore) * 100))) : 0;
            const scoreLabel = (t.score > 0 ? "+" : "") + t.score;
            return '<div style="display:grid;grid-template-columns:36px 1fr 140px;gap:10px;align-items:center">' +
              '<div style="font-weight:700;text-align:center;font-size:0.95rem">' + (idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "#" + (idx + 1)) + '</div>' +
              '<div style="min-width:0">' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                  '<span class="muted" style="font-size:0.78rem">#' + t.number + ' (' + esc(t.guildName) + ')</span>' +
                  '<span class="badge ' + meta.badge + '" style="font-size:0.72rem">' + esc(meta.label) + '</span>' +
                '</div>' +
                '<div style="font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + esc(t.content) + '">' + esc(t.content) + '</div>' +
              '</div>' +
              '<div>' +
                '<div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:3px">' +
                  '<span>👍' + t.upvotes + ' 👎' + t.downvotes + '</span>' +
                  '<strong>' + scoreLabel + '</strong>' +
                '</div>' +
                '<div class="bar-bg"><div class="bar-fill" style="width:' + barPct + '%;background:' + (t.score > 0 ? "var(--accent)" : "#ef4444") + '"></div></div>' +
              '</div>' +
            '</div>';
          }).join("") +
        '</div>' +
      '</div>';
  const sugSummaryHtml =
    '<div class="grid" style="margin-bottom:8px">' +
      '<div class="card" style="margin:0;padding:12px"><div class="kpi-label">総投稿数</div><div class="kpi">' + sugStats.total + '</div><div class="muted" style="font-size:0.78rem">👍 ' + sugStats.totalUpvotes + ' / 👎 ' + sugStats.totalDownvotes + '</div></div>' +
      '<div class="card" style="margin:0;padding:12px"><div class="kpi-label">対応待ち</div><div class="kpi" style="color:' + (sugStats.pendingCount > 0 ? "#f59e0b" : "inherit") + '">' + sugStats.pendingCount + '</div><div class="muted" style="font-size:0.78rem">受付中 ' + sugStats.openCount + ' / 検討中 ' + sugStats.reviewingCount + '</div></div>' +
      '<div class="card" style="margin:0;padding:12px"><div class="kpi-label">採用率（判定済み）</div><div class="kpi" style="color:#22c55e">' + (sugStats.acceptanceRate != null ? sugStats.acceptanceRate + "%" : "-") + '</div><div class="bar-bg" style="margin-top:4px"><div class="bar-fill" style="width:' + sugAccRatePct + '%;background:#22c55e"></div></div><div class="muted" style="font-size:0.76rem;margin-top:3px">判定済み ' + sugStats.decidedCount + '件中 ' + sugStats.acceptedCount + '件採用</div></div>' +
      '<div class="card" style="margin:0;padding:12px"><div class="kpi-label">採用 / 見送り</div><div class="kpi" style="font-size:1.35rem">✅ ' + sugStats.acceptedCount + ' / ❌ ' + sugStats.declinedCount + '</div><div class="muted" style="font-size:0.78rem">全体採用率 ' + sugStats.overallAcceptanceRate + '%</div></div>' +
    '</div>' +
    sugDistBarHtml +
    sugTopHtml;
  const filteredSuggestions = g.suggestions
    .filter((s) => {
      if (sugStatusFilter === "pending") return s.status === "open" || s.status === "reviewing";
      if (sugStatusFilter !== "all") return s.status === sugStatusFilter;
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (sugSortOrder === "score") {
        const sa = (a.upvotes || 0) - (a.downvotes || 0);
        const sb = (b.upvotes || 0) - (b.downvotes || 0);
        if (sb !== sa) return sb - sa;
        if ((b.upvotes || 0) !== (a.upvotes || 0)) return (b.upvotes || 0) - (a.upvotes || 0);
      }
      return b.createdAt - a.createdAt;
    });
  const sugFilterBarHtml =
    '<div class="row" style="margin-bottom:8px;justify-content:space-between;align-items:center">' +
      '<div class="row" style="gap:6px">' +
        [
          { key: "all", label: "すべて (" + sugStats.total + ")" },
          { key: "pending", label: "⏳ 対応待ち (" + sugStats.pendingCount + ")" },
          { key: "open", label: "💡 受付中 (" + sugStats.openCount + ")" },
          { key: "reviewing", label: "🔎 検討中 (" + sugStats.reviewingCount + ")" },
          { key: "accepted", label: "✅ 採用 (" + sugStats.acceptedCount + ")" },
          { key: "declined", label: "❌ 見送り (" + sugStats.declinedCount + ")" },
        ].map((f) => '<button type="button" class="' + (sugStatusFilter === f.key ? "active" : "") + '" onclick="sugStatusFilter=\\'' + f.key + '\\';render()">' + esc(f.label) + '</button>').join("") +
      '</div>' +
      '<select onchange="sugSortOrder=this.value;render()">' +
        '<option value="newest"' + (sugSortOrder === "newest" ? " selected" : "") + '>並び替え: 新着順</option>' +
        '<option value="score"' + (sugSortOrder === "score" ? " selected" : "") + '>並び替え: 高評価順</option>' +
      '</select>' +
    '</div>';
  const sugRows = filteredSuggestions.length === 0
    ? '<tr><td colspan="4" class="muted">' + (g.suggestions.length === 0 ? "意見箱の投稿はありません" : "該当するステータスの投稿はありません") + '</td></tr>'
    : filteredSuggestions.slice(0, 30).map((s) => {
        const meta = sugStatusMeta[s.status] || { label: s.status, badge: "ok" };
        const score = (s.upvotes || 0) - (s.downvotes || 0);
        return '<tr>' +
          '<td style="white-space:nowrap">#' + s.number + '<div class="muted">' + esc(s.guildName) + '</div></td>' +
          '<td>' + esc(s.content) +
            '<div class="muted">' + esc(s.authorName) + ' / 👍' + s.upvotes + ' 👎' + s.downvotes + ' (スコア ' + (score > 0 ? "+" : "") + score + ')</div>' +
            (s.reviewNote ? '<div style="margin-top:4px;font-size:0.8rem">💬 <strong>管理コメント:</strong> ' + esc(s.reviewNote) + '</div>' : '') +
          '</td>' +
          '<td><span class="badge ' + meta.badge + '">' + esc(meta.label) + '</span></td>' +
          '<td>' +
            '<div class="row" style="margin-bottom:6px">' +
              '<select id="sug-st-' + esc(s.id) + '">' +
                '<option value="open"' + (s.status === "open" ? " selected" : "") + '>💡 受付中</option>' +
                '<option value="reviewing"' + (s.status === "reviewing" ? " selected" : "") + '>🔎 検討中</option>' +
                '<option value="accepted"' + (s.status === "accepted" ? " selected" : "") + '>✅ 採用</option>' +
                '<option value="declined"' + (s.status === "declined" ? " selected" : "") + '>❌ 見送り</option>' +
              '</select>' +
              '<label style="font-size:0.78rem"><input id="sug-notify-' + esc(s.id) + '" type="checkbox" checked /> Discord通知</label>' +
              '<button onclick="submitSuggestionReview(\\'' + esc(s.id) + '\\')">💾 反映</button>' +
            '</div>' +
            '<input id="sug-note-' + esc(s.id) + '" value="' + esc(s.reviewNote || "") + '" placeholder="採用・見送り理由や返信コメント（任意）" style="width:100%;min-width:220px" />' +
          '</td>' +
        '</tr>';
      }).join("");
  const qRows = g.quotes.length === 0
    ? '<tr><td colspan="4" class="muted">名言クリップはありません</td></tr>'
    : g.quotes.slice(0, 30).map((q) => '<tr><td>' + esc(q.authorName) + '<div class="muted">' + esc(q.guildName) + '</div></td><td>' + esc(q.content) + '</td><td>⭐' + q.stars + '</td><td><button class="danger" onclick="removeQuote(\\'' + esc(q.scopeId) + '\\',\\'' + esc(q.id) + '\\')">削除</button></td></tr>').join("");
  const evRows = g.events.length === 0
    ? '<tr><td colspan="5" class="muted">登録イベントなし</td></tr>'
    : g.events.map((e) => {
        const mainRow =
          '<tr>' +
            '<td><strong>' + esc(e.title) + '</strong>' + (e.description ? '<div class="muted">' + esc(e.description.slice(0, 80)) + '</div>' : '') + '</td>' +
            '<td>' + esc(e.guildName) + '<div class="muted">' + esc(getChannelLabel(e.channelId)) + '</div></td>' +
            '<td style="white-space:nowrap">' + new Date(e.startsAt).toLocaleString() + '</td>' +
            '<td>🟢 ' + e.goingCount + (e.capacity ? '/' + e.capacity : '') + ' / 🟡 ' + (e.maybeCount || 0) + ' / 🔴 ' + (e.declinedCount || 0) + ' ' + (e.closed ? '<span class="badge open">締切</span>' : '<span class="badge ok">募集中</span>') + '</td>' +
            '<td><div class="row">' +
              '<button type="button" class="' + (expandedEventId === e.id ? 'active' : '') + '" onclick="expandedEventId=expandedEventId===\\'' + esc(e.id) + '\\'?\\'\\':\\'' + esc(e.id) + '\\';render()">👥 詳細・告知</button>' +
              '<button onclick="toggleEventClosed(\\'' + esc(e.id) + '\\',' + (!e.closed) + ')">' + (e.closed ? "🔓 再開" : "🔒 締切") + '</button>' +
              '<button class="danger" onclick="removeEventDirect(\\'' + esc(e.id) + '\\')">削除</button>' +
            '</div></td>' +
          '</tr>';
        if (expandedEventId !== e.id) return mainRow;
        const r = e.rsvps || { joined: [], maybe: [], declined: [] };
        const fmtList = (arr) => arr.length === 0 ? '<span class="muted">なし</span>' : arr.map((u) => '<span class="badge">' + esc(u.name) + '</span>').join(" ");
        const detailRow =
          '<tr style="background:var(--card2)"><td colspan="5">' +
            '<div class="grid" style="margin-bottom:8px">' +
              '<div class="card" style="margin-bottom:0"><strong>🟢 参加 (' + r.joined.length + '人)</strong><div class="row" style="margin-top:6px">' + fmtList(r.joined) + '</div></div>' +
              '<div class="card" style="margin-bottom:0"><strong>🟡 保留 (' + r.maybe.length + '人)</strong><div class="row" style="margin-top:6px">' + fmtList(r.maybe) + '</div></div>' +
              '<div class="card" style="margin-bottom:0"><strong>🔴 不参加 (' + r.declined.length + '人)</strong><div class="row" style="margin-top:6px">' + fmtList(r.declined) + '</div></div>' +
            '</div>' +
            '<div class="row">' +
              '<input id="ev-rem-msg" style="flex:1;min-width:220px" placeholder="告知・連絡メッセージ (空欄=標準リマインド文)" />' +
              '<label><input id="ev-rem-join" type="checkbox" checked /> 参加者をメンション</label>' +
              '<label><input id="ev-rem-maybe" type="checkbox" /> 保留者もメンション</label>' +
              '<button type="button" onclick="sendEventRemindDirect(\\'' + esc(e.id) + '\\')">📣 告知を送信</button>' +
            '</div>' +
          '</td></tr>';
        return mainRow + detailRow;
      }).join("");
  const bdCalRaw = g.birthdayCalendar || {
    currentMonth: new Date().getMonth() + 1,
    currentDay: new Date().getDate(),
    nextMonth: ((new Date().getMonth() + 1) % 12) + 1,
    totalCount: g.birthdays.length,
    thisMonthCount: 0,
    nextMonthCount: 0,
    months: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      isCurrentMonth: i + 1 === new Date().getMonth() + 1,
      isNextMonth: i + 1 === ((new Date().getMonth() + 1) % 12) + 1,
      count: 0,
      entries: [],
    })),
    upcoming: [],
  };
  const bdCalMonths = (bdCalRaw.months || []).map((m) => {
    const entries = (m.entries || []).filter(
      (e) => bdCalendarGuildFilter === "all" || e.guildId === bdCalendarGuildFilter,
    );
    return { ...m, entries, count: entries.length };
  });
  const bdCalThisMonth = bdCalMonths.find((m) => m.isCurrentMonth)?.count || 0;
  const bdCalNextMonth = bdCalMonths.find((m) => m.isNextMonth)?.count || 0;
  const bdCalTotal = bdCalMonths.reduce((sum, m) => sum + m.count, 0);
  const bdCalUpcoming = (bdCalRaw.upcoming || [])
    .filter((e) => bdCalendarGuildFilter === "all" || e.guildId === bdCalendarGuildFilter)
    .slice(0, 5);
  const bdCalGuildOpts = '<option value="all"' + (bdCalendarGuildFilter === "all" ? " selected" : "") + '>全サーバー</option>' +
    g.guilds.map((x) => '<option value="' + esc(x.guildId) + '"' + (bdCalendarGuildFilter === x.guildId ? " selected" : "") + '>' + esc(x.guildName) + '</option>').join("");
  const bdCalUpcomingHtml = bdCalUpcoming.length === 0
    ? '<span class="muted">予定なし</span>'
    : bdCalUpcoming.map((e) =>
        '<span class="badge ' + (e.isToday ? "open" : "ok") + '" title="' + esc(e.guildName) + (e.note ? " / " + esc(e.note) : "") + '">' +
          (e.isToday ? "🎂 今日! " : e.month + "/" + e.day + " (あと" + e.daysUntil + "日) ") +
          esc(e.userName) +
        '</span>'
      ).join(" ");
  const bdCalCardsHtml = bdCalMonths.map((m) => {
    const borderColor = m.isCurrentMonth
      ? "var(--accent)"
      : m.isNextMonth
        ? "#f59e0b"
        : "var(--border)";
    const headerBadge = m.isCurrentMonth
      ? '<span class="badge ok" style="font-size:0.7rem">今月</span>'
      : m.isNextMonth
        ? '<span class="badge warn" style="font-size:0.7rem">来月</span>'
        : "";
    const bodyHtml = m.entries.length === 0
      ? '<div class="muted" style="font-size:0.78rem;padding:6px 0">予定なし</div>'
      : '<div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">' +
          m.entries.map((e) =>
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:0.82rem;padding:3px 6px;border-radius:6px;background:' + (e.isToday ? "rgba(88,101,242,0.18)" : "var(--card)") + '" title="' + esc(e.guildName) + (e.note ? " / 📝 " + esc(e.note) : "") + '">' +
              '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                '<strong>' + e.day + '日</strong> ' + esc(e.userName) +
                (e.repeat === "once" ? ' <span title="1回きり">1️⃣</span>' : '') +
              '</span>' +
              (e.isToday
                ? '<span class="badge open" style="font-size:0.68rem;flex-shrink:0">🎂 今日</span>'
                : '<span class="muted" style="font-size:0.72rem;flex-shrink:0">' + esc(e.guildName.slice(0, 8)) + '</span>') +
            '</div>'
          ).join("") +
        '</div>';
    return '<div style="background:var(--bg);border:' + (m.isCurrentMonth || m.isNextMonth ? "2px" : "1px") + ' solid ' + borderColor + ';border-radius:10px;padding:10px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
        '<div style="display:flex;align-items:center;gap:6px"><strong>' + m.month + '月</strong>' + headerBadge + '</div>' +
        '<span class="muted" style="font-size:0.78rem">' + m.count + '件</span>' +
      '</div>' +
      bodyHtml +
    '</div>';
  }).join("");
  const bdCalendarSectionHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">' +
        '<h2 style="margin:0">🗓️ 誕生日 12ヶ月カレンダー (' + bdCalTotal + '件)</h2>' +
        '<select onchange="bdCalendarGuildFilter=this.value;render()">' + bdCalGuildOpts + '</select>' +
      '</div>' +
      '<div class="grid" style="margin-bottom:10px">' +
        '<div class="card" style="margin:0;padding:10px"><div class="kpi-label">🎉 今月 (' + bdCalRaw.currentMonth + '月)</div><div class="kpi" style="color:var(--accent)">' + bdCalThisMonth + '件</div></div>' +
        '<div class="card" style="margin:0;padding:10px"><div class="kpi-label">📅 来月 (' + bdCalRaw.nextMonth + '月)</div><div class="kpi" style="color:#f59e0b">' + bdCalNextMonth + '件</div></div>' +
        '<div class="card" style="margin:0;padding:10px;grid-column:span 2"><div class="kpi-label">🔜 直近のお祝い予定</div><div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">' + bdCalUpcomingHtml + '</div></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px">' + bdCalCardsHtml + '</div>' +
    '</div>';
  const bdRows = g.birthdays.length === 0
    ? '<tr><td colspan="6" class="muted">登録なし</td></tr>'
    : g.birthdays.map((b) => '<tr>' +
        '<td>' + esc(b.userName) + ' <span class="muted">(' + esc(b.userId) + ')</span></td>' +
        '<td>' + b.month + '月' + b.day + '日</td>' +
        '<td><button type="button" style="padding:2px 8px;font-size:0.76rem" title="クリックで毎年 ↔ 1回きりを切替" onclick="toggleBirthdayRepeatDirect(\\'' + esc(b.guildId) + '\\',\\'' + esc(b.userId) + '\\',\\'' + esc(b.repeat || "yearly") + '\\')">' + (b.repeat === "once" ? '1️⃣ 1回きり' : '🔁 毎年') + '</button></td>' +
        '<td class="muted">' + (b.note ? esc(b.note) : '-') + '</td>' +
        '<td class="muted">' + esc(b.guildName) + '</td>' +
        '<td><div class="row">' +
          '<button type="button" onclick="editBirthdayNoteDirect(\\'' + esc(b.guildId) + '\\',\\'' + esc(b.userId) + '\\',\\'' + esc(b.note || "") + '\\')">✏️ メモ</button>' +
          '<button class="danger" onclick="removeBirthdayDirect(\\'' + esc(b.guildId) + '\\',\\'' + esc(b.userId) + '\\')">削除</button>' +
        '</div></td>' +
      '</tr>').join("");
  const bdCfgList = g.birthdayConfigs || [];
  const bdCfgSummary = bdCfgList.length === 0
    ? '<span class="muted">自動お祝い設定: なし（下のフォームから設定可能）</span>'
    : bdCfgList.map((c) => '<span class="badge ok">' + esc(c.guildName) + ': ' + esc(getChannelLabel(c.channelId)) + ' / 毎日 ' + c.hour + ':00' + (c.mentionRoleId ? ' / ' + esc(getRoleLabel(c.mentionRoleId)) : '') + '</span>').join(" ");
  const recapList = g.recapConfigs || [];
  const recapSummary = recapList.length === 0
    ? '<span class="muted">設定済みサーバーなし</span>'
    : recapList.map((c) => '<span class="badge ok">' + esc(c.guildName) + ': ' + esc(getChannelLabel(c.channelId)) + ' / 毎月1日 ' + c.hour + ':00</span>').join(" ");
  const recapPreviewHtml = !recapPreview
    ? ""
    : (() => {
        const d = recapPreview.data || {
          totalRequests: 0,
          topFeatures: [],
          topUsers: [],
          monthlyQuoteCount: 0,
          topQuotes: [],
          quotesAreAllTimeFallback: false,
        };
        const medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
        const featList = d.topFeatures.length === 0
          ? '<div class="muted">利用記録なし</div>'
          : d.topFeatures.map((f, i) => '<div>' + (medals[i] || "•") + ' <strong>' + esc(f.name) + '</strong> — ' + f.requests + '回</div>').join("");
        const userList = d.topUsers.length === 0
          ? '<div class="muted">記録なし</div>'
          : d.topUsers.map((u, i) => '<div>' + (medals[i] || "•") + ' <strong>' + esc(u.name) + '</strong> — ' + u.requests + '回</div>').join("");
        const quoteList = d.topQuotes.length === 0
          ? '<div class="muted">名言クリップなし</div>'
          : d.topQuotes.map((q) => '<div>⭐<strong>' + q.stars + '</strong> 「' + esc(String(q.content || "").slice(0, 70)) + '」 — <em>' + esc(q.authorName) + '</em></div>').join("");
        const editorialPreview = recapCustomEditorial.trim() || recapPreview.defaultEditorial || "";
        return '<div class="embed-preview" style="border-left-color:#f59e0b;margin-top:8px">' +
          '<div class="embed-preview-title">📰 ' + esc(recapPreview.guildName) + ' 月間ハイライト新聞（' + esc(recapPreview.monthLabel) + '）</div>' +
          '<div class="embed-preview-desc" style="white-space:pre-wrap;margin-bottom:8px">' + esc(editorialPreview) + '</div>' +
          '<div class="grid-2" style="gap:8px;font-size:0.82rem;margin-bottom:8px">' +
            '<div><strong>🎮 人気コマンド・ゲーム Top 5</strong>' + featList + '</div>' +
            '<div><strong>🌟 アクティブメンバー Top 5</strong>' + userList + '</div>' +
          '</div>' +
          '<div style="font-size:0.82rem;margin-bottom:6px"><strong>' + (d.quotesAreAllTimeFallback ? "⭐ 殿堂入り名言（通算）" : "⭐ 今月のベスト名言") + '</strong>' + quoteList + '</div>' +
          '<div class="embed-preview-footer">総利用回数: ' + d.totalRequests + '回 ｜ 今月の名言クリップ: ' + d.monthlyQuoteCount + '件</div>' +
        '</div>';
      })();
  const activeTempVcs = g.activeTempVcs || [];
  const tempVcEmptyCount = activeTempVcs.filter((v) => v.isEmpty || !v.exists).length;
  const tempVcHumanTotal = activeTempVcs.reduce((sum, v) => sum + (v.humanCount || 0), 0);
  const formatTempVcAge = (ts) => {
    if (!ts) return "-";
    const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (mins < 60) return mins + "分前";
    const hrs = Math.floor(mins / 60);
    return hrs + "時間" + (mins % 60) + "分前";
  };
  const tempVcRows = activeTempVcs.length === 0
    ? '<tr><td colspan="6" class="muted">現在稼働中の一時 VC はありません</td></tr>'
    : activeTempVcs.map((v) => {
        const statusBadge = !v.exists
          ? '<span class="badge open">消滅済み</span>'
          : v.isEmpty
            ? '<span class="badge warn">⚪ 空室</span>'
            : '<span class="badge ok">🟢 通話中</span>';
        const capText = v.userLimit ? ' / 上限 ' + v.userLimit : '';
        const botText = v.botCount > 0 ? ' (+Bot ' + v.botCount + ')' : '';
        return '<tr>' +
          '<td><strong>🔊 ' + esc(v.channelName) + '</strong><div class="muted" style="font-size:0.74rem"><code>' + esc(v.channelId) + '</code></div></td>' +
          '<td class="muted">' + esc(v.guildName) + '</td>' +
          '<td>' + (v.ownerName ? esc(v.ownerName) : '<span class="muted">不明</span>') + (v.ownerId ? '<div class="muted" style="font-size:0.74rem">' + esc(v.ownerId) + '</div>' : '') + '</td>' +
          '<td>' + statusBadge + ' <strong>' + v.humanCount + '人</strong>' + capText + botText + '</td>' +
          '<td class="muted">' + esc(formatTempVcAge(v.createdAt)) + '</td>' +
          '<td><button type="button" class="danger" onclick="deleteTempVcDirect(\\'' + esc(v.channelId) + '\\',\\'' + esc(v.channelName) + '\\')">🗑️ 削除</button></td>' +
        '</tr>';
      }).join("");
  const activeTempVcCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
        '<h2 style="margin:0">🔊 稼働中 TempVC 一覧＆クリーンアップ (' + activeTempVcs.length + '件 / 参加 ' + tempVcHumanTotal + '人 / 空室 ' + tempVcEmptyCount + '件)</h2>' +
        '<button type="button" onclick="cleanupEmptyTempVcsDirect()"' + (activeTempVcs.length === 0 ? ' disabled' : '') + '>🧹 空室・放置を一括クリーンアップ' + (tempVcEmptyCount > 0 ? ' (' + tempVcEmptyCount + '件)' : '') + '</button>' +
      '</div>' +
      '<table><thead><tr><th>チャンネル</th><th>サーバー</th><th>作成者</th><th>状況・人数</th><th>作成経過</th><th>操作</th></tr></thead><tbody>' + tempVcRows + '</tbody></table>' +
    '</div>';
  const trainList = g.trainAlerts || [];
  const trainRows = trainList.length === 0
    ? '<tr><td colspan="5" class="muted">登録されている電車遅延アラートはありません</td></tr>'
    : trainList.map((t) => '<tr>' +
        '<td><strong>' + esc(t.lineName) + '</strong>' + (t.wasDelayed ? ' <span class="badge open">遅延中</span>' : '') + '</td>' +
        '<td class="muted">' + esc(getChannelLabel(t.channelId)) + '</td>' +
        '<td><button type="button" style="padding:2px 8px;font-size:0.76rem" title="クリックで終日 ↔ 朝6-10時を切替" onclick="toggleTrainCommuteDirect(\\'' + esc(t.id) + '\\',' + Boolean(t.commuteOnly) + ')">' + (t.commuteOnly ? '🌅 朝6〜10時' : '🌐 終日') + '</button></td>' +
        '<td class="muted">' + (t.mentionRoleId ? esc(getRoleLabel(t.mentionRoleId)) : '-') + '</td>' +
        '<td><button type="button" class="danger" onclick="removeTrainAlertDirect(\\'' + esc(t.id) + '\\')">削除</button></td>' +
      '</tr>').join("");
  const cdRows = g.countdowns.length === 0
    ? '<tr><td colspan="5" class="muted">登録なし</td></tr>'
    : g.countdowns.map((c) => '<tr><td>' + esc(c.title) + '</td><td>' + esc(c.targetDate) + '</td><td class="muted">' + esc(c.notifyMode === "daily" ? "毎日" : "節目のみ") + ' (' + (c.hour ?? 8) + '時)</td><td class="muted">' + esc(getChannelLabel(c.channelId)) + '</td><td><button class="danger" onclick="removeCountdownDirect(\\'' + esc(c.id) + '\\')">削除</button></td></tr>').join("");
  const allPolls = g.schedulePolls || [];
  const openPollCount = allPolls.filter((p) => !p.closed).length;
  const shownPolls = schedulePollOnlyOpen ? allPolls.filter((p) => !p.closed) : allPolls;
  const pollCardsHtml = shownPolls.length === 0
    ? '<div class="muted">' + (allPolls.length === 0 ? '登録されている日程調整投票はありません（Discord で /schedule を実行すると表示されます）' : '進行中の日程調整投票はありません') + '</div>'
    : shownPolls.map((p) => {
        const bestText = p.bestCandidates && p.bestCandidates.length > 0
          ? '<span class="badge ok">🏆 最多候補: ' + esc(p.bestCandidates.join(" / ")) + '</span>'
          : '<span class="badge">回答待ち</span>';
        const candRows = (p.candidates || []).map((c) => {
          const mark = c.isAllOk ? ' 🌟全員OK' : (c.isBest ? ' 🏆最多' : '');
          const okHint = c.okUsers.length > 0 ? ' <span class="muted">(' + esc(c.okUsers.join(", ")) + ')</span>' : '';
          const maybeHint = c.maybeUsers.length > 0 ? ' <span class="muted">(' + esc(c.maybeUsers.join(", ")) + ')</span>' : '';
          const ngHint = c.ngUsers.length > 0 ? ' <span class="muted">(' + esc(c.ngUsers.join(", ")) + ')</span>' : '';
          return '<tr' + (c.isBest ? ' style="background:rgba(63,185,80,0.08)"' : '') + '>' +
            '<td><strong>' + esc(c.label) + '</strong>' + mark + '</td>' +
            '<td>🟢 ' + c.okCount + okHint + '</td>' +
            '<td>🟡 ' + c.maybeCount + maybeHint + '</td>' +
            '<td>🔴 ' + c.ngCount + ngHint + '</td>' +
            '<td class="muted">' + c.score + '</td>' +
          '</tr>';
        }).join("");
        return '<div style="background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">' +
          '<div class="row" style="justify-content:space-between;margin-bottom:6px">' +
            '<div class="row">' +
              '<span class="badge ' + (p.closed ? 'open' : 'ok') + '">' + (p.closed ? '🔒 締切' : '🟢 受付中') + '</span>' +
              '<strong>' + esc(p.title) + '</strong>' +
              bestText +
            '</div>' +
            '<div class="row">' +
              '<span class="muted">回答: ' + p.respondentCount + '人 / ' + esc(getChannelLabel(p.channelId)) + '</span>' +
              '<button type="button" onclick="toggleSchedulePollCloseDirect(\\'' + esc(p.id) + '\\')">' + (p.closed ? '再開' : '締切') + '</button>' +
              '<button type="button" class="danger" onclick="removeSchedulePollDirect(\\'' + esc(p.id) + '\\')">削除</button>' +
            '</div>' +
          '</div>' +
          (p.note ? '<div class="muted" style="margin-bottom:6px;font-size:0.82rem">📝 ' + esc(p.note) + '</div>' : '') +
          '<table><thead><tr><th>候補日</th><th>○ 参加可</th><th>△ 調整可</th><th>× 不可</th><th>スコア</th></tr></thead><tbody>' + candRows + '</tbody></table>' +
        '</div>';
      }).join("");

  const guildOpts = g.guilds.map((x) => '<option value="' + esc(x.guildId) + '">' + esc(x.guildName) + '</option>').join("");
  const rpChPicker = buildChannelPicker("rp-ch", "投稿先チャンネル", rolePanelDraft.channelId).replace(
    'id="rp-ch"',
    'id="rp-ch" onchange="onRolePanelChannelChange(this.value)"',
  );
  const rpGuildId = (state.overview?.textChannels || []).find((c) => c.id === rolePanelDraft.channelId)?.guildId || "";
  const rpRoles = (state.overview?.roles || []).filter((r) => !rpGuildId || r.guildId === rpGuildId);
  const rpRolePicker =
    rpRoles.length > 0
      ? '<select id="rp-role-select" style="min-width:200px"><option value="">ロールを選択...</option>' +
          rpRoles.map((r) => '<option value="' + esc(r.id) + '">' + (rpGuildId ? "" : esc(r.guildName) + " / ") + '@' + esc(r.name) + '</option>').join("") +
        '</select>'
      : '<input id="rp-role-select" placeholder="ロールID" style="min-width:170px" />';
  const rpItemChips = rolePanelDraft.items.length === 0
    ? '<span class="muted">ロールを 1〜5 個追加してください</span>'
    : rolePanelDraft.items.map((x) =>
        '<span class="row" style="gap:4px;background:var(--card2);border:1px solid var(--border);border-radius:6px;padding:3px 8px">' +
          '<span>🎭 ' + esc(x.label) + ' <span class="muted">(@' + esc(x.name) + ')</span></span>' +
          '<button type="button" class="danger" style="padding:1px 6px;font-size:0.72rem" onclick="removeRolePanelItem(\\'' + esc(x.id) + '\\')">×</button>' +
        '</span>'
      ).join("");
  const rpPreviewButtons = rolePanelDraft.items.map((x) =>
    '<span style="display:inline-block;padding:4px 10px;border-radius:5px;background:#4e5058;color:#fff;font-size:0.78rem;font-weight:600">' + esc(x.label) + '</span>'
  ).join(" ");
  const voiceList = state.overview?.voiceChannels || [];
  const tvcLobbyPicker =
    voiceList.length > 0
      ? '<select id="tvc-lobby" style="min-width:210px"><option value="">ロビーVCを選択...</option>' +
          voiceList.map((v) => '<option value="' + esc(v.id) + '">' + esc(v.guildName) + ' / 🔊 ' + esc(v.name) + '</option>').join("") +
        '</select>'
      : '<input id="tvc-lobby" placeholder="ロビーボイスチャンネルID" style="min-width:190px" />';
  const rpPreviewHtml =
    '<div class="embed-preview" style="border-left-color:#5865f2">' +
      '<div class="embed-preview-title">🎭 ' + esc(rolePanelDraft.title || "ロールパネルタイトル") + '</div>' +
      '<div class="embed-preview-desc">' + esc(rolePanelDraft.description || "下のボタンを押すとロールを付け外しできます（もう一度押すと解除）。") + '</div>' +
      (rolePanelDraft.items.length > 0
        ? '<div style="margin-top:8px;font-size:0.82rem"><strong>対象ロール</strong><br/>' + rolePanelDraft.items.map((x) => '• @' + esc(x.name)).join('<br/>') + '</div>' +
          '<div class="row" style="margin-top:8px">' + rpPreviewButtons + '</div>'
        : '') +
    '</div>';
  const vpChPicker = buildChannelPicker("vp-ch", "投稿先チャンネル", verifyPanelDraft.channelId).replace(
    'id="vp-ch"',
    'id="vp-ch" onchange="onVerifyPanelChannelChange(this.value)"',
  );
  const vpGuildId = (state.overview?.textChannels || []).find((c) => c.id === verifyPanelDraft.channelId)?.guildId || "";
  const vpRoles = (state.overview?.roles || []).filter((r) => !vpGuildId || r.guildId === vpGuildId);
  const vpRolePicker =
    vpRoles.length > 0
      ? '<select id="vp-role" style="min-width:200px" onchange="verifyPanelDraft.roleId=this.value;render()"><option value="">認証ロールを選択...</option>' +
          vpRoles.map((r) => '<option value="' + esc(r.id) + '"' + (r.id === verifyPanelDraft.roleId ? " selected" : "") + '>' + (vpGuildId ? "" : esc(r.guildName) + " / ") + '@' + esc(r.name) + '</option>').join("") +
        '</select>'
      : '<input id="vp-role" value="' + esc(verifyPanelDraft.roleId) + '" placeholder="認証ロールID" style="min-width:170px" oninput="verifyPanelDraft.roleId=this.value" />';
  const vpSelectedRoleName = vpRoles.find((r) => r.id === verifyPanelDraft.roleId)?.name || verifyPanelDraft.roleId || "認証ロール未選択";
  const vpPreviewHtml =
    '<div class="embed-preview" style="border-left-color:#34a853">' +
      '<div class="embed-preview-title">⚖️ ' + esc(verifyPanelDraft.title || "ルール同意・メンバー認証") + '</div>' +
      '<div class="embed-preview-desc" style="white-space:pre-wrap">' + esc(verifyPanelDraft.description || "上記のサーバールールを確認し、同意いただける方は下のボタンを押してください。\\n認証が完了するとサーバー内のチャンネルへアクセスできるようになります。") + '</div>' +
      '<div style="margin-top:8px;font-size:0.82rem"><strong>✅ 付与される認証ロール</strong><br/>@' + esc(vpSelectedRoleName) + (verifyPanelDraft.challenge ? '（かんたん計算クイズ認証付き）' : '') + '</div>' +
      '<div class="row" style="margin-top:8px"><span style="display:inline-block;padding:5px 12px;border-radius:5px;background:#248046;color:#fff;font-size:0.78rem;font-weight:600">✅ ルールに同意して参加する</span></div>' +
    '</div>';
  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🛡️ サーバー別機能 ON/OFF マトリクス（有効 ' + enabledSlots + '/' + totalSlots + '・' + coveragePct + '%）</h2>' +
        '<div class="row">' +
          '<button class="' + (matrixOnlyIncomplete ? "active" : "") + '" onclick="matrixOnlyIncomplete=!matrixOnlyIncomplete;render()">⚠️ 未設定ありのみ</button>' +
          '<button onclick="bulkToggleMatrixFeature(\\'guard\\',true)">全 Guard ON</button>' +
          '<button onclick="bulkToggleMatrixFeature(\\'automod\\',true)">全 AutoMod ON</button>' +
        '</div>' +
      '</div>' +
      '<table><thead><tr><th>サーバー</th><th>充足</th><th>Guard</th><th>AutoMod</th><th>Audit</th><th>Welcome</th><th>Ticket</th><th>TempVC</th></tr></thead><tbody>' + gRows + '</tbody></table>' +
      pendingMatrixBar +
    '</div>' +
    '<div class="card"><h2>📦 サーバー設定エクスポート／インポート（別サーバーへ複製）</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<strong>書き出し:</strong><select id="gexp-guild">' + guildOpts + '</select>' +
        '<button type="button" onclick="exportGuildConfigDirect()">📥 JSON エクスポート</button>' +
      '</div>' +
      '<div class="row">' +
        '<strong>複製先:</strong><select id="gimp-guild">' + guildOpts + '</select>' +
        '<span class="muted">記憶メモ移行先 (任意):</span>' + buildChannelPicker("gimp-mem-ch", "元チャンネルそのまま") +
        '<button type="button" onclick="document.getElementById(\\'gimp-file\\').click()">📤 JSON を選択してインポート</button>' +
        '<input id="gimp-file" type="file" accept=".json,application/json" style="display:none" onchange="importGuildConfigFile(this)" />' +
      '</div>' +
      '<div class="muted" style="margin-top:6px;font-size:0.78rem">対象: 管理者ガード・AutoMod・Welcome・誕生日＆お祝い設定・ランク報酬・チャンネル記憶メモ</div>' +
    '</div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🤖 AutoMod 直接編集</h2>' +
        '<div class="row" style="margin-bottom:8px"><select id="am-guild">' + guildOpts + '</select><label><input id="am-inv" type="checkbox" checked /> 招待URL拒否</label><label><input id="am-spam" type="checkbox" checked /> 連投検知</label><label><input id="am-del" type="checkbox" checked /> 自動削除</label></div>' +
        '<div class="row"><span class="muted">連投:</span><input id="am-max" type="number" min="3" max="20" value="5" style="width:64px" /><span class="muted">回 /</span><input id="am-win" type="number" min="3" max="60" value="8" style="width:64px" /><span class="muted">秒</span><button onclick="saveAutoModDirect(true)">💾 有効化/保存</button><button class="danger" onclick="saveAutoModDirect(false)">OFF</button></div>' +
      '</div>' +
      '<div class="card"><h2>👋 ウェルカム設定 直接編集＆プレビュー</h2>' +
        '<div class="row" style="margin-bottom:8px"><select id="wel-guild" onchange="loadWelcomeFormForGuild()">' + guildOpts + '</select>' + buildChannelPicker("wel-ch", "通知チャンネル") + '</div>' +
        '<div class="row" style="margin-bottom:6px"><input id="wel-join" style="flex:1" placeholder="参加メッセージ ({user} {server} {memberCount})" oninput="updateWelcomePreview()" /></div>' +
        '<div class="row" style="margin-bottom:8px"><input id="wel-leave" style="flex:1" placeholder="退出メッセージ (任意)" oninput="updateWelcomePreview()" /><label><input id="wel-send-leave" type="checkbox" onchange="updateWelcomePreview()" /> 退出通知</label><button onclick="saveWelcomeDirect(true)">💾 保存</button><button type="button" onclick="testWelcomeDirect()">🧪 テスト送信</button><button class="danger" onclick="saveWelcomeDirect(false)">OFF</button></div>' +
        '<div id="wel-preview-box">' +
          '<div class="embed-preview" style="border-left-color:#34a853">' +
            '<div class="embed-preview-title">👋 ようこそ、サンプルユーザー さん！</div>' +
            '<div class="embed-preview-desc" style="white-space:pre-wrap">ようこそ @サンプルユーザー さん！**' + esc(g.guilds[0]?.guildName || "このサーバー") + '** へ参加ありがとうございます！🎉\\nまずはルールやロール取得チャンネルをチェックしてね（現在 **42 人目** のメンバーです）。</div>' +
            '<div class="embed-preview-footer">' + esc(g.guilds[0]?.guildName || "このサーバー") + '｜メンバー #42</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🎫 チケット (/ticket) 直接編集</h2>' +
        '<div class="row" style="margin-bottom:8px"><select id="tk-guild" onchange="loadTicketFormForGuild()">' + guildOpts + '</select>' + buildRolePicker("tk-role") + '</div>' +
        '<div class="row">' + buildChannelPicker("tk-log-ch", "ログチャンネル (任意)") + '<button onclick="saveTicketDirect(true)">💾 保存</button><button class="danger" onclick="saveTicketDirect(false)">OFF</button></div>' +
      '</div>' +
      '<div class="card"><h2>🔊 TempVC (/tempvc) 直接編集</h2>' +
        '<div class="row" style="margin-bottom:8px"><select id="tvc-guild" onchange="loadTempVcFormForGuild()">' + guildOpts + '</select>' + tvcLobbyPicker + '</div>' +
        '<div class="row"><input id="tvc-tpl" value="🔊 {user} の部屋" placeholder="VC名テンプレート ({user})" style="flex:1;min-width:160px" /><input id="tvc-limit" type="number" min="0" max="99" placeholder="上限 (0=無制限)" style="width:120px" /><button onclick="saveTempVcDirect(true)">💾 保存</button><button class="danger" onclick="saveTempVcDirect(false)">OFF</button></div>' +
      '</div>' +
    '</div>' +
    activeTempVcCardHtml +
    '<div class="grid-2">' +
      '<div class="card"><h2>⭐ 名言クリップしきい値 (/quote config)</h2>' +
        '<div class="row" style="margin-bottom:8px">' +
          '<select id="qc-guild" onchange="loadQuoteConfigForGuild()">' + guildOpts + '</select>' +
          '<span class="muted">⭐ 必要数:</span>' +
          '<input id="qc-threshold" type="number" min="1" max="20" value="' + (g.guilds[0]?.quoteThreshold ?? 2) + '" style="width:72px" />' +
          '<button type="button" onclick="saveQuoteConfigDirect()">💾 保存</button>' +
        '</div>' +
        '<div class="muted" style="font-size:0.8rem">' + g.guilds.map((x) => esc(x.guildName) + ': ⭐' + (x.quoteThreshold ?? 2)).join(" / ") + '</div>' +
      '</div>' +
      '<div class="card"><h2>📰 月間ハイライト新聞 (/recap)</h2>' +
        '<div class="row" style="margin-bottom:6px">' + recapSummary + '</div>' +
        '<div class="row" style="margin-bottom:8px">' +
          '<select id="rc-guild" onchange="loadRecapConfigForGuild()">' + guildOpts + '</select>' +
          buildChannelPicker("rc-ch", "配信チャンネル") +
          '<input id="rc-hour" type="number" min="0" max="23" value="9" style="width:68px" title="毎月1日の配信時刻 (0〜23時)" />' +
          '<button type="button" onclick="saveRecapConfigDirect(true)">💾 保存</button>' +
          '<button type="button" class="danger" onclick="saveRecapConfigDirect(false)">OFF</button>' +
        '</div>' +
        '<div style="padding-top:8px;border-top:1px solid var(--border)">' +
          '<div class="row" style="margin-bottom:6px;flex-wrap:wrap">' +
            '<strong style="font-size:0.84rem">👁️ プレビュー＆手動発行:</strong>' +
            '<input id="rc-month" type="month" value="' + esc(recapPreviewMonth) + '" onchange="recapPreviewMonth=this.value" />' +
            '<button type="button" onclick="loadRecapPreviewDirect()">👁️ プレビュー読込</button>' +
            '<label style="font-size:0.78rem"><input type="checkbox" ' + (recapUseAi ? "checked" : "") + ' onchange="recapUseAi=this.checked" /> 🤖 AIコラム生成</label>' +
            '<button type="button" onclick="publishRecapDirect()">📰 今すぐ発行</button>' +
          '</div>' +
          '<input id="rc-editorial" value="' + esc(recapCustomEditorial) + '" placeholder="見出し・編集後記を手動指定（任意・空なら自動生成／定型文）" style="width:100%;font-size:0.82rem" oninput="recapCustomEditorial=this.value" />' +
          recapPreviewHtml +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>🚃 電車遅延アラート (/train) 直接編集 (' + trainList.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("tr-ch", "通知チャンネル") +
        '<input id="tr-line" placeholder="路線名 (例: 山手線 / 中央線)" style="min-width:190px" />' +
        '<select id="tr-commute"><option value="all">🌐 終日通知</option><option value="commute">🌅 朝6〜10時のみ</option></select>' +
        buildRolePicker("tr-role") +
        '<button type="button" onclick="addTrainAlertDirect()">＋ 路線追加</button>' +
      '</div>' +
      '<table><thead><tr><th>路線名</th><th>通知チャンネル</th><th>時間帯 (クリックで切替)</th><th>ロール</th><th>操作</th></tr></thead><tbody>' + trainRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🎭 ロールパネル（ボタン式ロール付与）ビルダー</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        rpChPicker +
        '<input id="rp-title" value="' + esc(rolePanelDraft.title) + '" placeholder="パネルタイトル (例: 役割ロール選択)" style="flex:1;min-width:200px" oninput="rolePanelDraft.title=this.value" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="rp-desc" value="' + esc(rolePanelDraft.description) + '" placeholder="説明文 (任意・空=既定メッセージ)" style="flex:1;min-width:240px" oninput="rolePanelDraft.description=this.value" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        rpRolePicker +
        '<input id="rp-label" placeholder="ボタン表示名 (任意・空=ロール名)" style="min-width:190px" />' +
        '<button type="button" onclick="addRolePanelItem()">＋ ロール追加 (' + rolePanelDraft.items.length + '/5)</button>' +
        '<button onclick="submitRolePanel()">🚀 ロールパネルを投稿</button>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' + rpItemChips + '</div>' +
      rpPreviewHtml +
    '</div>' +
    '<div class="card"><h2>⚖️ ルール同意・認証パネル (/verify) ビルダー</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        vpChPicker +
        vpRolePicker +
        '<input id="vp-title" value="' + esc(verifyPanelDraft.title) + '" placeholder="タイトル (空=ルール同意・メンバー認証)" style="flex:1;min-width:190px" oninput="verifyPanelDraft.title=this.value" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="vp-desc" value="' + esc(verifyPanelDraft.description) + '" placeholder="ルール説明文 (任意・空=既定メッセージ)" style="flex:1;min-width:240px" oninput="verifyPanelDraft.description=this.value" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;justify-content:space-between">' +
        '<label><input id="vp-challenge" type="checkbox" ' + (verifyPanelDraft.challenge ? "checked" : "") + ' onchange="verifyPanelDraft.challenge=this.checked;render()" /> 🧮 かんたん計算クイズ認証を付ける（スパム・Bot対策）</label>' +
        '<button onclick="submitVerifyPanel()">🚀 認証パネルを投稿</button>' +
      '</div>' +
      vpPreviewHtml +
    '</div>' +
    '<div class="card"><h2>📮 意見箱 (/suggest) 集計＆管理</h2>' + sugSummaryHtml + sugFilterBarHtml + '<table><thead><tr><th>No.</th><th>内容</th><th>状態</th><th>ステータス変更</th></tr></thead><tbody>' + sugRows + '</tbody></table></div>' +
    '<div class="card"><h2>⭐ 名言集 (/quote)</h2><table><thead><tr><th>発言者</th><th>本文</th><th>星</th><th>操作</th></tr></thead><tbody>' + qRows + '</tbody></table></div>' +
    '<div class="card"><h2>📅 イベント登録＆管理 (' + g.events.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("ev-ch", "通知チャンネル") +
        '<input id="ev-title" placeholder="イベントタイトル" style="min-width:180px" />' +
        '<input id="ev-at" type="datetime-local" title="開催日時" />' +
        '<input id="ev-cap" type="number" min="1" max="500" placeholder="定員 (任意)" style="width:110px" />' +
        '<input id="ev-desc" placeholder="概要メモ (任意)" style="flex:1;min-width:160px" />' +
        '<button onclick="createEventDirect()">＋ イベント追加</button>' +
      '</div>' +
      '<table><thead><tr><th>タイトル</th><th>場所</th><th>日時</th><th>状況</th><th>操作</th></tr></thead><tbody>' + evRows + '</tbody></table>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>📆 日程調整投票 (/schedule) 集計ビューア（進行中 ' + openPollCount + ' / 全 ' + allPolls.length + ' 件）</h2>' +
        '<button type="button" class="' + (schedulePollOnlyOpen ? "active" : "") + '" onclick="schedulePollOnlyOpen=!schedulePollOnlyOpen;render()">🟢 進行中のみ表示</button>' +
      '</div>' +
      pollCardsHtml +
    '</div>' +
    bdCalendarSectionHtml +
    '<div class="grid-2">' +
      '<div class="card"><h2>🎂 誕生日登録＆管理 (' + g.birthdays.length + '件)</h2>' +
        '<div style="background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">' +
          '<div style="font-size:0.84rem;font-weight:600;margin-bottom:6px">⚙️ 自動お祝い設定 (/birthday config)</div>' +
          '<div class="row" style="margin-bottom:6px">' + bdCfgSummary + '</div>' +
          '<div class="row">' +
            '<select id="bdc-guild" onchange="loadBirthdayConfigFormForGuild()">' + guildOpts + '</select>' +
            buildChannelPicker("bdc-ch", "お祝い投稿チャンネル") +
            '<input id="bdc-hour" type="number" min="0" max="23" value="8" style="width:68px" title="お祝い時刻 (0〜23時)" />' +
            buildRolePicker("bdc-role") +
            '<button onclick="saveBirthdayConfigDirect(true)">💾 設定保存</button>' +
            '<button class="danger" onclick="saveBirthdayConfigDirect(false)">OFF</button>' +
          '</div>' +
        '</div>' +
        '<div class="row" style="margin-bottom:8px">' +
          '<select id="bd-guild">' + guildOpts + '</select>' +
          '<input id="bd-uid" placeholder="ユーザーID" style="width:130px" />' +
          '<input id="bd-name" placeholder="表示名" style="width:110px" />' +
          '<input id="bd-m" type="number" min="1" max="12" placeholder="月" style="width:62px" />' +
          '<input id="bd-d" type="number" min="1" max="31" placeholder="日" style="width:62px" />' +
          '<select id="bd-repeat"><option value="yearly">毎年</option><option value="once">1回きり</option></select>' +
          '<input id="bd-note" placeholder="メモ (任意)" style="width:130px" />' +
          '<button onclick="saveBirthdayDirect()">＋ 登録</button>' +
        '</div>' +
        '<table><thead><tr><th>名前</th><th>日付</th><th>頻度 (クリックで切替)</th><th>メモ</th><th>サーバー</th><th>操作</th></tr></thead><tbody>' + bdRows + '</tbody></table>' +
      '</div>' +
      '<div class="card"><h2>⏳ カウントダウン登録＆管理 (' + g.countdowns.length + '件)</h2>' +
        '<div class="row" style="margin-bottom:8px">' +
          buildChannelPicker("cd-ch", "通知チャンネル") +
          '<input id="cd-title" placeholder="記念日・イベント名" style="min-width:150px" />' +
          '<input id="cd-date" type="date" title="目標日" />' +
          '<select id="cd-mode"><option value="milestones">節目のみ</option><option value="daily">毎日</option></select>' +
          '<input id="cd-hour" type="number" min="0" max="23" value="8" style="width:62px" title="通知時刻(時)" />' +
          '<button onclick="createCountdownDirect()">＋ 追加</button>' +
        '</div>' +
        '<table><thead><tr><th>タイトル</th><th>目標日</th><th>通知</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + cdRows + '</tbody></table>' +
      '</div>' +
    '</div>'
  );
}

function renderOps() {
  const o = state.ops;
  const p = o.presence;
  const bkRows = o.backups.length === 0
    ? '<tr><td colspan="4" class="muted">バックアップファイルはまだありません</td></tr>'
    : o.backups.map((b) => '<tr><td><code>' + esc(b.fileName) + '</code></td><td>' + b.sizeKb + ' KB</td><td class="muted">' + (b.mtimeMs ? new Date(b.mtimeMs).toLocaleString() : '-') + '</td><td class="row"><button type="button" onclick="previewBackupDiff(\\'' + esc(b.fileName) + '\\')">🔍 差分</button><a href="' + withToken("/api/ops/backup/download?file=" + encodeURIComponent(b.fileName)) + '"><button type="button">📥 DL</button></a><button class="danger" onclick="restoreBackup(\\'' + esc(b.fileName) + '\\')">⏪ 復元</button></td></tr>').join("");
  const bkMaxGen = o.backupMaxGenerations ?? 7;
  const bkDiffHtml = !backupDiffPreview
    ? ""
    : (() => {
        const d = backupDiffPreview;
        const changedRows = (d.sections || []).filter((s) => s.delta !== 0 || s.currentKb !== s.backupKb);
        const rowsHtml = changedRows.length === 0
          ? '<tr><td colspan="4" class="muted">現在の state.json と件数・容量の差分はありません</td></tr>'
          : changedRows.slice(0, 25).map((s) => {
              const badge = s.delta > 0
                ? '<span class="badge ok">+' + s.delta + '件</span>'
                : s.delta < 0
                  ? '<span class="badge open">' + s.delta + '件</span>'
                  : '<span class="badge warn">容量変化</span>';
              return '<tr>' +
                '<td><strong>' + esc(s.label) + '</strong> <span class="muted">(<code>' + esc(s.key) + '</code>)</span></td>' +
                '<td>' + s.currentCount.toLocaleString() + ' → <strong>' + s.backupCount.toLocaleString() + '</strong> 件</td>' +
                '<td>' + badge + '</td>' +
                '<td class="muted">' + s.currentKb + ' KB → ' + s.backupKb + ' KB</td>' +
              '</tr>';
            }).join("");
        return '<div style="margin-top:12px;padding:12px;border:1px solid var(--accent);border-radius:8px;background:var(--bg)">' +
          '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
            '<div><strong>🔍 復元前差分プレビュー: <code>' + esc(d.fileName) + '</code></strong> <span class="muted">(サイズ: ' + d.currentTotalKb + ' KB → ' + d.backupTotalKb + ' KB / 変化あり ' + d.changedCount + ' / 変化なし ' + d.unchangedCount + ' セクション)</span></div>' +
            '<div class="row">' +
              '<button type="button" class="danger" onclick="restoreBackup(\\'' + esc(d.fileName) + '\\')">⏪ この内容で復元を実行</button>' +
              '<button type="button" onclick="backupDiffPreview=null;render()">閉じる</button>' +
            '</div>' +
          '</div>' +
          '<table><thead><tr><th>機能データ</th><th>現在 → 復元後</th><th>差分</th><th>容量変化</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
        '</div>';
      })();
  const st = o.storage || {
    totalKb: o.stateSizeKb,
    backupsTotalKb: 0,
    sectionCount: 0,
    warningLevel: "ok",
    sections: [],
  };
  const stBadge =
    st.warningLevel === "high"
      ? '<span class="badge open">🔴 肥大化警告 (5MB+)</span>'
      : st.warningLevel === "warn"
        ? '<span class="badge warn">🟡 容量注意 (1MB+)</span>'
        : '<span class="badge ok">🟢 正常</span>';
  const maxSecBytes = Math.max(1, ...(st.sections || []).map((s) => s.bytes));
  const stRows = (st.sections || []).length === 0
    ? '<tr><td colspan="4" class="muted">state.json に保存されているセクションデータはまだありません</td></tr>'
    : st.sections.slice(0, 20).map((s) => {
        const wPct = Math.max(3, Math.round((s.bytes / maxSecBytes) * 100));
        return '<tr>' +
          '<td><strong>' + esc(s.label) + '</strong> <span class="muted">(<code>' + esc(s.key) + '</code>)</span></td>' +
          '<td class="muted">' + s.entryCount.toLocaleString() + ' 件</td>' +
          '<td style="min-width:160px"><div><strong>' + s.sizeKb + ' KB</strong> <span class="muted">(' + s.sharePercent + '%)</span></div><div class="bar-bg"><div class="bar-fill ' + (s.isHeavy ? 'warn' : 'ok') + '" style="width:' + wPct + '%"></div></div></td>' +
          '<td>' + (s.isHeavy ? '<span class="badge warn">⚠️ 大容量</span>' : '<span class="muted">-</span>') + '</td>' +
        '</tr>';
      }).join("");

  return (
    '<div class="card"><h2>🎮 Bot ステータス表示 (/admin presence)</h2>' +
      '<div class="muted" style="margin-bottom:8px">現在: ' + (p.mode === "manual" ? '🔒 手動固定 (' + esc(p.kind || "playing") + ': ' + esc(p.text || "") + ')' : '🔄 5分おき自動ローテーション') + '</div>' +
      '<div class="row">' +
        '<select id="presence-kind"><option value="playing"' + (p.kind === "playing" ? " selected" : "") + '>プレイ中</option><option value="watching"' + (p.kind === "watching" ? " selected" : "") + '>視聴中</option><option value="listening"' + (p.kind === "listening" ? " selected" : "") + '>再生中</option><option value="competing"' + (p.kind === "competing" ? " selected" : "") + '>参戦中</option><option value="custom"' + (p.kind === "custom" ? " selected" : "") + '>カスタム</option></select>' +
        '<input id="presence-text" style="flex:1;min-width:220px" value="' + esc(p.text || "") + '" placeholder="固定するステータスメッセージ" />' +
        '<button onclick="savePresence(\\'manual\\')">🔒 手動固定</button>' +
        '<button onclick="savePresence(\\'auto\\')">🔄 自動に戻す</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>📡 外部監視 手動チェック＆コマンド再登録</h2><div class="row">' +
      '<button onclick="triggerPoll(\\'watch\\')">📺 YouTube/Twitch</button>' +
      '<button onclick="triggerPoll(\\'github\\')">🐙 GitHub</button>' +
      '<button onclick="triggerPoll(\\'rss\\')">📰 RSS</button>' +
      '<button onclick="triggerPoll(\\'steam\\')">🎮 Steam</button>' +
      '<button onclick="resyncCommands()">🔄 スラッシュコマンド再登録</button>' +
    '</div></div>' +
    '<div class="card"><h2>📢 リッチ Embed アナウンス＆予約投稿ビルダー</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("ann-ch", "送信先チャンネルID") +
        '<input id="ann-msg" style="flex:1;min-width:200px" placeholder="通常メッセージ本文 (任意)" />' +
        '<input id="ann-send-at" type="datetime-local" title="予約送信日時（空なら即時送信）" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="ann-emb-title" style="flex:1;min-width:180px" placeholder="Embed タイトル" oninput="updateEmbedPreview()" />' +
        '<input id="ann-emb-color" type="color" value="#58a6ff" title="Embed カラー" oninput="updateEmbedPreview()" />' +
        '<input id="ann-emb-footer" placeholder="フッター (任意)" oninput="updateEmbedPreview()" />' +
        '<input id="ann-emb-img" placeholder="画像URL (https://...)" oninput="updateEmbedPreview()" />' +
      '</div>' +
      '<div class="row"><textarea id="ann-emb-desc" rows="3" style="flex:1;min-width:260px" placeholder="Embed 説明文（改行・Markdown対応）" oninput="updateEmbedPreview()"></textarea><button onclick="sendAnnouncement()">📤 送信 / 予約登録</button></div>' +
      '<div id="ann-preview-box" class="embed-preview"><div class="muted">Embed タイトルや説明を入力するとここに Discord 風プレビューが表示されます</div></div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>📦 state.json ストレージ容量内訳（肥大化診断）</h2>' +
        '<div class="row">' + stBadge + '<span class="muted">全 ' + st.sectionCount + ' セクション / 合計 ' + st.totalKb + ' KB / バックアップ計 ' + st.backupsTotalKb + ' KB</span></div>' +
      '</div>' +
      '<table><thead><tr><th>機能データ</th><th>件数</th><th>容量 / 占有率</th><th>診断</th></tr></thead><tbody>' + stRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2>💾 ステート＆バックアップ管理 (state.json: ' + o.stateSizeKb + ' KB)</h2><div class="row"><a href="' + withToken("/api/ops/backup/download?file=state.json") + '"><button type="button">📥 state.json DL</button></a><button onclick="runManualBackup()">💾 今すぐ手動バックアップ</button></div></div>' +
      '<div class="row" style="margin-bottom:10px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg)">' +
        '<strong>🔄 自動ローテーション設定:</strong>' +
        '<span class="muted">日次バックアップ保存世代数</span>' +
        '<input id="bk-max-gen" type="number" min="1" max="90" value="' + bkMaxGen + '" style="width:74px" />' +
        '<span class="muted">世代 (1〜90)</span>' +
        '<button type="button" onclick="saveBackupRetentionDirect()">💾 世代数を保存＆古い分を整理</button>' +
      '</div>' +
      '<table><thead><tr><th>ファイル名</th><th>サイズ</th><th>更新日時</th><th>操作</th></tr></thead><tbody>' + bkRows + '</tbody></table>' +
      bkDiffHtml +
    '</div>'
  );
}

function renderAuditLog() {
  const a = state.audit || { total: 0, items: [] };
  const items = a.items || [];
  const cats = [...new Set(items.map((x) => x.category).filter(Boolean))];
  const q = auditQuery.trim().toLowerCase();
  const filtered = items.filter((x) =>
    (!auditCatFilter || x.category === auditCatFilter) &&
    (!auditResultFilter || (auditResultFilter === "ok" ? x.ok : !x.ok)) &&
    (!q || x.label.toLowerCase().includes(q) || x.path.toLowerCase().includes(q) || x.category.toLowerCase().includes(q))
  );
  const catOpts = ['<option value="">全カテゴリ</option>']
    .concat(cats.map((c) => '<option value="' + esc(c) + '"' + (auditCatFilter === c ? " selected" : "") + '>' + esc(c) + '</option>'))
    .join("");
  const rows = filtered.length === 0
    ? '<tr><td colspan="5" class="muted">' + (items.length === 0 ? "まだ操作履歴はありません（設定変更・復元・送信・削除を行うと自動記録されます）" : "該当する操作履歴はありません") + '</td></tr>'
    : filtered.map((x) => '<tr>' +
        '<td class="muted" style="white-space:nowrap">' + esc(new Date(x.ts).toLocaleString()) + '</td>' +
        '<td><span class="badge">' + esc(x.category) + '</span></td>' +
        '<td>' + esc(x.label) + '</td>' +
        '<td class="muted"><code>' + esc(x.method) + ' ' + esc(x.path) + '</code></td>' +
        '<td><span class="badge ' + (x.ok ? "ok" : "open") + '">' + (x.ok ? "✅ " : "❌ ") + x.statusCode + '</span></td>' +
      '</tr>').join("");
  return (
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row">' +
        '<strong>カテゴリ:</strong><select onchange="auditCatFilter=this.value;render()">' + catOpts + '</select>' +
        '<strong>結果:</strong><select onchange="auditResultFilter=this.value;render()">' +
          '<option value=""' + (auditResultFilter === "" ? " selected" : "") + '>すべて</option>' +
          '<option value="ok"' + (auditResultFilter === "ok" ? " selected" : "") + '>成功のみ</option>' +
          '<option value="err"' + (auditResultFilter === "err" ? " selected" : "") + '>失敗のみ</option>' +
        '</select>' +
        '<input id="audit-search" value="' + esc(auditQuery) + '" placeholder="操作内容・パスで検索..." style="min-width:220px" oninput="auditQuery=this.value;render()" />' +
      '</div>' +
      '<div class="row">' +
        '<span class="muted">表示中: ' + filtered.length + ' / 全 ' + items.length + ' 件</span>' +
        '<button class="danger" onclick="clearAuditLogs()">🗑️ 履歴クリア</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>🕵️ ダッシュボード操作監査ログ</h2><table><thead><tr><th>日時</th><th>カテゴリ</th><th>操作内容</th><th>エンドポイント</th><th>結果</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
  );
}

function render() {
  const el = document.getElementById("app");
  if (!state.overview) { el.innerHTML = '<div class="card">読み込み中...</div>'; return; }
  const prevFocusId = document.activeElement?.id || "";
  const prevCaret = typeof document.activeElement?.selectionStart === "number" ? document.activeElement.selectionStart : null;
  if (activeTab === "overview") el.innerHTML = renderGlobalGuildBanner() + renderOverview();
  else if (activeTab === "usage") el.innerHTML = renderGlobalGuildBanner() + renderUsage();
  else if (activeTab === "pets") el.innerHTML = renderGlobalGuildBanner() + renderPets();
  else if (activeTab === "community") el.innerHTML = renderGlobalGuildBanner() + renderCommunity();
  else if (activeTab === "games") el.innerHTML = renderGlobalGuildBanner() + renderGames();
  else if (activeTab === "monitors") el.innerHTML = renderGlobalGuildBanner() + renderMonitors();
  else if (activeTab === "tasks") el.innerHTML = renderGlobalGuildBanner() + renderTasks();
  else if (activeTab === "ai") el.innerHTML = renderGlobalGuildBanner() + renderAiSettings();
  else if (activeTab === "playground") el.innerHTML = renderGlobalGuildBanner() + renderPlayground();
  else if (activeTab === "guildadmin") el.innerHTML = renderGlobalGuildBanner() + renderGuildAdmin();
  else if (activeTab === "commands") el.innerHTML = renderGlobalGuildBanner() + renderCommands();
  else if (activeTab === "ops") el.innerHTML = renderGlobalGuildBanner() + renderOps();
  else if (activeTab === "audit") el.innerHTML = renderGlobalGuildBanner() + renderAuditLog();
  else el.innerHTML = renderGlobalGuildBanner() + renderLogs();
  if (prevFocusId && (prevFocusId === "log-search" || prevFocusId === "cmd-search" || prevFocusId === "mem-search" || prevFocusId === "audit-search")) {
    const restored = document.getElementById(prevFocusId);
    if (restored) {
      restored.focus();
      if (prevCaret !== null && typeof restored.setSelectionRange === "function") {
        restored.setSelectionRange(prevCaret, prevCaret);
      }
    }
  }
  if (activeTab === "logs" && logFollow) {
    const lb = document.getElementById("log-stream-box");
    if (lb) lb.scrollTop = lb.scrollHeight;
  }
}

refreshAll();

// Server-Sent Events (SSE) で変更を検知したら自動更新
let sseConnected = false;
let pendingRefreshAfterEdit = false;

const EDIT_INPUT_IDS = new Set(["budget-input", "cmd-palette-input", "member-search-input", "ogiri-hof-search", "ov-gemini-reason", "us-gemini-reason", "mem-ch", "mem-text", "mem-search", "mem-edit-text", "mem-copy-ch", "presence-text", "ann-ch", "ann-msg", "ann-emb-title", "ann-emb-desc", "ann-emb-footer", "ann-emb-img", "ann-send-at", "log-search", "cmd-search", "audit-search", "mon-ch", "mon-val", "mon-title", "mon-price", "mon-currency", "mon-role", "wd-ch", "wd-name", "wd-role", "matrix-ch-input", "adj-user-id", "adj-user-name", "adj-coin", "adj-xp", "adj-level", "adj-memo", "rr-level", "rr-role", "ev-title", "ev-at", "ev-cap", "ev-desc", "ev-rem-msg", "bd-uid", "bd-name", "bd-m", "bd-d", "bd-note", "bdc-hour", "qc-threshold", "rc-hour", "tr-line", "cd-title", "cd-date", "cd-hour", "rem-msg", "rem-at", "dig-time", "dig-topic", "sched-edit-at", "sched-edit-content", "sched-edit-title", "sched-edit-desc", "rp-title", "rp-desc", "rp-label", "vp-title", "vp-desc", "tvc-lobby", "tvc-tpl", "tvc-limit", "ai-ch", "ai-model", "persona-ch", "persona-custom", "pg-ch", "pg-model", "pg-model-a", "pg-model-b", "pg-tpl-name", "pg-sys", "pg-prompt", "sticky-title", "sticky-content", "sticky-cd", "am-max", "am-win", "wel-join", "wel-leave"]);

function isEditingInput(el) {
  if (!el || !el.id) return false;
  return EDIT_INPUT_IDS.has(el.id) || el.id.startsWith("sug-note-");
}

function scheduleAutoRefresh() {
  const activeEl = document.activeElement;
  if (isEditingInput(activeEl)) {
    pendingRefreshAfterEdit = true;
    return;
  }
  refreshAll();
}

document.addEventListener("focusout", (ev) => {
  if (pendingRefreshAfterEdit && isEditingInput(ev.target)) {
    pendingRefreshAfterEdit = false;
    refreshAll();
  }
});

function connectEvents() {
  const badge = document.getElementById("live-badge");
  const es = new EventSource(withToken("/api/events"));
  es.onopen = () => {
    sseConnected = true;
    if (badge) {
      badge.className = "badge ok";
      badge.textContent = "🟢 自動更新 ON";
    }
  };
  es.addEventListener("update", () => {
    scheduleAutoRefresh();
  });
  es.addEventListener("log", (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.level === "ERROR") {
        if (logSound) playErrorBeep();
        if (logNotify && "Notification" in window && Notification.permission === "granted") {
          new Notification("Discord Bot ERROR", { body: String(data.line || "").slice(0, 180) });
        }
      }
      if (!state.logs || logDate) return;
      if (data.level === "ERROR") state.logs.errorCount = (state.logs.errorCount || 0) + 1;
      else if (data.level === "WARN") state.logs.warnCount = (state.logs.warnCount || 0) + 1;
      updateSidebarBadges();
    updateHeaderBillingButton();
    updateAlertBell();
      const matchLevel =
        logLevel === "ALL" ||
        (logLevel === "ERROR" && data.level === "ERROR") ||
        (logLevel === "WARN" && (data.level === "WARN" || data.level === "ERROR"));
      if (logFollow && matchLevel && data.line) {
        state.logs.lines = (state.logs.lines || []).concat(data.line).slice(-logLines);
        if (activeTab === "logs") render();
      }
    } catch {}
  });
  es.onerror = () => {
    sseConnected = false;
    if (badge) {
      badge.className = "badge open";
      badge.textContent = "🟠 再接続中...";
    }
  };
}

connectEvents();
setInterval(() => {
  if (!sseConnected && document.visibilityState === "visible") {
    scheduleAutoRefresh();
  }
}, 15000);

// --- コマンドパレット (Ctrl+K クイックジャンプ) ---
let cpOpen = false;
let cpQuery = "";
let cpSelectedIndex = 0;
let cpFilteredItems = [];

function buildCommandPaletteItems() {
  const items = [
    { cat: "タブ", title: "🩺 概要・障害監視", keywords: "overview status env health breaker 権限 環境変数", run: () => showTab("overview") },
    { cat: "タブ", title: "📊 API使用量・健全性", keywords: "usage cost budget token heatmap コスト 予算 課金", run: () => showTab("usage") },
    { cat: "タブ", title: "🪵 ログビューア", keywords: "logs error warn tail ログ エラー", run: () => showTab("logs") },
    { cat: "タブ", title: "🕵️ 操作監査ログ", keywords: "audit history 監査 履歴", run: () => showTab("audit") },
    { cat: "タブ", title: "🐾 ペット＆殿堂入り", keywords: "pets gif hall ペット", run: () => showTab("pets") },
    { cat: "タブ", title: "🏆 ランキング＆統計", keywords: "community coin xp level rank ランキング コイン 経験値", run: () => showTab("community") },
    { cat: "タブ", title: "🎮 ゲーム・ガチャ・おみくじ", keywords: "games gacha fortune ogiri synchro ゲーム ガチャ", run: () => showTab("games") },
    { cat: "タブ", title: "📡 /monitor 一覧", keywords: "monitors youtube twitch github rss steam weather price quake 監視", run: () => showTab("monitors") },
    { cat: "タブ", title: "⏰ タスク・ミュート", keywords: "tasks remind digest announce mute リマインダー ダイジェスト 予約 アナウンス", run: () => showTab("tasks") },
    { cat: "タブ", title: "⚙️ AI設定・記憶メモ", keywords: "ai model persona thinking memory sticky bridge モデル キャラ 記憶 固定", run: () => showTab("ai") },
    { cat: "タブ", title: "🧪 AI プレイグラウンド", keywords: "playground prompt ab compare 試運転 比較", run: () => showTab("playground") },
    { cat: "タブ", title: "🛡️ サーバー管理・投稿", keywords: "guildadmin matrix automod welcome ticket tempvc rolepanel verify birthday schedule event countdown 誕生日 日程 認証 チケット", run: () => showTab("guildadmin") },
    { cat: "タブ", title: "📚 コマンド一覧・ランキング", keywords: "commands analytics ranking コマンド 利用回数 未使用", run: () => showTab("commands") },
    { cat: "タブ", title: "🧰 バックアップ・操作", keywords: "ops backup restore presence announce バックアップ 復元 ステータス", run: () => showTab("ops") },
    { cat: "クイック操作", title: "💳 Gemini API 課金機能の ON/OFF 切替", keywords: "gemini billing stop 課金 停止 再開", run: () => toggleGeminiBillingQuick() },
    { cat: "クイック操作", title: "🔄 ダッシュボードを今すぐ再読込", keywords: "refresh reload 更新", run: () => refreshAll() },
    { cat: "クイック操作", title: "🌓 ダーク／ライトテーマ切替", keywords: "theme dark light テーマ", run: () => toggleTheme() },
    { cat: "機能ジャンプ", title: "🎂 誕生日登録＆自動お祝い設定", keywords: "birthday 誕生日 毎年 1回きり", run: () => showTab("guildadmin") },
    { cat: "機能ジャンプ", title: "📆 日程調整投票 (/schedule) 集計ビューア", keywords: "schedule poll 日程 投票", run: () => showTab("guildadmin") },
    { cat: "機能ジャンプ", title: "⚖️ ルール同意・認証パネル (/verify) ビルダー", keywords: "verify panel 認証 ルール", run: () => showTab("guildadmin") },
    { cat: "機能ジャンプ", title: "🎭 ロールパネルビルダー", keywords: "rolepanel ロール パネル", run: () => showTab("guildadmin") },
    { cat: "機能ジャンプ", title: "📌 固定メッセージ (/sticky) ビルダー", keywords: "sticky 固定 メッセージ", run: () => showTab("ai") },
    { cat: "機能ジャンプ", title: "🔎 メンバー横断プロフィール検索", keywords: "member profile user メンバー 検索 プロフィール", run: () => showTab("community") },
    { cat: "機能ジャンプ", title: "📦 サーバー設定エクスポート／インポート", keywords: "guild export import clone 複製 引っ越し JSON", run: () => showTab("guildadmin") },
    { cat: "機能ジャンプ", title: "🎭 大喜利 (/ogiri) 殿堂入りギャラリー", keywords: "ogiri hof 大喜利 殿堂入り 名回答", run: () => showTab("games") },
    { cat: "機能ジャンプ", title: "⭐ 名言しきい値・📰 月間新聞・🚃 電車遅延設定", keywords: "quote recap train 名言 新聞 電車 遅延", run: () => showTab("guildadmin") },
    { cat: "機能ジャンプ", title: "📦 state.json ストレージ容量内訳", keywords: "storage size state.json 容量 肥大化 バックアップ", run: () => showTab("ops") },
    { cat: "クイック操作", title: "🔔 アラートセンターを開く", keywords: "alert bell notification アラート 通知 警告", run: () => toggleAlertCenter() },
  ];

  const guilds = state.guildadmin?.guilds || [];
  for (const g of guilds) {
    items.push({
      cat: "サーバー",
      title: "🏆 " + g.guildName + " のランキング＆統計を開く",
      keywords: "guild server community " + g.guildName + " " + g.guildId,
      run: () => { selectedGuildId = g.guildId; showTab("community"); refreshAll(); },
    });
  }

  const cmds = state.commands || [];
  for (const c of cmds) {
    items.push({
      cat: "コマンド",
      title: "/" + c.name + " — " + (c.description || "").slice(0, 48),
      keywords: "command slash /" + c.name + " " + (c.description || ""),
      run: () => { cmdQuery = c.name; showTab("commands"); },
    });
  }
  return items;
}

function renderCommandPalette() {
  const listEl = document.getElementById("cmd-palette-list");
  const cntEl = document.getElementById("cmd-palette-count");
  if (!listEl) return;
  const q = cpQuery.trim().toLowerCase();
  const all = buildCommandPaletteItems();
  cpFilteredItems = (q
    ? all.filter((it) => (it.title + " " + it.keywords + " " + it.cat).toLowerCase().includes(q))
    : all
  ).slice(0, 30);
  if (cpSelectedIndex >= cpFilteredItems.length) cpSelectedIndex = 0;
  if (cntEl) cntEl.textContent = cpFilteredItems.length + " 件ヒット";
  if (cpFilteredItems.length === 0) {
    listEl.innerHTML = '<div class="muted" style="padding:14px;text-align:center">一致する項目がありません</div>';
    return;
  }
  listEl.innerHTML = cpFilteredItems.map((it, idx) =>
    '<button type="button" class="cp-item' + (idx === cpSelectedIndex ? ' active' : '') + '" onclick="runCommandPaletteItem(' + idx + ')">' +
      '<span>' + esc(it.title) + '</span>' +
      '<span class="cp-cat">' + esc(it.cat) + '</span>' +
    '</button>'
  ).join("");
}

function openCommandPalette() {
  const bd = document.getElementById("cmd-palette-backdrop");
  const inp = document.getElementById("cmd-palette-input");
  if (!bd || !inp) return;
  cpOpen = true;
  cpQuery = "";
  cpSelectedIndex = 0;
  inp.value = "";
  bd.classList.add("open");
  renderCommandPalette();
  setTimeout(() => inp.focus(), 0);
}

function closeCommandPalette() {
  const bd = document.getElementById("cmd-palette-backdrop");
  cpOpen = false;
  if (bd) bd.classList.remove("open");
}

function onCommandPaletteInput(val) {
  cpQuery = val || "";
  cpSelectedIndex = 0;
  renderCommandPalette();
}

function runCommandPaletteItem(index) {
  const item = cpFilteredItems[index];
  closeCommandPalette();
  if (item && typeof item.run === "function") {
    item.run();
  }
}

document.addEventListener("keydown", (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && String(ev.key || "").toLowerCase() === "k") {
    ev.preventDefault();
    if (cpOpen) closeCommandPalette();
    else openCommandPalette();
    return;
  }
  if (!cpOpen) return;
  if (ev.key === "Escape") {
    ev.preventDefault();
    closeCommandPalette();
  } else if (ev.key === "ArrowDown") {
    ev.preventDefault();
    if (cpFilteredItems.length > 0) {
      cpSelectedIndex = (cpSelectedIndex + 1) % cpFilteredItems.length;
      renderCommandPalette();
    }
  } else if (ev.key === "ArrowUp") {
    ev.preventDefault();
    if (cpFilteredItems.length > 0) {
      cpSelectedIndex = (cpSelectedIndex - 1 + cpFilteredItems.length) % cpFilteredItems.length;
      renderCommandPalette();
    }
  } else if (ev.key === "Enter") {
    ev.preventDefault();
    runCommandPaletteItem(cpSelectedIndex);
  }
});

// --- モバイルドロワー ---
function toggleDrawer() {
  const nav = document.getElementById("sidebar-nav");
  const bd = document.getElementById("drawer-backdrop");
  if (!nav || !bd) return;
  const open = !nav.classList.contains("drawer-open");
  nav.classList.toggle("drawer-open", open);
  bd.classList.toggle("open", open);
}

function closeDrawer() {
  document.getElementById("sidebar-nav")?.classList.remove("drawer-open");
  document.getElementById("drawer-backdrop")?.classList.remove("open");
}

// --- ヘッダー通知ベル (🔔 アラートセンター) ---
let acknowledgedAlertKeys = new Set();

function collectDashboardAlerts() {
  const alerts = [];
  const o = state.overview;
  const u = state.usage;
  const l = state.logs;
  const ops = state.ops;
  const ga = state.guildadmin;

  if (u && u.budgetJpy && typeof u.budgetPercent === "number") {
    if (u.budgetPercent >= 100) {
      alerts.push({
        key: "budget-100-" + u.monthKey,
        level: "critical",
        title: "🚨 月間予算 100% 超過 (" + u.budgetPercent + "%)",
        detail: "今月 ¥" + Number(u.costJpy || 0).toLocaleString() + " / 予算 ¥" + Number(u.budgetJpy).toLocaleString(),
        actionLabel: "使用量を確認",
        run: () => { closeAlertCenter(); showTab("usage"); },
      });
    } else if (u.budgetPercent >= 80) {
      alerts.push({
        key: "budget-80-" + u.monthKey,
        level: "warn",
        title: "⚠️ 月間予算 80% 超過 (" + u.budgetPercent + "%)",
        detail: "今月 ¥" + Number(u.costJpy || 0).toLocaleString() + " / 予算 ¥" + Number(u.budgetJpy).toLocaleString(),
        actionLabel: "使用量を確認",
        run: () => { closeAlertCenter(); showTab("usage"); },
      });
    }
  }

  if (u && u.tokenAlerts && Array.isArray(u.tokenAlerts.triggered)) {
    for (const ta of u.tokenAlerts.triggered) {
      const periodTxt = ta.period === "daily" ? "1日" : "月間";
      const scopeIcon = ta.scope === "guild" ? "🏠" : "👤";
      const isOver = ta.status === "exceeded";
      alerts.push({
        key: "token-alert-" + ta.id + "-" + ta.status,
        level: isOver ? "critical" : "warn",
        title: (isOver ? "🚨 " : "⚠️ ") + scopeIcon + " " + ta.targetName + " の" + periodTxt + "トークン上限 " + (isOver ? "超過" : "80%超") + " (" + ta.usagePercent + "%)",
        detail: Number(ta.currentTokens || 0).toLocaleString() + " / " + Number(ta.maxTokens || 0).toLocaleString() + " tokens",
        actionLabel: "使用量・上限を確認",
        run: () => { closeAlertCenter(); showTab("usage"); },
      });
    }
  }

  const billing = o?.geminiBilling || u?.geminiBilling;
  if (billing && billing.enabled === false) {
    alerts.push({
      key: "gemini-billing-off",
      level: "warn",
      title: "⏸️ Gemini API 課金機能が停止中",
      detail: billing.reason ? "理由: " + billing.reason : "課金防止モードで全 AI 機能が停止されています",
      actionLabel: "使用量・制御へ",
      run: () => { closeAlertCenter(); showTab("usage"); },
    });
  }

  for (const cb of o?.circuitBreakers || []) {
    if (cb.state === "open") {
      alerts.push({
        key: "cb-open-" + cb.key + "-" + cb.consecutiveFailures,
        level: "critical",
        title: "🔴 サーキットブレーカー OPEN: " + cb.key,
        detail: "連続失敗 " + cb.consecutiveFailures + "回 / スキップ " + cb.totalSkipped + "回" + (cb.lastErrorMessage ? " — " + cb.lastErrorMessage.slice(0, 80) : ""),
        actionLabel: "🔁 解除",
        run: () => { closeAlertCenter(); resetBreaker(cb.key); },
      });
    }
  }

  for (const sch of o?.schedulers || []) {
    if (sch.status === "error" || (sch.consecutiveErrors || 0) > 0) {
      alerts.push({
        key: "sch-err-" + sch.name + "-" + (sch.consecutiveErrors || 1),
        level: (sch.consecutiveErrors || 0) >= 3 ? "critical" : "warn",
        title: "⏱️ スケジューラー異常: " + sch.name + " (連続エラー " + (sch.consecutiveErrors || 1) + "回)",
        detail: sch.lastErrorMessage || "定期ジョブ実行中にエラーが発生しました",
        actionLabel: "稼働モニターへ",
        run: () => { closeAlertCenter(); showTab("overview"); },
      });
    }
  }

  const effectiveErrCount = l
    ? (l.errorSummary?.resetAt ? (l.errorSummary.totalErrors || 0) : (l.errorCount || l.errorSummary?.totalErrors || 0))
    : 0;
  if (effectiveErrCount > 0) {
    const cnt = effectiveErrCount;
    alerts.push({
      key: "log-errors-" + cnt,
      level: cnt >= 5 ? "critical" : "warn",
      title: "🔥 ERROR ログを " + cnt + " 件検知",
      detail: "ログビューアでエラー詳細と頻出サマリーを確認してください",
      actionLabel: "ログを見る",
      run: () => { closeAlertCenter(); showTab("logs"); },
    });
  }

  for (const p of o?.permissionChecks || []) {
    if (p.missing && p.missing.length > 0) {
      alerts.push({
        key: "perm-" + p.guildId + "-" + p.missing.join(","),
        level: "warn",
        title: "🔐 権限不足: " + p.guildName,
        detail: "不足権限: " + p.missing.join("・"),
        actionLabel: "概要を確認",
        run: () => { closeAlertCenter(); showTab("overview"); },
      });
    }
  }

  if (ops?.storage && (ops.storage.warningLevel === "high" || ops.storage.warningLevel === "warn")) {
    alerts.push({
      key: "storage-" + ops.storage.warningLevel,
      level: ops.storage.warningLevel === "high" ? "critical" : "warn",
      title: "📦 state.json 容量警告 (" + ops.storage.totalKb + " KB)",
      detail: "ストレージ内訳から肥大化している機能データを確認してください",
      actionLabel: "内訳を見る",
      run: () => { closeAlertCenter(); showTab("ops"); },
    });
  }

  const openSugs = (ga?.suggestions || []).filter((s) => s.status === "open").length;
  if (openSugs > 0) {
    alerts.push({
      key: "open-suggestions-" + openSugs,
      level: "info",
      title: "📮 未対応の意見箱が " + openSugs + " 件あります",
      detail: "サーバー管理タブからステータス更新・管理者コメント返信ができます",
      actionLabel: "意見箱を見る",
      run: () => { closeAlertCenter(); showTab("guildadmin"); },
    });
  }

  const order = { critical: 0, warn: 1, info: 2 };
  alerts.sort((a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9));
  return alerts;
}

let lastAlertList = [];

function updateAlertBell() {
  const badge = document.getElementById("alert-bell-badge");
  if (!badge) return;
  lastAlertList = collectDashboardAlerts();
  const unread = lastAlertList.filter((a) => !acknowledgedAlertKeys.has(a.key));
  const important = unread.filter((a) => a.level !== "info");
  const count = important.length > 0 ? important.length : unread.length;
  if (count === 0) {
    badge.textContent = "0";
    badge.className = "bell-badge zero";
  } else {
    badge.textContent = String(count);
    const hasCritical = unread.some((a) => a.level === "critical");
    badge.className = hasCritical ? "bell-badge" : "bell-badge warn";
  }
  const modal = document.getElementById("alert-center-backdrop");
  if (modal && modal.classList.contains("open")) {
    renderAlertCenterList();
  }
}

function renderAlertCenterList() {
  const box = document.getElementById("alert-center-list");
  if (!box) return;
  lastAlertList = collectDashboardAlerts();
  if (lastAlertList.length === 0) {
    box.innerHTML = '<div class="muted" style="padding:18px;text-align:center">🎉 現在、要対応のアラートはありません（すべて正常稼働中）</div>';
    return;
  }
  box.innerHTML = lastAlertList.map((a, idx) => {
    const ack = acknowledgedAlertKeys.has(a.key);
    return '<div class="alert-item ' + esc(a.level) + '" style="' + (ack ? 'opacity:0.6' : '') + '">' +
      '<div>' +
        '<div><strong>' + esc(a.title) + '</strong>' + (ack ? ' <span class="badge">確認済</span>' : '') + '</div>' +
        '<div class="muted" style="margin-top:3px">' + esc(a.detail) + '</div>' +
      '</div>' +
      '<button type="button" style="white-space:nowrap" onclick="runAlertCenterAction(' + idx + ')">' + esc(a.actionLabel) + '</button>' +
    '</div>';
  }).join("");
}

function runAlertCenterAction(index) {
  const item = lastAlertList[index];
  if (item) {
    acknowledgedAlertKeys.add(item.key);
    updateAlertBell();
    if (typeof item.run === "function") item.run();
  }
}

function acknowledgeAllAlerts() {
  for (const a of lastAlertList) acknowledgedAlertKeys.add(a.key);
  updateAlertBell();
  renderAlertCenterList();
}

function toggleAlertCenter() {
  const bd = document.getElementById("alert-center-backdrop");
  if (!bd) return;
  if (bd.classList.contains("open")) {
    closeAlertCenter();
  } else {
    renderAlertCenterList();
    bd.classList.add("open");
  }
}

function closeAlertCenter() {
  document.getElementById("alert-center-backdrop")?.classList.remove("open");
}
</script>
</body>
</html>`;
