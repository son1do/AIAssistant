import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { externalApiBreaker } from "../discord/circuitBreaker.js";
import {
  applyPetDecay,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_PERSONALITY_INFO,
  PET_SPECIES_LABELS,
  PET_WEATHER_INFO,
} from "../discord/petManager.js";
import { getRegisteredSchedulers } from "../discord/schedulerRegistry.js";
import {
  estimateUsageCostUsd,
  formatMonthKey,
  getPreviousMonthKeyFromStr,
} from "../discord/usage.js";
import {
  clearUsageBudgetConfig,
  getAllGitHubWatches,
  getAllGuildPets,
  getAllMonthlyUsage,
  getAllPriceAlerts,
  getAllQuakeAlerts,
  getAllRssSubscriptions,
  getAllSteamWatches,
  getAllTrainAlerts,
  getAllWatchSubscriptions,
  getAllWeatherAlerts,
  getMonthlyUsage,
  getUsageBudgetConfig,
  removeChannelQuakeAlert,
  removeChannelWeatherAlert,
  removeGitHubWatch,
  removePriceAlert,
  removeRssSubscription,
  removeSteamWatch,
  removeTrainAlert,
  removeWatchSubscription,
  setUsageBudgetConfig,
} from "../state.js";
import { subscribeStateChange } from "../state/persistence.js";

const USD_TO_JPY = 150;
const MAX_BODY_BYTES = 64 * 1024;

export interface DashboardOptions {
  port: number;
  host?: string;
  token?: string;
  getClientStats?: () => {
    guilds: number;
    pingMs: number;
    botTag?: string;
  };
}

