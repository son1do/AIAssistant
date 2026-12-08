export const DASHBOARD_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Discord Gemini Bot — 管理ダッシュボード</title>
<style>
  :root { color-scheme: dark; --bg: #0f1117; --card: #181c26; --card2: #121620; --border: #2a3040; --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff; --ok: #3fb950; --warn: #d29922; --err: #f85149; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); }
  header { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid var(--border); background: var(--card); gap: 10px; flex-wrap: wrap; }
  header h1 { margin: 0; font-size: 1.05rem; }
  nav { display: flex; gap: 6px; padding: 10px 20px; border-bottom: 1px solid var(--border); flex-wrap: wrap; background: #131722; }
  button { background: #212635; color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 0.84rem; }
  button:hover { border-color: var(--accent); }
  button.active { background: var(--accent); color: #0b0e14; border-color: var(--accent); font-weight: 600; }
  button.danger { border-color: var(--err); color: var(--err); }
  main { padding: 20px; max-width: 1180px; margin: 0 auto; }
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
  input, select { background: #10141e; color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 0.84rem; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .pet-card { display: grid; grid-template-columns: 240px 1fr; gap: 14px; background: var(--card2); border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  @media (max-width: 680px) { .pet-card { grid-template-columns: 1fr; } }
  .pet-gif { width: 100%; max-width: 240px; border-radius: 8px; border: 1px solid var(--border); image-rendering: pixelated; background: #0b0e14; }
  .log-box { background: #0b0e14; border: 1px solid var(--border); border-radius: 8px; padding: 10px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.78rem; max-height: 520px; overflow: auto; white-space: pre-wrap; word-break: break-all; line-height: 1.45; }
  .log-err { color: #ff7b72; }
  .log-warn { color: #e3b341; }
  .mini-bars { display: flex; align-items: flex-end; gap: 4px; height: 96px; padding-top: 8px; }
  .mini-bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; height: 100%; justify-content: flex-end; }
  .mini-bar { width: 100%; background: var(--accent); border-radius: 3px 3px 0 0; min-height: 2px; }
  .mini-bar-lbl { font-size: 0.68rem; color: var(--muted); }
</style>
</head>
<body>
<header>
  <h1>🤖 Discord Gemini Bot 管理ダッシュボード</h1>
  <div class="row">
    <span id="live-badge" class="badge ok">🟢 自動更新 接続中...</span>
    <span id="status-line" class="muted">読み込み中...</span>
    <button onclick="refreshAll()">🔄 更新</button>
  </div>
</header>
<nav>
  <button id="tab-overview" class="active" onclick="showTab('overview')">🩺 概要・障害監視</button>
  <button id="tab-usage" onclick="showTab('usage')">📊 API使用量・健全性</button>
  <button id="tab-pets" onclick="showTab('pets')">🐾 ペット＆殿堂入り</button>
  <button id="tab-community" onclick="showTab('community')">🏆 ランキング＆統計</button>
  <button id="tab-monitors" onclick="showTab('monitors')">📡 /monitor 一覧</button>
  <button id="tab-tasks" onclick="showTab('tasks')">⏰ タスク・ミュート</button>
  <button id="tab-logs" onclick="showTab('logs')">🪵 ログビューア</button>
</nav>
<main id="app"></main>
<script>
const token = new URLSearchParams(location.search).get("token") || "";
let activeTab = "overview";
let selectedMonth = "";
let selectedGuildId = "";
let logLevel = "WARN";
let logDate = "";
let logLines = 50;
let gifCacheBust = Date.now();
const state = {
  overview: null,
  usage: null,
  pets: null,
  community: null,
  monitors: null,
  tasks: null,
  logs: null,
};

function withToken(path) {
  if (!token) return path;
  const sep = path.includes("?") ? "&" : "?";
  return path + sep + "token=" + encodeURIComponent(token);
}

async function api(path, opts = {}) {
  const res = await fetch(withToken(path), opts);
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}

function showTab(tab) {
  activeTab = tab;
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

    const [overview, usage, pets, community, monitors, tasks, logs] = await Promise.all([
      api("/api/overview"),
      api("/api/usage" + qMonth),
      api("/api/pets"),
      api("/api/community" + qGuild),
      api("/api/monitors"),
      api("/api/tasks"),
      api("/api/logs?" + logParams.toString()),
    ]);
    state.overview = overview;
    state.usage = usage;
    state.pets = pets;
    state.community = community;
    state.monitors = monitors;
    state.tasks = tasks;
    state.logs = logs;
    if (!selectedGuildId && community.selectedGuildId) {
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
  return (
    '<div class="grid">' +
      '<div class="card"><div class="muted">稼働時間</div><div class="kpi">' + Math.floor(o.uptimeSec / 60) + ' 分</div></div>' +
      '<div class="card"><div class="muted">メモリ (RSS / Heap)</div><div class="kpi">' + o.memoryMb.rss + ' / ' + o.memoryMb.heapUsed + ' MB</div></div>' +
      '<div class="card"><div class="muted">参加サーバー / Ping</div><div class="kpi">' + o.client.guilds + ' / ' + o.client.pingMs + ' ms</div></div>' +
      '<div class="card"><div class="muted">稼働スケジューラ</div><div class="kpi">' + o.schedulers.length + ' 件</div></div>' +
    '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between"><h2>🔌 外部 API サーキットブレーカー</h2><button onclick="resetBreaker()">全リセット</button></div>' +
    '<table><thead><tr><th>キー</th><th>状態</th><th>失敗 / スキップ</th><th>直近エラー</th><th>操作</th></tr></thead><tbody>' + cbRows + '</tbody></table></div>' +
    '<div class="card"><h2>⏱️ 稼働中スケジューラ</h2><div class="muted">' + o.schedulers.map((s) => esc(s.name) + ' (' + Math.round(s.intervalMs / 1000) + 's)').join(" / ") + '</div></div>'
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

  const h = u.healthSummary;
  const healthHtml = !h
    ? '<div class="muted">この月の健全性データはまだありません</div>'
    : '<div class="grid">' +
        '<div><div class="muted">成功率</div><div class="kpi">' + h.successRate + '%</div><div class="muted">成功 ' + h.successCount + ' / エラー ' + h.errorCount + '</div></div>' +
        '<div><div class="muted">平均 / P95 応答</div><div class="kpi">' + h.avgLatencyMs + ' / ' + h.p95LatencyMs + ' ms</div><div class="muted">最遅: ' + h.maxLatencyMs + ' ms (' + esc(h.maxLatencyFeature || "-") + ')</div></div>' +
        '<div><div class="muted">エラー内訳</div><div class="muted">429: ' + h.errorsByType.rate_limit + ' / 503: ' + h.errorsByType.overloaded + ' / Timeout: ' + h.errorsByType.timeout + ' / 他: ' + h.errorsByType.other + '</div></div>' +
        '<div><div class="muted">フォールバック</div><div class="kpi">' + h.fallbackCount + ' 回</div><div class="muted">' + esc(h.topFallbackRoute || "切替なし") + '</div></div>' +
      '</div>';

  return (
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row"><strong>対象月:</strong><select onchange="selectedMonth=this.value;refreshAll()">' + opts + '</select></div>' +
      '<div class="row"><strong>月間予算 (JPY):</strong><input id="budget-input" type="number" min="0" value="' + (u.budgetJpy ?? "") + '" placeholder="未設定" /><button onclick="saveBudget()">保存</button></div>' +
    '</div>' +
    '<div class="grid">' +
      '<div class="card"><div class="muted">リクエスト数</div><div class="kpi">' + u.total.requests.toLocaleString() + '</div></div>' +
      '<div class="card"><div class="muted">総トークン</div><div class="kpi">' + u.total.totalTokens.toLocaleString() + '</div></div>' +
      '<div class="card"><div class="muted">概算コスト</div><div class="kpi">¥' + u.costJpy.toLocaleString() + ' <span class="muted">($' + u.costUsd.toFixed(4) + ')</span></div></div>' +
    '</div>' +
    (u.budgetJpy ? '<div class="card"><div class="muted">月間予算進捗: ¥' + u.costJpy.toLocaleString() + ' / ¥' + u.budgetJpy.toLocaleString() + ' (' + u.budgetPercent + '%)</div><div class="bar-bg"><div class="bar-fill ' + budgetClass + '" style="width:' + pct + '%"></div></div></div>' : '') +
    '<div class="card"><h3>⚖️ 入力 / 出力トークン比率</h3><div class="muted">入力 ' + inPct + '% (' + u.total.promptTokens.toLocaleString() + ') / 出力 ' + outPct + '% (' + u.total.candidatesTokens.toLocaleString() + ')</div><div class="split-bar"><div class="split-in" style="width:' + inPct + '%"></div><div class="split-out" style="width:' + outPct + '%"></div></div></div>' +
    '<div class="card"><h2>🩺 API 健全性レポート</h2>' + healthHtml + '</div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🧠 モデル別内訳</h2><table><thead><tr><th>モデル</th><th>回数</th><th>トークン</th><th>コスト</th></tr></thead><tbody>' + modelRows + '</tbody></table></div>' +
      '<div class="card"><h2>🔥 1回あたり重い機能 Top 5</h2><table><thead><tr><th>機能</th><th>回数</th><th>平均</th><th>合計</th></tr></thead><tbody>' + featureRows + '</tbody></table></div>' +
    '</div>' +
    '<div class="card"><h2>📈 直近 6 ヶ月トレンド</h2><table><thead><tr><th>月</th><th>回数</th><th>総トークン</th><th>概算コスト</th></tr></thead><tbody>' + trendRows + '</tbody></table></div>'
  );
}

function renderPets() {
  const data = state.pets;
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

function renderCommunity() {
  const c = state.community;
  if (c.guilds.length === 0) {
    return '<div class="card muted">サーバーのランキング・統計データはまだありません</div>';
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

  return (
    '<div class="card row"><strong>対象サーバー:</strong><select onchange="selectedGuildId=this.value;refreshAll()">' + opts + '</select><span class="muted">直近14日間 合計発言: ' + c.totalMessages14d.toLocaleString() + '件</span></div>' +
    '<div class="card"><h2>📈 直近 14 日間の日別発言アクティビティ</h2><div class="mini-bars">' + bars + '</div></div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🪙 コイン富豪 Top 10</h2><table><thead><tr><th>ユーザー</th><th>所持コイン</th><th>累計獲得</th></tr></thead><tbody>' + coinRows + '</tbody></table></div>' +
      '<div class="card"><h2>⭐ XP レベル Top 10</h2><table><thead><tr><th>ユーザー</th><th>レベル</th><th>総XP</th></tr></thead><tbody>' + xpRows + '</tbody></table></div>' +
    '</div>'
  );
}

function renderMonitors() {
  const m = state.monitors;
  return Object.entries(m).map(([kind, items]) => {
    const body = items.length === 0
      ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
      : items.map((it) => '<tr><td>' + esc(it.label) + '</td><td class="muted">' + esc(it.detail) + '</td><td class="muted">' + esc(it.channelId) + '</td><td><button class="danger" onclick="removeMonitor(\\'' + esc(kind) + '\\',\\'' + esc(it.id) + '\\')">削除</button></td></tr>').join("");
    return '<div class="card"><h3>📡 ' + esc(kind) + ' (' + items.length + '件)</h3><table><thead><tr><th>対象</th><th>詳細</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }).join("");
}

function renderTasks() {
  const t = state.tasks;
  const remRows = t.reminders.length === 0
    ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
    : t.reminders.map((r) => '<tr><td>' + esc(r.message) + '</td><td class="muted">' + new Date(r.fireAt).toLocaleString() + (r.repeatLabel ? ' (' + esc(r.repeatLabel) + ')' : '') + '</td><td class="muted">' + esc(r.channelId) + '</td><td><button class="danger" onclick="removeTask(\\'reminder\\',\\'' + esc(r.id) + '\\')">削除</button></td></tr>').join("");
  const digRows = t.digests.length === 0
    ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
    : t.digests.map((d) => '<tr><td>' + esc(d.time) + ' / ' + esc(d.topic) + '</td><td class="muted">' + esc(d.location || "-") + '</td><td class="muted">' + esc(d.channelId) + '</td><td><button class="danger" onclick="removeTask(\\'digest\\',\\'' + esc(d.channelId) + '\\')">解除</button></td></tr>').join("");
  const muteRows = t.mutedChannels.length === 0
    ? '<tr><td colspan="2" class="muted">ミュート中のチャンネルはありません</td></tr>'
    : t.mutedChannels.map((ch) => '<tr><td><code>' + esc(ch) + '</code></td><td><button class="danger" onclick="removeTask(\\'mute\\',\\'' + esc(ch) + '\\')">ミュート解除</button></td></tr>').join("");

  return (
    '<div class="card"><h2>⏰ リマインダー (' + t.reminders.length + '件)</h2><table><thead><tr><th>内容</th><th>通知予定</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + remRows + '</tbody></table></div>' +
    '<div class="card"><h2>🗞️ デイリーダイジェスト (' + t.digests.length + '件)</h2><table><thead><tr><th>時刻・テーマ</th><th>地域</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + digRows + '</tbody></table></div>' +
    '<div class="card"><h2>🔕 ミュート中チャンネル (' + t.mutedChannels.length + '件)</h2><table><thead><tr><th>チャンネルID</th><th>操作</th></tr></thead><tbody>' + muteRows + '</tbody></table></div>'
  );
}

function renderLogs() {
  const l = state.logs;
  const dateOpts = ['<option value="">最新ログ</option>']
    .concat(l.files.map((f) => {
      const key = f.replace(/\\.log$/, "");
      return '<option value="' + esc(key) + '"' + (key === logDate ? ' selected' : '') + '>' + esc(f) + '</option>';
    })).join("");
  const formatted = l.lines.length === 0
    ? '<span class="muted">該当するログ行はありません。</span>'
    : l.lines.map((line) => {
        const cls = line.includes("[ERROR]") ? "log-err" : line.includes("[WARN]") ? "log-warn" : "";
        return '<div class="' + cls + '">' + esc(line) + '</div>';
      }).join("");
  return (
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
      '</div>' +
      '<div class="muted">' + esc(l.fileName || "ログなし") + ' (ERROR ' + l.errorCount + ' / WARN ' + l.warnCount + ')</div>' +
    '</div>' +
    '<div class="log-box">' + formatted + '</div>'
  );
}

function render() {
  const el = document.getElementById("app");
  if (!state.overview) { el.innerHTML = '<div class="card">読み込み中...</div>'; return; }
  if (activeTab === "overview") el.innerHTML = renderOverview();
  else if (activeTab === "usage") el.innerHTML = renderUsage();
  else if (activeTab === "pets") el.innerHTML = renderPets();
  else if (activeTab === "community") el.innerHTML = renderCommunity();
  else if (activeTab === "monitors") el.innerHTML = renderMonitors();
  else if (activeTab === "tasks") el.innerHTML = renderTasks();
  else el.innerHTML = renderLogs();
}

refreshAll();

// Server-Sent Events (SSE) で変更を検知したら自動更新
let sseConnected = false;
let pendingRefreshAfterEdit = false;

function scheduleAutoRefresh() {
  const activeEl = document.activeElement;
  if (activeEl && activeEl.id === "budget-input") {
    pendingRefreshAfterEdit = true;
    return;
  }
  refreshAll();
}

document.addEventListener("focusout", (ev) => {
  if (pendingRefreshAfterEdit && ev.target && ev.target.id === "budget-input") {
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
</script>
</body>
</html>`;