export interface RunningDashboardServer {
  server: http.Server;
  url: string;
  port: number;
  close(): Promise<void>;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function checkAuth(
  req: IncomingMessage,
  url: URL,
  token?: string,
): boolean {
  if (!token) return true;
  const authHeader = req.headers.authorization;
  if (authHeader === `Bearer ${token}`) return true;
  if (url.searchParams.get("token") === token) return true;
  return false;
}

function buildUsageResponse(monthParam?: string | null) {
  const currentMonth = formatMonthKey(new Date());
  const monthKey =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonth;
  const bucket = getMonthlyUsage(monthKey);
  const costUsd = estimateUsageCostUsd(bucket);
  const costJpy = Math.round(costUsd * USD_TO_JPY);
  const budget = getUsageBudgetConfig();

  // 直近6ヶ月トレンド
  const recentMonths: string[] = [];
  let cursor = monthKey;
  for (let i = 0; i < 6; i++) {
    recentMonths.unshift(cursor);
    cursor = getPreviousMonthKeyFromStr(cursor);
  }
  const trend = recentMonths.map((mk) => {
    const b = getMonthlyUsage(mk);
    const usd = estimateUsageCostUsd(b);
    return {
      month: mk,
      requests: b.requests,
      totalTokens: b.totalTokens,
      costUsd: Number(usd.toFixed(4)),
      costJpy: Math.round(usd * USD_TO_JPY),
    };
  });

  const availableMonths = [
    ...new Set([currentMonth, ...getAllMonthlyUsage().map(([m]) => m)]),
  ].sort((a, b) => b.localeCompare(a));

  return {
    monthKey,
    availableMonths,
    total: {
      requests: bucket.requests,
      promptTokens: bucket.promptTokens,
      candidatesTokens: bucket.candidatesTokens,
      totalTokens: bucket.totalTokens,
    },
    costUsd: Number(costUsd.toFixed(4)),
    costJpy,
    budgetJpy: budget?.monthlyBudgetJpy ?? null,
    budgetPercent:
      budget && budget.monthlyBudgetJpy > 0
        ? Math.round((costJpy / budget.monthlyBudgetJpy) * 100)
        : null,
    byModel: bucket.byModel,
    byFeature: bucket.byFeature ?? {},
    health: bucket.health ?? null,
    trend,
  };
}

function buildPetsResponse() {
  const now = Date.now();
  return getAllGuildPets().map((raw) => {
    const pet = applyPetDecay(raw, now);
    const level = getPetLevelFromXp(pet.xp);
    const stage = getPetStageInfo(pet.species, level, pet.evolutionRoute);
    const personality = determinePetPersonality(pet);
    const personalityMeta = PET_PERSONALITY_INFO[personality];
    const weatherMeta = pet.weatherCondition
      ? PET_WEATHER_INFO[pet.weatherCondition]
      : null;
    return {
      guildId: pet.guildId,
      name: pet.name,
      species: pet.species,
      speciesLabel: PET_SPECIES_LABELS[pet.species],
      shiny: Boolean(pet.isShiny),
      level,
      xp: pet.xp,
      stageTitle: `${stage.emoji} ${stage.title}`,
      hunger: pet.hunger,
      happiness: pet.happiness,
      cleanliness: pet.cleanliness,
      isSick: Boolean(pet.isSick),
      personality: `${personalityMeta.emoji} ${personalityMeta.name}`,
      weather: weatherMeta ? `${weatherMeta.emoji} ${weatherMeta.label}` : "未設定",
      inAdventure: Boolean(pet.activeAdventure),
      adventureEndsAt: pet.activeAdventure?.endsAt ?? null,
    };
  });
}

function buildMonitorsResponse() {
  return {
    watch: getAllWatchSubscriptions().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      label: `[${s.platform}] ${s.displayName} (${s.targetId})`,
      detail: s.includeShorts === false ? "Shorts除外" : "全動画",
    })),
    github: getAllGitHubWatches().map((g) => ({
      id: g.id,
      channelId: g.channelId,
      label: `${g.repo} (${g.mode})`,
      detail: g.lastItemId ?? "未同期",
    })),
    rss: getAllRssSubscriptions().map((r) => ({
      id: r.id,
      channelId: r.channelId,
      label: r.title || r.feedUrl,
      detail: r.feedUrl,
    })),
    steam: getAllSteamWatches().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      label: `${s.name} (AppID: ${s.appId})`,
      detail:
        s.lastDiscountPercent !== undefined
          ? `-${s.lastDiscountPercent}%`
          : "監視中",
    })),
    weather: getAllWeatherAlerts().map((w) => ({
      id: w.channelId,
      channelId: w.channelId,
      label: w.areaName,
      detail: `朝予報: ${w.morningReportHour ?? 7}時`,
    })),
    quake: getAllQuakeAlerts().map((q) => ({
      id: q.channelId,
      channelId: q.channelId,
      label: `震度${q.minScale / 10}以上`,
      detail: q.prefectureFilter || "全国",
    })),
    train: getAllTrainAlerts().map((t) => ({
      id: t.id,
      channelId: t.channelId,
      label: t.lineName,
      detail: t.commuteOnly ? "朝のみ(6-10時)" : "終日",
    })),
    price: getAllPriceAlerts().map((p) => ({
      id: p.id,
      channelId: p.channelId,
      label: `${p.displayName} (${p.symbol})`,
      detail: `${p.targetPrice} ${p.currency} ${p.direction === "above" ? "以上" : "以下"}`,
    })),
  };
}

function deleteMonitorEntry(kind: string, id: string): boolean {
  switch (kind) {
    case "watch":
      return Boolean(removeWatchSubscription(id));
    case "github":
      return Boolean(removeGitHubWatch(id));
    case "rss":
      return Boolean(removeRssSubscription(id));
    case "steam":
      return Boolean(removeSteamWatch(id));
    case "weather":
      return removeChannelWeatherAlert(id);
    case "quake":
      return removeChannelQuakeAlert(id);
    case "train":
      return Boolean(removeTrainAlert(id));
    case "price":
      return Boolean(removePriceAlert(id));
    default:
      return false;
  }
}

const DASHBOARD_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Discord Gemini Bot — 管理ダッシュボード</title>
<style>
  :root { color-scheme: dark; --bg: #0f1117; --card: #181c26; --border: #2a3040; --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff; --ok: #3fb950; --warn: #d29922; --err: #f85149; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); }
  header { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid var(--border); background: var(--card); }
  header h1 { margin: 0; font-size: 1.05rem; }
  nav { display: flex; gap: 8px; padding: 12px 20px; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
  button { background: #212635; color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 0.85rem; }
  button:hover { border-color: var(--accent); }
  button.active { background: var(--accent); color: #0b0e14; border-color: var(--accent); font-weight: 600; }
  button.danger { border-color: var(--err); color: var(--err); }
  main { padding: 20px; max-width: 1100px; margin: 0 auto; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 16px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 14px; }
  .card h2, .card h3 { margin: 0 0 10px; font-size: 0.95rem; }
  .kpi { font-size: 1.4rem; font-weight: 700; }
  .muted { color: var(--muted); font-size: 0.82rem; }
  table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
  th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--border); }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; }
  .badge.ok { background: rgba(63,185,80,.18); color: var(--ok); }
  .badge.open { background: rgba(248,81,73,.18); color: var(--err); }
  .bar-bg { width: 100%; height: 10px; background: #262c3a; border-radius: 999px; overflow: hidden; margin: 6px 0; }
  .bar-fill { height: 100%; background: var(--accent); }
  input, select { background: #10141e; color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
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
  <button id="tab-usage" onclick="showTab('usage')">📊 API使用量・予算</button>
  <button id="tab-pets" onclick="showTab('pets')">🐾 ペット一覧</button>
  <button id="tab-monitors" onclick="showTab('monitors')">📡 /monitor 登録一覧</button>
</nav>
<main id="app"></main>
<script>
const token = new URLSearchParams(location.search).get("token") || "";
let activeTab = "overview";
let selectedMonth = "";
const state = { overview: null, usage: null, pets: null, monitors: null };

async function api(path, opts = {}) {
  const sep = path.includes("?") ? "&" : "?";
  const url = token ? path + sep + "token=" + encodeURIComponent(token) : path;
  const res = await fetch(url, opts);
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

async function refreshAll() {
  try {
    const q = selectedMonth ? "?month=" + encodeURIComponent(selectedMonth) : "";
    const [overview, usage, pets, monitors] = await Promise.all([
      api("/api/overview"),
      api("/api/usage" + q),
      api("/api/pets"),
      api("/api/monitors"),
    ]);
    state.overview = overview;
    state.usage = usage;
    state.pets = pets;
    state.monitors = monitors;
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

function render() {
  const el = document.getElementById("app");
  if (!state.overview) { el.innerHTML = '<div class="card">読み込み中...</div>'; return; }

  if (activeTab === "overview") {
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
    el.innerHTML =
      '<div class="grid">' +
        '<div class="card"><div class="muted">稼働時間</div><div class="kpi">' + Math.floor(o.uptimeSec / 60) + ' 分</div></div>' +
        '<div class="card"><div class="muted">メモリ (RSS / Heap)</div><div class="kpi">' + o.memoryMb.rss + ' / ' + o.memoryMb.heapUsed + ' MB</div></div>' +
        '<div class="card"><div class="muted">参加サーバー / Ping</div><div class="kpi">' + o.client.guilds + ' / ' + o.client.pingMs + ' ms</div></div>' +
        '<div class="card"><div class="muted">稼働スケジューラ</div><div class="kpi">' + o.schedulers.length + ' 件</div></div>' +
      '</div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h2>🔌 外部 API サーキットブレーカー</h2><button onclick="resetBreaker()">全リセット</button></div>' +
      '<table><thead><tr><th>キー</th><th>状態</th><th>失敗 / スキップ</th><th>直近エラー</th><th>操作</th></tr></thead><tbody>' + cbRows + '</tbody></table></div>' +
      '<div class="card"><h2>⏱️ 稼働中スケジューラ</h2><div class="muted">' + o.schedulers.map((s) => esc(s.name) + ' (' + Math.round(s.intervalMs / 1000) + 's)').join(" / ") + '</div></div>';
    return;
  }

  if (activeTab === "usage") {
    const u = state.usage;
    const opts = u.availableMonths.map((m) => '<option value="' + esc(m) + '"' + (m === u.monthKey ? " selected" : "") + '>' + esc(m) + '</option>').join("");
    const pct = u.budgetPercent != null ? Math.min(100, u.budgetPercent) : 0;
    const trendRows = u.trend.map((t) => '<tr><td>' + esc(t.month) + '</td><td>' + t.requests + '回</td><td>' + t.totalTokens.toLocaleString() + '</td><td>$' + t.costUsd.toFixed(4) + ' (¥' + t.costJpy.toLocaleString() + ')</td></tr>').join("");
    el.innerHTML =
      '<div class="card row" style="justify-content:space-between">' +
        '<div class="row"><strong>対象月:</strong><select onchange="selectedMonth=this.value;refreshAll()">' + opts + '</select></div>' +
        '<div class="row"><strong>月間予算 (JPY):</strong><input id="budget-input" type="number" min="0" value="' + (u.budgetJpy ?? "") + '" placeholder="未設定" /><button onclick="saveBudget()">保存</button></div>' +
      '</div>' +
      '<div class="grid">' +
        '<div class="card"><div class="muted">リクエスト数</div><div class="kpi">' + u.total.requests.toLocaleString() + '</div></div>' +
        '<div class="card"><div class="muted">総トークン</div><div class="kpi">' + u.total.totalTokens.toLocaleString() + '</div></div>' +
        '<div class="card"><div class="muted">概算コスト</div><div class="kpi">¥' + u.costJpy.toLocaleString() + ' <span class="muted">($' + u.costUsd.toFixed(4) + ')</span></div></div>' +
      '</div>' +
      (u.budgetJpy ? '<div class="card"><div class="muted">月間予算進捗: ¥' + u.costJpy.toLocaleString() + ' / ¥' + u.budgetJpy.toLocaleString() + ' (' + u.budgetPercent + '%)</div><div class="bar-bg"><div class="bar-fill" style="width:' + pct + '%"></div></div></div>' : '') +
      '<div class="card"><h2>📈 直近 6 ヶ月トレンド</h2><table><thead><tr><th>月</th><th>回数</th><th>総トークン</th><th>概算コスト</th></tr></thead><tbody>' + trendRows + '</tbody></table></div>';
    return;
  }

  if (activeTab === "pets") {
    const rows = state.pets.length === 0
      ? '<tr><td colspan="6" class="muted">育成中のペットはいません</td></tr>'
      : state.pets.map((p) => '<tr>' +
          '<td>' + esc(p.name) + (p.shiny ? ' ✨' : '') + '<div class="muted">' + esc(p.guildId) + '</div></td>' +
          '<td>' + esc(p.speciesLabel) + ' / ' + esc(p.stageTitle) + '</td>' +
          '<td>Lv.' + p.level + ' (' + p.xp + ' XP)</td>' +
          '<td>🍖' + p.hunger + ' / 💖' + p.happiness + ' / ✨' + p.cleanliness + (p.isSick ? ' 🤒' : '') + '</td>' +
          '<td>' + esc(p.personality) + ' / ' + esc(p.weather) + '</td>' +
          '<td>' + (p.inAdventure ? '🎒 冒険中' : '🏠 在宅') + '</td>' +
        '</tr>').join("");
    el.innerHTML = '<div class="card"><h2>🐾 サーバー共有ペット一覧 (' + state.pets.length + '匹)</h2><table><thead><tr><th>名前 / Guild</th><th>種族・段階</th><th>レベル</th><th>状態</th><th>性格・天気</th><th>行動</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    return;
  }

  const m = state.monitors;
  const sections = Object.entries(m).map(([kind, items]) => {
    const body = items.length === 0
      ? '<tr><td colspan="4" class="muted">登録なし</td></tr>'
      : items.map((it) => '<tr><td>' + esc(it.label) + '</td><td class="muted">' + esc(it.detail) + '</td><td class="muted">' + esc(it.channelId) + '</td><td><button class="danger" onclick="removeMonitor(\\'' + esc(kind) + '\\',\\'' + esc(it.id) + '\\')">削除</button></td></tr>').join("");
    return '<div class="card"><h3>📡 ' + esc(kind) + ' (' + items.length + '件)</h3><table><thead><tr><th>対象</th><th>詳細</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }).join("");
  el.innerHTML = sections;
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
  const url = token ? "/api/events?token=" + encodeURIComponent(token) : "/api/events";
  const es = new EventSource(url);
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

export interface DashboardServerHandle {
  server: http.Server;
  dispose(): void;
}

export function createDashboardServer(
  options: Omit<DashboardOptions, "port" | "host">,
): DashboardServerHandle {
  const sseClients = new Set<ServerResponse>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingReason = "state";

  const broadcastUpdate = (reason: string) => {
    pendingReason = reason;
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      const payload = `event: update\ndata: ${JSON.stringify({ reason: pendingReason, ts: Date.now() })}\n\n`;
      for (const clientRes of [...sseClients]) {
        try {
          clientRes.write(payload);
        } catch {
          sseClients.delete(clientRes);
        }
      }
    }, 200);
    debounceTimer.unref();
  };

  const unsubState = subscribeStateChange(() => broadcastUpdate("state"));
  const unsubBreaker = externalApiBreaker.subscribe(() =>
    broadcastUpdate("circuit-breaker"),
  );
  const keepAliveTimer = setInterval(() => {
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(": keepalive\n\n");
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }, 25_000);
  keepAliveTimer.unref();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (url.pathname.startsWith("/api/") && !checkAuth(req, url, options.token)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }

      if (method === "GET" && url.pathname === "/api/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(DASHBOARD_HTML);
        return;
      }

      if (method === "GET" && url.pathname === "/api/overview") {
        const mem = process.memoryUsage();
        const clientStats = options.getClientStats?.() ?? {
          guilds: 0,
          pingMs: -1,
        };
        sendJson(res, 200, {
          pid: process.pid,
          nodeVersion: process.version,
          uptimeSec: Math.floor(process.uptime()),
          memoryMb: {
            rss: Number((mem.rss / 1024 / 1024).toFixed(1)),
            heapUsed: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
          },
          client: clientStats,
          schedulers: getRegisteredSchedulers(),
          circuitBreakers: externalApiBreaker.getAllStatuses(),
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/usage") {
        sendJson(res, 200, buildUsageResponse(url.searchParams.get("month")));
        return;
      }

      if (method === "POST" && url.pathname === "/api/usage/budget") {
        const body = (await readJsonBody(req)) as {
          monthlyBudgetJpy?: number | null;
        };
        if (
          body.monthlyBudgetJpy === null ||
          body.monthlyBudgetJpy === undefined ||
          body.monthlyBudgetJpy <= 0
        ) {
          clearUsageBudgetConfig();
          sendJson(res, 200, { ok: true, budgetJpy: null });
          return;
        }
        const saved = setUsageBudgetConfig(Math.round(body.monthlyBudgetJpy));
        sendJson(res, 200, { ok: true, budgetJpy: saved.monthlyBudgetJpy });
        return;
      }

      if (method === "GET" && url.pathname === "/api/pets") {
        sendJson(res, 200, buildPetsResponse());
        return;
      }

      if (method === "GET" && url.pathname === "/api/monitors") {
        sendJson(res, 200, buildMonitorsResponse());
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/monitors/")) {
        const parts = url.pathname
          .slice("/api/monitors/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [kind, id] = parts;
        if (!kind || !id) {
          sendJson(res, 400, { error: "Invalid monitor target" });
          return;
        }
        const removed = deleteMonitorEntry(kind, id);
        sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
        return;
      }

      if (method === "POST" && url.pathname === "/api/circuit-breaker/reset") {
        const body = (await readJsonBody(req)) as { key?: string };
        externalApiBreaker.reset(body.key?.trim() || undefined);
        sendJson(res, 200, {
          ok: true,
          resetKey: body.key?.trim() || "all",
        });
        return;
      }

      sendJson(res, 404, { error: "Not Found" });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  const dispose = () => {
    unsubState();
    unsubBreaker();
    clearInterval(keepAliveTimer);
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  };

  return { server, dispose };
}

export async function startDashboardServer(
  options: DashboardOptions,
): Promise<RunningDashboardServer> {
  const host = options.host ?? "127.0.0.1";
  const { server, dispose } = createDashboardServer({
    token: options.token,
    getClientStats: options.getClientStats,
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort =
    addr && typeof addr === "object" ? addr.port : options.port;
  const url = `http://${host}:${boundPort}`;

  return {
    server,
    url,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve) => {
        dispose();
        server.close(() => resolve());
      }),
  };
}
