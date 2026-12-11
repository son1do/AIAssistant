import { DASHBOARD_STYLES } from "./styles.js";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface DjShareOgpInfo {
  title: string;
  description: string;
  siteName?: string;
  imageUrl?: string;
  url?: string;
  themeColor?: string;
}

function buildOgpMetaTags(ogp?: DjShareOgpInfo): string {
  if (!ogp) return "";
  const lines: string[] = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtml(ogp.siteName || "Discord Gemini Bot · Web DJ")}" />`,
    `<meta property="og:title" content="${escapeHtml(ogp.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(ogp.description)}" />`,
    `<meta name="description" content="${escapeHtml(ogp.description)}" />`,
    `<meta name="twitter:card" content="${ogp.imageUrl ? "summary_large_image" : "summary"}" />`,
  ];
  if (ogp.url) {
    lines.push(`<meta property="og:url" content="${escapeHtml(ogp.url)}" />`);
  }
  if (ogp.imageUrl) {
    lines.push(`<meta property="og:image" content="${escapeHtml(ogp.imageUrl)}" />`);
  }
  return lines.join("\n");
}

/**
 * Discord 等の OGP クローラー向けにメタタグのみを返す軽量プレビュー HTML（トークン・操作 UI なし）
 */
export function buildGuildDjOgpPreviewHtml(ogp: DjShareOgpInfo): string {
  const color = escapeHtml(ogp.themeColor || "#1db954");
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<meta name="theme-color" content="${color}" />
<title>${escapeHtml(ogp.title)}</title>
${buildOgpMetaTags(ogp)}
</head>
<body><p>${escapeHtml(ogp.title)} — ${escapeHtml(ogp.description)}</p></body>
</html>`;
}

/**
 * 特定ギルド専用の共有 Web DJ ブース HTML を生成する。
 * 管理ダッシュボードの他タブや他ギルドの情報は一切含まない。
 */
export function buildGuildDjShareHtml(
  guildId: string,
  guildName: string,
  ogp?: DjShareOgpInfo,
): string {
  const safeGuildName = escapeHtml(guildName || guildId);
  const jsonGuildId = JSON.stringify(guildId);
  const jsonGuildName = JSON.stringify(guildName || guildId);
  const themeColor = escapeHtml(ogp?.themeColor || "#1db954");

  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="${themeColor}" />
<title>🎵 ${safeGuildName} — Web DJ ブース</title>
${buildOgpMetaTags(ogp)}
${DASHBOARD_STYLES}
<style>
  body { margin: 0; background: var(--bg); color: var(--fg); }
  .dj-share-wrap { max-width: 1040px; margin: 0 auto; padding: 14px 14px 48px; }
  .dj-share-header { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:12px; padding:10px 14px; border-radius:12px; background:var(--card); border:1px solid var(--border); }
  .dj-share-brand { display:flex; align-items:center; gap:10px; min-width:0; }
  .dj-share-title { font-size:1.05rem; font-weight:800; margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
</style>
</head>
<body>
<div id="toast-container" class="toast-container" aria-live="polite" aria-atomic="false"></div>
<div class="dj-share-wrap">
  <header class="dj-share-header">
    <div class="dj-share-brand">
      <span style="font-size:1.35rem">🎵</span>
      <div style="min-width:0">
        <h1 class="dj-share-title" id="dj-guild-title">${safeGuildName} — Web DJ ブース</h1>
        <div class="muted" style="font-size:0.74rem" id="dj-status-line">読み込み中...</div>
      </div>
    </div>
    <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
      <input id="dj-nickname-input" type="text" maxlength="24" placeholder="👤 あなたの名前" title="設定するとリクエストした曲に名前が表示されます" style="width:130px;padding:4px 9px;font-size:0.78rem;border-radius:999px" onchange="saveDjNickname(this.value)" />
      <span id="dj-vc-badge" class="badge warn">⚪ 確認中...</span>
      <button type="button" id="dj-theme-btn" onclick="toggleDjTheme()">☀️ ライト</button>
      <button type="button" onclick="refreshDjState(true)">🔄 更新</button>
    </div>
  </header>
  <main id="dj-app"><div class="card"><div class="muted">読み込み中...</div></div></main>
</div>
<script>
const GUILD_ID = ${jsonGuildId};
const INITIAL_GUILD_NAME = ${jsonGuildName};
const TOKEN_STORAGE_KEY = "dj-share-token:" + GUILD_ID;

const djToken = (() => {
  try {
    const q = new URLSearchParams(location.search).get("token") || "";
    if (q) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, q);
      if (typeof history !== "undefined" && typeof history.replaceState === "function") {
        const clean = new URL(location.href);
        clean.searchParams.delete("token");
        history.replaceState(null, "", clean.pathname + clean.search + clean.hash);
      }
      return q;
    }
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return new URLSearchParams(location.search).get("token") || "";
  }
})();

let djState = null;
let djFetchedAt = 0;
let djPanelSection = "";
let djSeeking = false;
let djEndedSyncTrackId = "";
let djDragIndex = -1;
let djSearching = false;
let djSearchResults = [];
let djUploading = false;
let djImportingPl = false;
let djAiDjLoading = false;
let djAiDjMood = "";
let djAiDjTracks = [];
let djTriviaLoading = false;
let djTriviaData = null;
let djSelectedVcId = "";
let djJoiningVc = false;
let djLyricsLoading = false;
let djLyricsData = null;
let djAdding = false;
let djAddingLabel = "";
let djUpNextLoading = false;
let djUpNextData = null;
let djUpNextRequestedKey = "";
let djUpNextEnabled = (() => {
  try {
    return localStorage.getItem("dj-upnext-enabled") === "1";
  } catch {
    return false;
  }
})();

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtSec(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function fmtDb(v) {
  const n = Number(v || 0);
  return (n > 0 ? "+" + n : String(n)) + "dB";
}

function showToast(message, type) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const text = String(message || "").trim();
  if (!text) return;
  const kind = type || (text.includes("エラー") || text.includes("失敗") ? "err" : "ok");
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = text;
  el.onclick = () => el.remove();
  container.appendChild(el);
  while (container.children.length > 4) container.children[0].remove();
  setTimeout(() => { try { el.remove(); } catch {} }, kind === "err" ? 5000 : 3200);
}

function applyDjTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("dj-theme-btn");
  if (btn) btn.textContent = theme === "light" ? "🌙 ダーク" : "☀️ ライト";
  try { localStorage.setItem("dj-share-theme", theme); } catch {}
}
function toggleDjTheme() {
  const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  applyDjTheme(cur === "light" ? "dark" : "light");
}
try {
  const savedTheme = localStorage.getItem("dj-share-theme");
  if (savedTheme === "light" || savedTheme === "dark") applyDjTheme(savedTheme);
} catch {}

let djNickname = "";
try {
  djNickname = (localStorage.getItem("dj-share-nickname") || "").trim().slice(0, 24);
  const nickInput = document.getElementById("dj-nickname-input");
  if (nickInput && djNickname) nickInput.value = djNickname;
} catch {}

function saveDjNickname(val) {
  djNickname = String(val || "").trim().slice(0, 24);
  const nickInput = document.getElementById("dj-nickname-input");
  if (nickInput && nickInput.value !== djNickname) nickInput.value = djNickname;
  try {
    if (djNickname) localStorage.setItem("dj-share-nickname", djNickname);
    else localStorage.removeItem("dj-share-nickname");
  } catch {}
  showToast(djNickname ? "👤 名前を「" + djNickname + "」に設定しました" : "👤 名前設定を解除しました", "ok");
}

async function djApi(subpath, opts) {
  const headers = Object.assign(
    { Authorization: "Bearer " + djToken },
    (opts && opts.headers) || {},
  );
  const nextOpts = Object.assign({}, opts || {}, { headers });
  if (djNickname && nextOpts.method && nextOpts.method.toUpperCase() === "POST" && nextOpts.body) {
    try {
      if (typeof nextOpts.body === "string") {
        const parsed = JSON.parse(nextOpts.body);
        if (parsed && typeof parsed === "object" && !parsed.requestedBy) {
          parsed.requestedBy = djNickname;
          nextOpts.body = JSON.stringify(parsed);
        }
      } else if (typeof nextOpts.body === "object") {
        const cloned = Object.assign({}, nextOpts.body);
        if (!cloned.requestedBy) cloned.requestedBy = djNickname;
        nextOpts.body = JSON.stringify(cloned);
        if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
      }
    } catch {}
  } else if (nextOpts.body && typeof nextOpts.body === "object") {
    nextOpts.body = JSON.stringify(nextOpts.body);
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
  }
  const res = await fetch("/api/dj/" + encodeURIComponent(GUILD_ID) + subpath, nextOpts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || ("HTTP " + res.status));
  }
  return data;
}

function computeLiveElapsedSec(m) {
  if (!m || !m.current) return 0;
  const dur = Math.max(1, Number(m.activeDurationSec || m.current.durationSec || 1));
  const base = Math.max(0, Number(m.elapsedSec || 0));
  if (m.paused || !djFetchedAt) return Math.min(dur, Math.floor(base));
  const delta = Math.max(0, (Date.now() - djFetchedAt) / 1000);
  return Math.min(dur, Math.floor(base + delta));
}

function isEditingDjInput() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = String(el.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

async function refreshDjState(forceRender) {
  try {
    const data = await djApi("/state?clientId=" + encodeURIComponent(djClientId));
    djState = data;
    djFetchedAt = Date.now();
    djEndedSyncTrackId = "";
    const titleEl = document.getElementById("dj-guild-title");
    if (titleEl && data.guildName) titleEl.textContent = data.guildName + " — Web DJ ブース";
    const badgeEl = document.getElementById("dj-vc-badge");
    if (badgeEl) {
      badgeEl.className = "badge " + (data.connected ? "ok" : "warn");
      badgeEl.textContent = data.connected
        ? "🟢 VC接続中" + (data.voiceChannelName ? " (" + data.voiceChannelName + ")" : "")
        : "⚪ VC未接続";
    }
    const statusEl = document.getElementById("dj-status-line");
    if (statusEl) statusEl.textContent = "最終同期: " + new Date().toLocaleTimeString("ja-JP");
    if (forceRender || !isEditingDjInput()) {
      renderDj();
    }
    flushDjRecentReactions(data.music?.recentReactions);
  } catch (err) {
    const statusEl = document.getElementById("dj-status-line");
    if (statusEl) statusEl.textContent = "同期エラー: " + (err instanceof Error ? err.message : String(err));
    if (!djState) {
      document.getElementById("dj-app").innerHTML =
        '<div class="card"><h2>🔒 アクセスできません</h2><div class="muted">' +
        esc(err instanceof Error ? err.message : String(err)) +
        '（共有リンクが無効化されたか、期限切れの可能性があります）</div></div>';
    }
  }
}

async function djJoinVc() {
  const sel = document.getElementById("dj-vc-select");
  const channelId = String(sel?.value || djSelectedVcId || "").trim();
  if (!channelId) {
    showToast("接続先のボイスチャンネルを選択してください", "error");
    return;
  }
  djSelectedVcId = channelId;
  djJoiningVc = true;
  renderDj();
  try {
    const res = await djApi("/vc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "join", channelId }),
    });
    showToast("🔊 VC「" + (res?.voiceChannelName || channelId) + "」に接続しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("VC 接続エラー: " + (err instanceof Error ? err.message : String(err)), "error");
  } finally {
    djJoiningVc = false;
    renderDj();
  }
}

async function djLeaveVc() {
  try {
    await djApi("/vc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "leave" }),
    });
    showToast("👋 VC から切断しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("VC 切断エラー: " + (err instanceof Error ? err.message : String(err)), "error");
  }
}

async function djControl(action, extra) {
  try {
    const data = await djApi("/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ action }, extra || {})),
    });
    if (djState && data.music) {
      djState.music = data.music;
      djFetchedAt = Date.now();
      renderDj();
    } else {
      await refreshDjState(true);
    }
  } catch (err) {
    showToast("操作失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function djPlayQuery(rawQuery, displayLabel) {
  const query = String(rawQuery || "").trim();
  if (!query || djAdding) return;
  const label = String(displayLabel || query).slice(0, 60);
  djAdding = true;
  djAddingLabel = label;
  showToast("⏳ 曲を取得・デコード中: " + label, "ok");
  renderDj();
  try {
    const data = await djApi("/play", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    showToast("🎵 追加しました: " + (data.track?.title || query), "ok");
    djSearchResults = [];
    await refreshDjState(true);
  } catch (err) {
    showToast("再生エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djAdding = false;
    djAddingLabel = "";
    renderDj();
  }
}

async function djPlayInput() {
  if (djAdding) return;
  const input = document.getElementById("dj-query");
  const q = input ? input.value.trim() : "";
  if (!q) return;
  if (input) input.value = "";
  await djPlayQuery(q, q);
}

async function djSearchCandidates() {
  const q = document.getElementById("dj-query")?.value?.trim() || "";
  if (!q) { showToast("検索キーワードを入力してください", "err"); return; }
  djSearching = true;
  renderDj();
  try {
    const data = await djApi("/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q }),
    });
    djSearchResults = data.candidates || [];
    if (djSearchResults.length === 0) showToast("候補が見つかりませんでした", "err");
  } catch (err) {
    showToast("検索失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djSearching = false;
    renderDj();
  }
}

function djAiPreset(mood) {
  djAiDjMood = mood;
  const el = document.getElementById("dj-aidj-mood");
  if (el) el.value = mood;
}

async function djAiRun(mode, usePreviewTracks) {
  const mood = (document.getElementById("dj-aidj-mood")?.value || djAiDjMood || "").trim();
  const count = Number(document.getElementById("dj-aidj-count")?.value || 5);
  if (!mood && !usePreviewTracks) {
    showToast("気分・テーマを入力してください", "err");
    return;
  }
  djAiDjMood = mood;
  djAiDjLoading = true;
  renderDj();
  try {
    const payload = { mood, count, mode };
    if (usePreviewTracks && djAiDjTracks.length > 0) payload.tracks = djAiDjTracks;
    const data = await djApi("/ai-dj", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (Array.isArray(data.tracks)) djAiDjTracks = data.tracks;
    if (mode === "enqueue") {
      showToast("✨ " + (data.enqueuedCount || 0) + "曲をキューへ投入しました", "ok");
      await refreshDjState(true);
    } else if (mode === "save_playlist") {
      showToast("💾 プレイリストを保存しました", "ok");
      await refreshDjState(true);
    } else {
      showToast("✨ " + djAiDjTracks.length + "曲を選曲しました", "ok");
    }
  } catch (err) {
    showToast("AI オート DJ エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djAiDjLoading = false;
    renderDj();
  }
}

async function djFetchLyrics(force) {
  djLyricsLoading = true;
  renderDj();
  try {
    const data = await djApi("/lyrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: Boolean(force) }),
    });
    djLyricsData = data;
    if (data.found) {
      showToast("📝 歌詞を取得しました", "ok");
    } else {
      showToast("LRCLIB で歌詞が見つかりませんでした（外部検索リンクを表示します）", "ok");
    }
  } catch (err) {
    showToast("歌詞取得失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djLyricsLoading = false;
    renderDj();
  }
}

async function djFetchTrivia(force) {
  djTriviaLoading = true;
  renderDj();
  try {
    const data = await djApi("/trivia", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: Boolean(force) }),
    });
    djTriviaData = data;
  } catch (err) {
    showToast("解説取得失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djTriviaLoading = false;
    renderDj();
  }
}

async function djUploadAudio(file) {
  if (!file) return;
  if (file.size > 16 * 1024 * 1024) {
    showToast("16MB 以下の音声ファイルを選択してください", "err");
    return;
  }
  djUploading = true;
  renderDj();
  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(new Error("ファイル読み込み失敗"));
      reader.readAsDataURL(file);
    });
    const data = await djApi("/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, base64 }),
    });
    showToast("📂 再生キューへ追加: " + (data.track?.title || file.name), "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("アップロード失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djUploading = false;
    renderDj();
  }
}

async function djImportYtPlaylist(mode) {
  const urlVal = document.getElementById("dj-ytpl-url")?.value?.trim() || "";
  const nameVal = document.getElementById("dj-ytpl-name")?.value?.trim() || "";
  if (!urlVal) { showToast("YouTube 再生リスト URL を入力してください", "err"); return; }
  djImportingPl = true;
  renderDj();
  try {
    const data = await djApi("/import-playlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: urlVal, name: nameVal, mode }),
    });
    showToast(mode === "save" ? "💾 プレイリスト保存完了" : "▶️ " + (data.enqueuedCount || 0) + "曲を投入しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("取り込み失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djImportingPl = false;
    renderDj();
  }
}

async function djToggleFavorite(payload) {
  try {
    const body = typeof payload === "string" ? { key: payload } : payload;
    const res = await djApi("/favorite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    showToast(res.entry?.favorite ? "⭐ お気に入りに登録しました" : "☆ お気に入りを解除しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("お気に入り更新失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function djToggleCurrentFavorite() {
  const cur = djState?.music?.current;
  if (!cur) return;
  await djToggleFavorite({
    title: cur.title,
    artist: cur.artist,
    query: cur.url || (cur.artist ? cur.artist + " " + cur.title : cur.title),
    url: cur.url,
    durationSec: cur.durationSec,
  });
}

async function djSavePlaylist() {
  const name = document.getElementById("dj-pl-name")?.value?.trim() || "";
  const raw = document.getElementById("dj-pl-queries")?.value || "";
  const queries = raw.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
  if (!name || queries.length === 0) {
    showToast("プレイリスト名と曲リストを入力してください", "err");
    return;
  }
  try {
    await djApi("/playlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, queries }),
    });
    showToast("💾 プレイリストを保存しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("保存失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function djLoadPlaylist(playlistId) {
  if (djAdding) return;
  djAdding = true;
  djAddingLabel = "プレイリスト一括投入";
  showToast("⏳ プレイリストの曲を順番に取得・キュー追加中...", "ok");
  renderDj();
  try {
    const data = await djApi("/playlists/load", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playlistId }),
    });
    showToast("▶️ " + (data.enqueuedCount || 0) + "曲をキューへ投入しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("投入失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djAdding = false;
    djAddingLabel = "";
    renderDj();
  }
}

async function djDeletePlaylist(playlistId) {
  try {
    await djApi("/playlists/" + encodeURIComponent(playlistId), { method: "DELETE" });
    showToast("🗑️ プレイリストを削除しました", "ok");
    await refreshDjState(true);
  } catch (err) {
    showToast("削除失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

function renderDj() {
  const root = document.getElementById("dj-app");
  if (!root || !djState) return;
  const prevLyricsScrollTop = document.getElementById("dj-lyrics-scroll")?.scrollTop ?? null;
  const isConnected = Boolean(djState.connected);
  const mState = djState.music || {
    current: null, queue: [], paused: false, loopMode: "off", volumePct: 40,
    elapsedSec: 0, activeDurationSec: 0, effect: "normal",
    eq: { bassDb: 0, midDb: 0, trebleDb: 0 },
    autoDuck: { enabled: false, holdSec: 2, active: false, speakerCount: 0 },
    history: [], sleepTimer: { mode: "off", endsAtMs: null, leaveVc: false },
  };
  const mVol = mState.volumePct ?? 40;
  const mEffect = mState.effect || "normal";
  const mSleep = mState.sleepTimer || { mode: "off", endsAtMs: null, leaveVc: false };
  const mAutoDuck = mState.autoDuck || { enabled: false, holdSec: 2, active: false, speakerCount: 0 };
  const mDur = Math.max(1, mState.activeDurationSec || mState.current?.durationSec || 1);
  const mElapsed = computeLiveElapsedSec(mState);
  const mEqObj = mState.eq || { bands: [0,0,0,0,0,0,0,0,0,0], q: 1.4, bassDb: 0, midDb: 0, trebleDb: 0 };
  const mEqBands = Array.isArray(mEqObj.bands) && mEqObj.bands.length === 10 ? mEqObj.bands : [0,0,0,0,0,0,0,0,0,0];
  const mEqQ = Number(mEqObj.q || 1.4);
  const mEqFlat = mEqBands.every((g) => !Number(g || 0));
  const mEqBadge = mEqFlat ? "フラット" : ("10Band Q" + mEqQ.toFixed(1));
  const mEffectNames = { normal: "標準", nightcore: "Nightcore", lofi: "Lo-Fi", bass: "重低音", vaporwave: "チル", hall: "ライブ会場", underwater: "水中", karaoke: "カラオケ", radio: "ラジオ" };
  const sleepRemainMinTop = mSleep.mode === "duration" && mSleep.endsAtMs
    ? Math.max(1, Math.ceil((mSleep.endsAtMs - Date.now()) / 60000))
    : null;
  const mSleepLabel = mSleep.mode === "off" ? "OFF" : mSleep.mode === "after_track" ? "今の曲で終了" : mSleep.mode === "after_queue" ? "キュー終了後" : "あと" + sleepRemainMinTop + "分";
  const mAutoDuckLabel = !mAutoDuck.enabled ? "OFF" : mAutoDuck.active ? "減音中 (" + mAutoDuck.holdSec + "秒復帰)" : "ON (" + mAutoDuck.holdSec + "秒復帰)";
  const mLoopTitle = mState.loopMode === "track" ? "1曲ループ中" : mState.loopMode === "queue" ? "全曲ループ中" : "ループOFF";

  const svgPlay = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.8c0-1.1 1.2-1.8 2.2-1.2l10.6 6.7c.9.6.9 1.9 0 2.4L9.7 19.4c-1 .6-2.2-.1-2.2-1.2V4.8z"/></svg>';
  const svgPause = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.5" height="15" rx="1.5"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.5"/></svg>';
  const svgPrev = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="4.5" y="5" width="2.5" height="14" rx="1.2"/><path d="M18.5 5.6c0-1-1.1-1.6-2-1.1l-8.4 5.4c-.8.5-.8 1.7 0 2.2l8.4 5.4c.9.5 2-.1 2-1.1V5.6z"/></svg>';
  const svgSkip = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M5.5 5.6c0-1 1.1-1.6 2-1.1l8.4 5.4c.8.5.8 1.7 0 2.2l-8.4 5.4c-.9.5-2-.1-2-1.1V5.6z"/><rect x="17" y="5" width="2.5" height="14" rx="1.2"/></svg>';
  const svgShuffle = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>';
  const svgLoop = mState.loopMode === "track"
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><text x="12" y="15" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">1</text></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';
  const svgFx = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/></svg>';
  const svgEq = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><circle cx="4" cy="12" r="2"/><circle cx="12" cy="10" r="2"/><circle cx="20" cy="14" r="2"/></svg>';
  const svgSleep = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const svgAutoDuck = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M8 7v10"/><path d="M16 7v10"/><path d="M4 10v4"/><path d="M20 10v4"/></svg>';
  const svgNorm = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/><path d="M5 14l4-4 4 4 6-6"/></svg>';
  const svgStop = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';

  const eqFreqLabels = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
  const eqPresets = [
    ["🔄 フラット", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["🔊 重低音", [7, 8, 6, 2, 0, -1, 0, 1, 2, 2]],
    ["🎤 ボーカル重視", [-3, -2, -1, 1, 3, 5, 5, 3, 1, 0]],
    ["🎸 ロック", [5, 4, 2, -1, -2, 0, 2, 4, 5, 4]],
    ["🎧 ポップス", [2, 3, 2, 0, 1, 2, 3, 4, 3, 2]],
    ["🎹 クラシック", [3, 2, 1, 0, 0, 0, 1, 3, 4, 5]],
    ["🌙 深夜・耳優しめ", [-4, -3, -1, 1, 2, 1, 0, -2, -4, -5]],
    ["📻 会議BGM", [-6, -5, -3, -2, -1, -2, -3, -3, -4, -5]],
  ];
  const eqBandHtml = (idx, label, val) => {
    const n = Number(val || 0);
    return '<div class="dj-eq-band">' +
      '<span id="dj-eq-b' + idx + '" class="dj-eq-val">' + (n > 0 ? "+" + n : String(n)) + '</span>' +
      '<input class="dj-eq-vrange" type="range" min="-12" max="12" step="1" value="' + n + '" aria-label="' + label + 'Hz" ' +
        'oninput="const el=document.getElementById(\\'dj-eq-b' + idx + '\\');if(el){const v=Number(this.value);el.textContent=v>0?\\'+\\'+v:String(v);}" ' +
        'onchange="djControl(\\'eq\\',{bandIndex:' + idx + ',gainDb:Number(this.value)})" />' +
      '<span class="dj-eq-freq">' + label + '</span>' +
    '</div>';
  };

  const fxOpen = djPanelSection === "effect";
  const eqOpen = djPanelSection === "eq";
  const pitchOpen = djPanelSection === "pitch";
  const slOpen = djPanelSection === "sleep";
  const adOpen = djPanelSection === "autoduck";
  const mPitch = Number(mState.pitchSemitones || 0);
  const mPitchLabel = mPitch === 0 ? "原曲" : (mPitch > 0 ? "+" + mPitch : String(mPitch));
  const svgPitch = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  const leaveChk = 'document.getElementById(\\'dj-sleep-leave\\')?.checked';
  const mHall = mState.hall || { reverbPct: 60, roomSizePct: 60, widthPct: 60 };
  const hallSlider = (key, label, val) =>
    '<label style="display:inline-flex;align-items:center;gap:6px;font-size:0.74rem">' +
      '<span class="muted" style="min-width:72px">' + label + '</span>' +
      '<input type="range" min="0" max="100" step="5" value="' + Number(val ?? 60) + '" style="width:110px" ' +
        'oninput="const el=document.getElementById(\\'dj-hall-' + key + '\\');if(el)el.textContent=this.value+\\'%\\';" ' +
        'onchange="djControl(\\'hall_settings\\',{' + key + ':Number(this.value)})" />' +
      '<strong id="dj-hall-' + key + '" style="min-width:34px;font-variant-numeric:tabular-nums">' + Number(val ?? 60) + '%</strong>' +
    '</label>';
  const hallCustomHtml = mEffect === "hall"
    ? '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.2)">' +
        '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:6px">' +
          '<span class="muted" style="font-size:0.73rem">🏟️ ライブ会場プリセット:</span>' +
          [
            ["🎸 ライブハウス", 35, 25, 50],
            ["🏟️ アリーナ (標準)", 60, 60, 60],
            ["🌌 ドーム", 90, 95, 85],
          ].map(([lbl, rv, rm, wd]) => {
            const isAct = mHall.reverbPct === rv && mHall.roomSizePct === rm && mHall.widthPct === wd;
            return '<button type="button" class="' + (isAct ? 'active' : '') + '" style="padding:2px 8px;font-size:0.73rem" onclick="djControl(\\'hall_settings\\',{reverbPct:' + rv + ',roomSizePct:' + rm + ',widthPct:' + wd + '})">' + lbl + '</button>';
          }).join("") +
        '</div>' +
        '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:10px;align-items:center">' +
          hallSlider("reverbPct", "残響の深さ", mHall.reverbPct) +
          hallSlider("roomSizePct", "会場の広さ", mHall.roomSizePct) +
          hallSlider("widthPct", "広がり・PA", mHall.widthPct) +
        '</div>' +
      '</div>'
    : '';
  const detailHtml = fxOpen
    ? '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22)">' +
        '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:5px;align-items:center">' +
          [
            ["normal", "🎵 標準"], ["nightcore", "⚡ Nightcore (1.2x)"], ["lofi", "🌙 Lo-Fi (0.85x)"],
            ["bass", "🔊 重低音 (Bass)"], ["vaporwave", "🌊 チル・リバーブ"],
            ["hall", "🏟️ ライブ会場"], ["underwater", "🌌 水中"],
            ["karaoke", "🔇 ボーカルカット"], ["radio", "📻 ラジオ / 喫茶店"],
          ].map(([k, lbl]) => '<button type="button" class="' + (mEffect === k ? 'active' : '') + '" style="padding:3px 9px;font-size:0.76rem" onclick="djControl(\\'effect\\',{effect:\\'' + k + '\\'})">' + lbl + '</button>').join("") +
        '</div>' +
        hallCustomHtml +
      '</div>'
    : eqOpen
      ? '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22)">' +
          '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:6px">' +
            eqPresets.map(([lbl, arr]) => {
              const isAct = arr.every((v, i) => Number(mEqBands[i] || 0) === v);
              return '<button type="button" class="' + (isAct ? 'active' : '') + '" style="padding:3px 9px;font-size:0.74rem" onclick="djControl(\\'eq\\',{bands:[' + arr.join(",") + ']})">' + lbl + '</button>';
            }).join("") +
          '</div>' +
          '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:8px">' +
            '<span class="muted" style="font-size:0.73rem">パライコ Q値（帯域幅）:</span>' +
            [[0.7, "ワイド (0.7)"], [1.4, "標準 (1.4)"], [2.8, "シャープ (2.8)"], [4.0, "鋭角 (4.0)"]].map(([qv, ql]) =>
              '<button type="button" class="' + (Math.abs(mEqQ - qv) < 0.05 ? 'active' : '') + '" style="padding:2px 8px;font-size:0.72rem" onclick="djControl(\\'eq\\',{q:' + qv + '})">' + ql + '</button>'
            ).join("") +
          '</div>' +
          '<div class="dj-eq-rack">' +
            eqFreqLabels.map((lbl, i) => eqBandHtml(i, lbl, mEqBands[i])).join("") +
          '</div>' +
        '</div>'
      : pitchOpen
        ? '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22)">' +
            '<div class="row" style="flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px">' +
              '<span class="muted" style="font-size:0.75rem">キー（再生速度はそのまま）:</span>' +
              [-4, -2, -1, 0, 1, 2, 4].map((st) => '<button type="button" class="' + (mPitch === st ? 'active' : '') + '" style="padding:3px 8px;font-size:0.75rem" onclick="djControl(\\'pitch\\',{semitones:' + st + '})">' + (st === 0 ? '原曲 (0)' : (st > 0 ? '+' + st : String(st))) + '</button>').join("") +
            '</div>' +
            '<div class="row" style="align-items:center;gap:8px;flex-wrap:wrap">' +
              '<span class="muted" style="font-size:0.74rem">-6 半音</span>' +
              '<input type="range" min="-6" max="6" step="1" value="' + mPitch + '" style="width:200px" oninput="const el=document.getElementById(\\'dj-pitch-val\\');if(el){const n=Number(this.value);el.textContent=n===0?\\'原曲 (±0)\\':(n>0?\\'+\\'+n:String(n))+\\' 半音\\';}" onchange="djControl(\\'pitch\\',{semitones:Number(this.value)})" />' +
              '<span class="muted" style="font-size:0.74rem">+6 半音</span>' +
              '<strong id="dj-pitch-val" style="font-size:0.78rem;min-width:68px;font-variant-numeric:tabular-nums">' + (mPitch === 0 ? '原曲 (±0)' : (mPitch > 0 ? '+' + mPitch : String(mPitch)) + ' 半音') + '</strong>' +
            '</div>' +
          '</div>'
      : slOpen
        ? '<div class="row" style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22);flex-wrap:wrap;gap:5px;align-items:center">' +
            '<button type="button" class="' + (mSleep.mode === 'off' ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="djControl(\\'sleep_timer\\',{mode:\\'off\\'})">OFF</button>' +
            '<button type="button" class="' + (mSleep.mode === 'after_track' ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="djControl(\\'sleep_timer\\',{mode:\\'after_track\\',leaveVc:Boolean(' + leaveChk + ')})">今の曲で終了</button>' +
            '<button type="button" class="' + (mSleep.mode === 'after_queue' ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="djControl(\\'sleep_timer\\',{mode:\\'after_queue\\',leaveVc:Boolean(' + leaveChk + ')})">キュー終了後</button>' +
            [15, 30, 60].map((min) => '<button type="button" style="padding:3px 8px;font-size:0.76rem" onclick="djControl(\\'sleep_timer\\',{mode:\\'duration\\',minutes:' + min + ',leaveVc:Boolean(' + leaveChk + ')})">' + min + '分後</button>').join("") +
            '<label style="font-size:0.76rem;display:inline-flex;align-items:center;gap:4px;margin-left:4px"><input id="dj-sleep-leave" type="checkbox"' + (mSleep.leaveVc ? ' checked' : '') + ' /> 終了時VC退出</label>' +
          '</div>'
        : adOpen
          ? '<div class="row" style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22);flex-wrap:wrap;gap:6px;align-items:center">' +
              '<button type="button" class="' + (mAutoDuck.enabled ? 'active' : '') + '" style="padding:3px 10px;font-size:0.76rem" onclick="djControl(\\'auto_duck\\',{enabled:' + (!mAutoDuck.enabled) + '})">' + (mAutoDuck.enabled ? '🟢 VC発話連動 ON' : '⚪ VC発話連動 OFF') + '</button>' +
              '<span class="muted" style="font-size:0.75rem;margin-left:4px">無音後の自動復帰:</span>' +
              [1, 2, 3, 5].map((sec) => '<button type="button" class="' + (mAutoDuck.holdSec === sec ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="djControl(\\'auto_duck\\',{enabled:true,holdSec:' + sec + '})">' + sec + '秒</button>').join("") +
            '</div>'
          : '';

  const inlinePanelHtml =
    '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.2)">' +
      '<div class="row" style="justify-content:center;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="' + (fxOpen || mEffect !== 'normal' ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djPanelSection=(djPanelSection===\\'effect\\'?\\'\\':\\'effect\\');renderDj()">' + svgFx + '<span>エフェクト: ' + (mEffectNames[mEffect] || mEffect) + '</span></button>' +
        '<button type="button" class="' + (eqOpen || !mEqFlat ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djPanelSection=(djPanelSection===\\'eq\\'?\\'\\':\\'eq\\');renderDj()">' + svgEq + '<span>EQ: ' + mEqBadge + '</span></button>' +
        '<button type="button" class="' + (pitchOpen || mPitch !== 0 ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djPanelSection=(djPanelSection===\\'pitch\\'?\\'\\':\\'pitch\\');renderDj()" title="再生速度を変えずに音程（キー）を ±6 半音調整します">' + svgPitch + '<span>キー: ' + mPitchLabel + '</span></button>' +
        '<button type="button" class="' + (slOpen || mSleep.mode !== 'off' ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djPanelSection=(djPanelSection===\\'sleep\\'?\\'\\':\\'sleep\\');renderDj()">' + svgSleep + '<span>スリープ: ' + mSleepLabel + '</span></button>' +
        '<button type="button" class="' + (adOpen || mAutoDuck.enabled ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djPanelSection=(djPanelSection===\\'autoduck\\'?\\'\\':\\'autoduck\\');renderDj()">' + svgAutoDuck + '<span>自動減音: ' + mAutoDuckLabel + '</span></button>' +
        '<button type="button" class="' + (mState.normalizeVolume ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djControl(\\'normalize\\')" title="曲ごとの音量差を自動で揃えます">' + svgNorm + '<span>' + (mState.normalizeVolume ? '音量均一化 ON' : '音量均一化 OFF') + '</span></button>' +
        '<button type="button" class="' + (djUpNextEnabled ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djToggleUpNext()" title="再生中の曲に合う次の3曲をAIが自動提案します（OFFでAPI消費ゼロ）"><span>✨ ' + (djUpNextEnabled ? 'おすすめ ON' : 'おすすめ OFF') + '</span></button>' +
        '<button type="button" class="danger" ' + (!mState.current && (mState.queue || []).length === 0 ? 'disabled ' : '') + 'style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="djControl(\\'stop\\')">' + svgStop + '<span>停止＆キュー消去</span></button>' +
      '</div>' +
      detailHtml +
    '</div>';

  const dynColorStyle =
    mState.current && mState.current.themeColor && mState.current.themeColorRgb
      ? ' style="--dj-dyn:' + esc(mState.current.themeColor) + ';--dj-dyn-rgb:' + esc(mState.current.themeColorRgb) + '"'
      : "";
  const buildGlassVizHtml = (elId, curTrack, elapSec, durSec, paused) => {
    const bars = [];
    for (let i = 0; i < 28; i++) {
      bars.push('<span class="dj-viz-bar" style="--viz-h:10%"></span>');
    }
    return '<div id="' + elId + '" class="dj-glass-viz' + (paused ? ' is-paused' : '') + '" aria-hidden="true">' + bars.join("") + '</div>';
  };
  const nowPlayingHtml = mState.current
    ? '<div class="dj-glass-player is-playing"' + dynColorStyle + '>' +
        (mState.current.thumbnail
          ? '<div class="dj-glass-bg" style="background-image:url(\\'' + esc(mState.current.thumbnail) + '\\')"></div>'
          : '<div class="dj-glass-bg is-ambient"></div>') +
        buildGlassVizHtml("dj-glass-viz", mState.current, mElapsed, mDur, mState.paused) +
        '<div id="dj-react-layer" class="dj-react-layer" aria-hidden="true"></div>' +
        '<div class="dj-glass-content">' +
        '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;margin-bottom:8px;gap:10px">' +
          '<div style="display:flex;align-items:center;gap:10px;min-width:0">' +
            (mState.current.thumbnail
              ? '<img class="dj-glass-art" src="' + esc(mState.current.thumbnail) + '" referrerpolicy="no-referrer" alt="" />'
              : '<div class="dj-glass-art-fallback">🎵</div>') +
            '<div style="min-width:0">' +
              '<div><span class="badge ' + (mState.paused ? "warn" : "ok") + '">' + (mState.paused ? "一時停止中" : "再生中") + '</span> <strong>' + esc(mState.current.title) + '</strong></div>' +
              '<div class="muted" style="font-size:0.8rem">' + esc(mState.current.artist) + (mState.current.requestedBy ? ' <span class="badge" style="margin-left:4px;font-size:0.7rem">🙋 ' + esc(mState.current.requestedBy) + '</span>' : '') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="row" style="align-items:center;gap:6px;flex-shrink:0">' +
            '<span class="muted" style="font-size:0.8rem">' + esc(mState.current.sourceLabel) + '</span>' +
            (() => {
              const curFav = (djState.favorites || []).some((f) =>
                (f.url && mState.current.url && f.url === mState.current.url) ||
                (String(f.title || "").toLowerCase() === String(mState.current.title || "").toLowerCase() &&
                  String(f.artist || "").toLowerCase() === String(mState.current.artist || "").toLowerCase()),
              );
              return '<button type="button" class="' + (curFav ? 'active' : '') + '" style="padding:3px 9px;font-size:0.76rem" title="' + (curFav ? 'お気に入り解除' : 'お気に入りに登録') + '" onclick="djToggleCurrentFavorite()">' + (curFav ? '⭐ お気に入り済み' : '☆ お気に入り') + '</button>';
            })() +
            '<button type="button" style="padding:3px 9px;font-size:0.76rem" ' + (djLyricsLoading ? 'disabled ' : '') + 'onclick="djFetchLyrics(false)">' + (djLyricsLoading ? '⏳ 取得中...' : '📝 歌詞') + '</button>' +
            '<button type="button" style="padding:3px 9px;font-size:0.76rem" ' + (djTriviaLoading ? 'disabled ' : '') + 'onclick="djFetchTrivia(false)">' + (djTriviaLoading ? '⏳ 生成中...' : '📖 曲の解説') + '</button>' +
            '<button type="button" class="' + (djUpNextEnabled ? 'active' : '') + '" style="padding:3px 9px;font-size:0.76rem" onclick="djToggleUpNext()" title="AI次の1曲おすすめをON/OFF">' + (djUpNextEnabled ? '✨ おすすめ ON' : '✨ おすすめ OFF') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="row" style="align-items:center;gap:8px;flex-wrap:nowrap;margin-bottom:8px">' +
          '<span id="dj-seek-cur" class="muted" style="font-size:0.78rem;min-width:38px;text-align:right;font-variant-numeric:tabular-nums">' + fmtSec(mElapsed) + '</span>' +
          '<input id="dj-seek-bar" type="range" min="0" max="' + mDur + '" step="1" value="' + mElapsed + '" style="flex:1" onpointerdown="djSeeking=true" onpointerup="djSeeking=false" onblur="djSeeking=false" oninput="djSeeking=true;const el=document.getElementById(\\'dj-seek-cur\\');if(el){el.textContent=fmtSec(this.value);}" onchange="djSeeking=false;djControl(\\'seek\\',{seconds:Number(this.value)})" />' +
          '<span class="muted" style="font-size:0.78rem;min-width:38px;font-variant-numeric:tabular-nums">' + fmtSec(mDur) + '</span>' +
        '</div>' +
        '<div class="row" style="justify-content:center;align-items:center;gap:10px;flex-wrap:wrap">' +
          '<button type="button" ' + ((mState.queue || []).length < 2 ? 'disabled ' : '') + 'title="待機キューをシャッフル" aria-label="シャッフル" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="djControl(\\'shuffle\\')">' + svgShuffle + '</button>' +
          '<button type="button" title="頭出し / 前の曲へ戻る" aria-label="戻る" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="djControl(\\'previous\\')">' + svgPrev + '</button>' +
          '<button type="button" class="primary" title="' + (mState.paused ? '再生を再開' : '一時停止') + '" aria-label="' + (mState.paused ? '再生' : '一時停止') + '" style="display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;padding:0;border-radius:50%" onclick="djControl(\\'pause\\')">' + (mState.paused ? svgPlay : svgPause) + '</button>' +
          '<button type="button" title="次の曲へスキップ" aria-label="スキップ" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="djControl(\\'skip\\')">' + svgSkip + '</button>' +
          '<button type="button" class="' + (mState.loopMode !== 'off' ? 'active' : '') + '" title="' + mLoopTitle + '" aria-label="' + mLoopTitle + '" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="djControl(\\'loop\\')">' + svgLoop + '</button>' +
        '</div>' +
        '<div class="dj-react-bar">' +
          '<span class="dj-listener-pill" title="この Web DJ ブースを開いている人数">👀 <span id="dj-listener-count">' + Math.max(1, Number(mState.listenerCount || 0)) + '</span>人視聴中</span>' +
          ["🔥", "👏", "❤️", "🎵"].map((em) => '<button type="button" class="dj-react-btn" title="全員の画面に ' + em + ' を飛ばす" onclick="djSendReaction(\\'' + em + '\\')">' + em + '</button>').join("") +
        '</div>' +
        inlinePanelHtml +
        (() => {
          const curKey = (String(mState.current.title || "").toLowerCase() + "::" + String(mState.current.artist || "").toLowerCase());
          if (!djTriviaData || djTriviaData.trackKey !== curKey || !djTriviaData.card) return "";
          const card = djTriviaData.card;
          const tagsHtml = (card.moodTags || []).map((t) => '<span class="badge">' + esc(t) + '</span>').join(" ");
          return '<div class="dj-glass-subcard" style="border-color:rgba(16,185,129,0.32)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px">' +
              '<div><strong>📖 ミニ解説カード</strong> ' + tagsHtml + '</div>' +
              '<div class="row" style="gap:4px"><button type="button" style="padding:2px 7px;font-size:0.72rem" onclick="djFetchTrivia(true)">🔄 再生成</button><button type="button" style="padding:2px 7px;font-size:0.72rem" onclick="djTriviaData=null;renderDj()">✕</button></div>' +
            '</div>' +
            '<div style="margin-bottom:4px"><strong>🎵 概要:</strong> ' + esc(card.summary) + '</div>' +
            '<div style="margin-bottom:4px"><strong>🎤 アーティスト:</strong> ' + esc(card.artistNote) + '</div>' +
            '<div style="margin-bottom:4px"><strong>✨ 聴きどころ:</strong> ' + esc(card.highlight) + '</div>' +
            '<div><strong>💡 豆知識:</strong> ' + esc(card.trivia) + '</div>' +
          '</div>';
        })() +
        (() => {
          if (!djUpNextEnabled) return "";
          const curKey = (String(mState.current.title || "").toLowerCase() + "::" + String(mState.current.artist || "").toLowerCase());
          if (djUpNextRequestedKey !== curKey && !djUpNextLoading) {
            djUpNextRequestedKey = curKey;
            setTimeout(() => { void djFetchUpNext(false); }, 50);
          }
          const matched = djUpNextData && djUpNextData.trackKey === curKey && Array.isArray(djUpNextData.suggestions) && djUpNextData.suggestions.length > 0;
          if (!matched && !djUpNextLoading) return "";
          const itemsHtml = matched
            ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:6px;margin-top:6px">' +
                djUpNextData.suggestions.slice(0, 3).map((s) => {
                  const qEsc = esc(s.query || (s.artist + " " + s.title)).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
                  const lblEsc = esc(s.title).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
                  return '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12)">' +
                    '<div style="min-width:0">' +
                      '<div style="font-weight:600;font-size:0.76rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.title) + '</div>' +
                      '<div class="muted" style="font-size:0.7rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.artist) + (s.reason ? ' · ' + esc(s.reason) : '') + '</div>' +
                    '</div>' +
                    '<button type="button" style="padding:3px 8px;font-size:0.72rem;flex-shrink:0" ' + (!djState.connected || djAdding ? 'disabled ' : '') + 'onclick="djPlayQuery(\\'' + qEsc + '\\',\\'' + lblEsc + '\\')">➕ 追加</button>' +
                  '</div>';
                }).join("") +
              '</div>'
            : '<div class="muted" style="font-size:0.74rem;margin-top:4px">⏳ 相性の良い次の3曲を選曲中...</div>';
          return '<div class="dj-glass-subcard" style="border-color:rgba(168,85,247,0.32)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;gap:6px">' +
              '<div style="font-size:0.76rem"><strong>✨ AI 次の1曲おすすめ (Up Next)</strong></div>' +
              '<div class="row" style="gap:4px">' +
                '<button type="button" style="padding:2px 7px;font-size:0.7rem" ' + (djUpNextLoading ? 'disabled ' : '') + 'onclick="djFetchUpNext(true)">🔄 別の3曲</button>' +
                '<button type="button" style="padding:2px 7px;font-size:0.7rem" onclick="djToggleUpNext()">OFF</button>' +
              '</div>' +
            '</div>' +
            itemsHtml +
          '</div>';
        })() +
        (() => {
          const curKey = (String(mState.current.title || "").toLowerCase() + "::" + String(mState.current.artist || "").toLowerCase());
          if (!djLyricsData || djLyricsData.trackKey !== curKey) return "";
          const lyr = djLyricsData;
          const links = lyr.searchLinks || {};
          const searchLinksHtml =
            '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' +
              (links.utanet ? '<a href="' + esc(links.utanet) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.75rem;padding:3px 9px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🔍 歌ネットで検索</a>' : '') +
              (links.genius ? '<a href="' + esc(links.genius) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.75rem;padding:3px 9px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🔍 Genius で検索</a>' : '') +
              (links.google ? '<a href="' + esc(links.google) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.75rem;padding:3px 9px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🔍 Google で歌詞検索</a>' : '') +
            '</div>';
          let bodyHtml = "";
          if (lyr.plain) {
            bodyHtml = '<div id="dj-lyrics-scroll" style="max-height:260px;overflow-y:auto;white-space:pre-wrap;line-height:1.65;font-size:0.82rem;padding:4px 6px">' + esc(lyr.plain) + '</div>';
          } else if (lyr.instrumental) {
            bodyHtml = '<div class="muted" style="font-size:0.8rem">🎼 インストゥルメンタル（歌詞なし）楽曲です。</div>' + searchLinksHtml;
          } else {
            bodyHtml = '<div class="muted" style="font-size:0.8rem">LRCLIB で歌詞が見つかりませんでした。外部歌詞サイトから検索できます：</div>' + searchLinksHtml;
          }
          return '<div class="dj-glass-subcard" style="border-color:rgba(59,130,246,0.32)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
              '<div><strong>📝 歌詞</strong> ' +
                (lyr.plain ? '<span class="badge ok">LRCLIB</span>' : '<span class="badge warn">未ヒット</span>') +
              '</div>' +
              '<div class="row" style="gap:4px"><button type="button" style="padding:2px 7px;font-size:0.72rem" onclick="djFetchLyrics(true)">🔄 再取得</button><button type="button" style="padding:2px 7px;font-size:0.72rem" onclick="djLyricsData=null;renderDj()">✕</button></div>' +
            '</div>' +
            bodyHtml +
          '</div>';
        })() +
        '</div>' +
      '</div>'
    : '<div class="dj-glass-player">' +
        '<div class="dj-glass-bg is-ambient"></div>' +
        '<div class="dj-glass-content">' +
          '<div class="muted" style="font-size:0.82rem">現在再生中のトラックはありません。下の入力欄から曲名または URL を送信して再生できます。</div>' +
          inlinePanelHtml +
        '</div>' +
      '</div>';

  const queueRowsHtml = (mState.queue || []).length === 0
    ? '<tr><td colspan="4" class="muted">待機キューは空です</td></tr>'
    : mState.queue.map((t, idx) =>
        '<tr draggable="true" style="cursor:grab" ondragstart="djDragIndex=' + idx + ';this.style.opacity=\\'0.45\\'" ondragend="djDragIndex=-1;this.style.opacity=\\'1\\'" ondragover="event.preventDefault();this.style.outline=\\'2px solid var(--accent)\\'" ondragleave="this.style.outline=\\'\\'" ondrop="event.preventDefault();this.style.outline=\\'\\';if(djDragIndex>=0&&djDragIndex!==' + idx + '){const fi=djDragIndex;djDragIndex=-1;djControl(\\'reorder\\',{fromIndex:fi,toIndex:' + idx + '})}">' +
          '<td style="white-space:nowrap"><span style="opacity:0.6;margin-right:4px">⠿</span>#' + (idx + 1) + '</td>' +
          '<td><strong>' + esc(t.title) + '</strong> <span class="muted">— ' + esc(t.artist) + '</span>' + (t.requestedBy ? ' <span class="badge" style="font-size:0.68rem">🙋 ' + esc(t.requestedBy) + '</span>' : '') + '</td>' +
          '<td class="muted">' + fmtSec(t.durationSec) + '</td>' +
          '<td class="row" style="gap:4px">' +
            '<button type="button" ' + (idx === 0 ? 'disabled ' : '') + 'onclick="djControl(\\'move\\',{index:' + idx + ',direction:\\'up\\'})">⬆️</button>' +
            '<button type="button" ' + (idx === mState.queue.length - 1 ? 'disabled ' : '') + 'onclick="djControl(\\'move\\',{index:' + idx + ',direction:\\'down\\'})">⬇️</button>' +
            '<button type="button" class="danger" onclick="djControl(\\'remove\\',{index:' + idx + '})">🗑️</button>' +
          '</td>' +
        '</tr>'
      ).join("");

  const hist = mState.history || [];
  const histRowsHtml = hist.length === 0
    ? '<tr><td colspan="4" class="muted">まだ再生履歴はありません</td></tr>'
    : hist.slice(0, 10).map((h) =>
        '<tr>' +
          '<td class="muted" style="white-space:nowrap;font-size:0.76rem">' + new Date(Number(h.playedAt || 0)).toLocaleTimeString("ja-JP") + '</td>' +
          '<td><strong>' + esc(h.title) + '</strong> <span class="muted">— ' + esc(h.artist) + '</span></td>' +
          '<td class="muted">' + fmtSec(h.durationSec) + '</td>' +
          '<td><button type="button" style="padding:2px 8px;font-size:0.75rem" onclick="djPlayQuery(\\'' + esc(h.query).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'") + '\\')">🔁 もう1回</button></td>' +
        '</tr>'
      ).join("");

  const renderStatRows = (arr, emptyMsg) => arr.length === 0
    ? '<tr><td colspan="4" class="muted">' + emptyMsg + '</td></tr>'
    : arr.map((t, i) => {
        const safeQ = esc(t.query || "").replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
        const safeKey = esc(t.key || "").replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
        return '<tr>' +
          '<td><strong>#' + (i + 1) + '</strong></td>' +
          '<td><strong>' + esc(t.title) + '</strong> <span class="muted">— ' + esc(t.artist) + '</span>' + (t.requestedBy ? ' <span class="badge" style="font-size:0.68rem">🙋 ' + esc(t.requestedBy) + '</span>' : '') + '</td>' +
          '<td class="muted">' + (t.playCount || 0) + '回</td>' +
          '<td class="row" style="gap:4px">' +
            '<button type="button" style="padding:2px 7px;font-size:0.76rem" onclick="djToggleFavorite(\\'' + safeKey + '\\')">' + (t.favorite ? '⭐' : '☆') + '</button>' +
            '<button type="button" style="padding:2px 8px;font-size:0.75rem" onclick="djPlayQuery(\\'' + safeQ + '\\')">▶️ 流す</button>' +
          '</td>' +
        '</tr>';
      }).join("");

  const plList = djState.playlists || [];
  const plRowsHtml = plList.length === 0
    ? '<tr><td colspan="3" class="muted">保存済みプレイリストはまだありません</td></tr>'
    : plList.map((pl) =>
        '<tr>' +
          '<td><strong>' + esc(pl.name) + '</strong> <span class="muted">(' + (pl.queries || []).length + '曲)</span></td>' +
          '<td class="muted" style="font-size:0.78rem">' + esc((pl.queries || []).slice(0, 3).join(" / ")) + ((pl.queries || []).length > 3 ? " …" : "") + '</td>' +
          '<td class="row" style="gap:4px">' +
            '<button type="button" ' + (!isConnected ? 'disabled ' : '') + 'onclick="djLoadPlaylist(\\'' + esc(pl.id) + '\\')">▶️ 一括投入</button>' +
            '<button type="button" class="danger" onclick="djDeletePlaylist(\\'' + esc(pl.id) + '\\')">削除</button>' +
          '</td>' +
        '</tr>'
      ).join("");

  const vcList = Array.isArray(djState.voiceChannels) ? djState.voiceChannels : [];
  const currentVcId = djState.voiceChannelId || "";
  const effectiveVcId =
    (djSelectedVcId && vcList.some((c) => c.id === djSelectedVcId) ? djSelectedVcId : "") ||
    (currentVcId && vcList.some((c) => c.id === currentVcId) ? currentVcId : "") ||
    (vcList[0]?.id || "");
  const vcBarHtml =
    vcList.length > 0 || isConnected
      ? '<div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;border-radius:10px;background:var(--card2);border:1px solid var(--border)">' +
          '<div class="muted" style="font-size:0.78rem">' +
            (isConnected
              ? '🟢 Bot は現在 <strong>' + esc(djState.voiceChannelName || currentVcId || "VC") + '</strong> に接続中です'
              : '⚪ Bot が VC に未接続です。接続先を選んで呼んでください。') +
          '</div>' +
          '<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">' +
            (vcList.length > 0
              ? '<select id="dj-vc-select" onchange="djSelectedVcId=this.value" style="min-width:140px;max-width:220px" title="接続先のボイスチャンネル">' +
                  vcList.map((c) =>
                    '<option value="' + esc(c.id) + '"' + (c.id === effectiveVcId ? " selected" : "") + '>🔊 ' + esc(c.name) + '</option>',
                  ).join("") +
                '</select>' +
                '<button type="button" class="' + (isConnected ? "" : "primary") + '" ' + (djJoiningVc ? 'disabled ' : '') + 'onclick="djJoinVc()">' +
                  (djJoiningVc ? '⏳ 接続中...' : (isConnected ? '🔀 VC移動' : '🔊 Bot を VC に呼ぶ')) +
                '</button>'
              : '') +
            (isConnected ? '<button type="button" class="danger" onclick="djLeaveVc()">👋 VC切断</button>' : '') +
          '</div>' +
        '</div>'
      : (!isConnected ? '<div class="muted" style="margin-bottom:10px">※ 音楽を再生するには、Discord 側で Bot を VC に接続（<code>/dj</code>・<code>/music play</code>・<code>/tts join</code>）してください。</div>' : '');

  root.innerHTML =
    '<div class="card">' +
      vcBarHtml +
      '<div class="row" style="justify-content:flex-end;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
        '<button id="dj-mute-btn" type="button" class="btn-sm' + (mVol === 0 ? ' active' : '') + '" title="' + (mVol === 0 ? 'ミュート解除' : 'ミュート') + '" aria-label="' + (mVol === 0 ? 'ミュート解除' : 'ミュート') + '" onclick="djToggleMute()">' + (mVol === 0 ? '🔇' : '🔊') + '</button>' +
        '<span class="muted" style="font-size:0.8rem">音楽音量: <strong id="dj-vol-lbl">' + mVol + '%</strong></span>' +
        '<input id="dj-vol" type="range" min="0" max="100" step="1" value="' + mVol + '" oninput="document.getElementById(\\'dj-vol-lbl\\').textContent=this.value+\\'%\\'" onchange="djControl(\\'volume\\',{volumePct:Number(this.value)})" style="width:220px;max-width:50vw" />' +
      '</div>' +
      nowPlayingHtml +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">' +
        '<input id="dj-query" placeholder="曲名・アーティスト名・音声URL・YouTube URL を入力..." style="flex:1;min-width:200px" onkeydown="if(event.key===\\'Enter\\'){djPlayInput()}" />' +
        '<button type="button" ' + (djSearching || djAdding ? 'disabled ' : '') + 'onclick="djSearchCandidates()">' + (djSearching ? '⏳ 検索中...' : '🔍 候補検索 (Top 5)') + '</button>' +
        '<button type="button" class="primary" ' + (djAdding ? 'disabled ' : '') + 'onclick="djPlayInput()">' + (djAdding ? '⏳ 追加中...' : '🎵 再生 / キュー追加') + '</button>' +
      '</div>' +
      (djAdding
        ? '<div style="margin-bottom:10px;padding:8px 12px;border-radius:8px;background:rgba(96,165,250,0.12);border:1px solid rgba(96,165,250,0.4);font-size:0.8rem;display:flex;align-items:center;gap:8px">' +
            '<span>⏳</span><span><strong>キューへ追加中:</strong> ' + esc(djAddingLabel || "読み込み中...") + ' <span class="muted">（音声を取得・デコードしています）</span></span>' +
          '</div>'
        : '') +
      (djSearchResults.length > 0
        ? '<div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:var(--card2);border:1px solid var(--border)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px"><strong style="font-size:0.82rem">🔍 検索候補 Top ' + djSearchResults.length + '</strong><button type="button" style="padding:2px 8px;font-size:0.74rem" onclick="djSearchResults=[];renderDj()">✕ 閉じる</button></div>' +
            djSearchResults.map((c) => {
              const safeUrl = esc(c.url || "").replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
              return '<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-top:1px dashed rgba(128,128,128,0.2)">' +
                (c.thumbnail ? '<img src="' + esc(c.thumbnail) + '" referrerpolicy="no-referrer" alt="" style="width:56px;height:36px;object-fit:cover;border-radius:4px;flex-shrink:0" />' : '') +
                '<div style="flex:1;min-width:0"><div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(c.title) + '</div><div class="muted" style="font-size:0.74rem">' + esc(c.artist) + ' ・ ' + fmtSec(c.durationSec) + ' ・ YouTube</div></div>' +
                '<button type="button" class="primary" ' + (djAdding ? 'disabled ' : '') + 'style="padding:3px 9px;font-size:0.76rem;flex-shrink:0" onclick="djPlayQuery(\\'' + safeUrl + '\\',\\'' + esc(c.title).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'") + '\\')">' + (djAdding ? '⏳ 追加中...' : '▶️ 追加') + '</button>' +
              '</div>';
            }).join("") +
          '</div>'
        : '') +
      '<div style="margin-bottom:10px;padding:10px 12px;border-radius:8px;background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.28)">' +
        '<div style="font-weight:700;font-size:0.84rem;margin-bottom:6px">🤖 AI オート DJ（Gemini ムード選曲＆一括キュー投入）</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center">' +
          '<span class="muted" style="font-size:0.74rem">1クリック起動:</span>' +
          [
            ["☕ 朝カフェ", "朝のカフェに合う爽やかなアコースティック・ボサノバ・J-POP"],
            ["💻 集中作業", "集中作業が捗るインストゥルメンタル・Lo-Fi HipHop・チルビート"],
            ["🌙 深夜チル", "深夜に落ち着いて聴けるエモいチル・R&B・シティポップ"],
            ["🔥 テンション上げ", "一気にテンションが上がるアップテンポなアニソン・ロック・ダンス曲"],
          ].map(([lbl, moodPrompt]) =>
            '<button type="button" style="padding:4px 11px;border-radius:999px;font-size:0.76rem;font-weight:600" ' + (!djState.connected || djAiDjLoading ? 'disabled ' : '') + 'onclick="djAiQuickLaunch(\\'' + lbl + '\\',\\'' + moodPrompt + '\\')">' + lbl + '</button>'
          ).join("") +
        '</div>' +
        '<div class="row" style="margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
          '<input id="dj-aidj-mood" value="' + esc(djAiDjMood) + '" placeholder="気分・テーマを入力..." style="flex:1;min-width:200px" oninput="djAiDjMood=this.value" onkeydown="if(event.key===\\'Enter\\'){djAiRun(\\'enqueue\\',false)}" />' +
          '<select id="dj-aidj-count" style="width:76px"><option value="3">3曲</option><option value="5" selected>5曲</option><option value="8">8曲</option><option value="10">10曲</option></select>' +
          '<button type="button" ' + (djAiDjLoading ? 'disabled ' : '') + 'onclick="djAiRun(\\'preview\\',false)">' + (djAiDjLoading ? '⏳ 選曲中...' : '👀 プレビュー') + '</button>' +
          '<button type="button" class="primary" ' + (djAiDjLoading ? 'disabled ' : '') + 'onclick="djAiRun(\\'enqueue\\',false)">' + (djAiDjLoading ? '⏳ 処理中...' : '✨ AI選曲投入') + '</button>' +
        '</div>' +
        '<div class="row" style="gap:5px;flex-wrap:wrap">' +
          ["深夜の作業向け Lo-Fi", "盛り上がるアニソン", "雨の日のカフェジャズ", "作業用ボカロ名曲", "ドライブ邦ロック"].map((p) =>
            '<button type="button" style="padding:2px 8px;font-size:0.74rem" onclick="djAiPreset(\\'' + p + '\\')">' + p + '</button>'
          ).join("") +
        '</div>' +
        (djAiDjTracks.length > 0
          ? '<div style="margin-top:8px;padding:8px 10px;border-radius:6px;background:var(--card2);border:1px solid var(--border)">' +
              '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
                '<strong style="font-size:0.8rem">✨ AI 選曲リスト（' + djAiDjTracks.length + '曲）</strong>' +
                '<div class="row" style="gap:5px"><button type="button" class="primary" style="padding:3px 9px;font-size:0.75rem" onclick="djAiRun(\\'enqueue\\',true)">📥 全曲投入</button><button type="button" style="padding:3px 9px;font-size:0.75rem" onclick="djAiRun(\\'save_playlist\\',true)">💾 保存</button><button type="button" style="padding:3px 8px;font-size:0.74rem" onclick="djAiDjTracks=[];renderDj()">✕</button></div>' +
              '</div>' +
              djAiDjTracks.map((t, i) => {
                const safeQ = esc(t.query || "").replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
                return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px dashed rgba(128,128,128,0.2)">' +
                  '<div style="min-width:0;flex:1"><div style="font-size:0.82rem;font-weight:700">' + (i + 1) + '. ' + esc(t.title) + ' <span class="muted" style="font-weight:400">— ' + esc(t.artist) + '</span></div><div class="muted" style="font-size:0.74rem">' + esc(t.reason || "") + '</div></div>' +
                  '<button type="button" style="padding:2px 8px;font-size:0.74rem" onclick="djPlayQuery(\\'' + safeQ + '\\')">▶️ 追加</button>' +
                '</div>';
              }).join("") +
            '</div>'
          : '') +
      '</div>' +
      '<div style="margin-bottom:10px;padding:10px 12px;border:1px dashed var(--border);border-radius:8px;text-align:center;background:rgba(148,163,184,0.05);cursor:pointer" ondragover="event.preventDefault();this.style.borderColor=\\'var(--accent)\\'" ondragleave="this.style.borderColor=\\'var(--border)\\'" ondrop="event.preventDefault();this.style.borderColor=\\'var(--border)\\';if(event.dataTransfer?.files?.[0])djUploadAudio(event.dataTransfer.files[0])" onclick="document.getElementById(\\'dj-file-input\\')?.click()">' +
        '<input id="dj-file-input" type="file" accept=".mp3,.wav,.m4a,.ogg,.flac,.webm,audio/*" style="display:none" onchange="if(this.files?.[0]){djUploadAudio(this.files[0]);this.value=\\'\\';}" />' +
        '<div style="font-size:0.8rem">' + (djUploading ? '⏳ 音声ファイルを送信中...' : '📂 ローカル音声ファイル（最大16MB）をドロップ、またはクリックして VC 再生') + '</div>' +
      '</div>' +
      '<h3 style="font-size:0.86rem;margin:8px 0 4px">📋 待機キュー（' + (mState.queue || []).length + '曲）</h3>' +
      '<table><thead><tr><th>順</th><th>トラック</th><th>時間</th><th>操作</th></tr></thead><tbody>' + queueRowsHtml + '</tbody></table>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<h3 style="font-size:0.86rem;margin:0 0 6px">🕘 再生履歴（直近 ' + hist.length + '曲）</h3>' +
        '<table><thead><tr><th>時刻</th><th>トラック</th><th>時間</th><th>操作</th></tr></thead><tbody>' + histRowsHtml + '</tbody></table>' +
      '</div>' +
      '<div class="grid-2" style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<div><h3 style="font-size:0.86rem;margin:0 0 6px">🏆 よく聴かれる曲 Top 10</h3><table><thead><tr><th>#</th><th>曲</th><th>回数</th><th>操作</th></tr></thead><tbody>' + renderStatRows(djState.topTracks || [], "まだデータがありません") + '</tbody></table></div>' +
        '<div><h3 style="font-size:0.86rem;margin:0 0 6px">⭐ お気に入り曲 (' + (djState.favorites || []).length + '曲)</h3><table><thead><tr><th>#</th><th>曲</th><th>回数</th><th>操作</th></tr></thead><tbody>' + renderStatRows(djState.favorites || [], "☆ でお気に入り登録") + '</tbody></table></div>' +
      '</div>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<h3 style="font-size:0.86rem;margin:0 0 6px">📥 外部プレイリスト一括取り込み（YouTube / Spotify / Apple Music・最大20曲）</h3>' +
        '<div class="row" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">' +
          '<input id="dj-ytpl-url" placeholder="YouTube / Spotify / Apple Music の公開プレイリスト・アルバム URL" style="flex:2;min-width:240px" />' +
          '<input id="dj-ytpl-name" placeholder="保存名 (省略可)" style="flex:1;min-width:140px" />' +
          '<button type="button" ' + (djImportingPl ? 'disabled ' : '') + 'onclick="djImportYtPlaylist(\\'save\\')">💾 保存</button>' +
          '<button type="button" class="primary" ' + (djImportingPl ? 'disabled ' : '') + 'onclick="djImportYtPlaylist(\\'queue\\')">▶️ 一括投入</button>' +
        '</div>' +
      '</div>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<h3 style="font-size:0.86rem;margin:0 0 6px">💾 サーバー別プレイリスト（' + plList.length + '件）</h3>' +
        '<div class="row" style="margin-bottom:6px;flex-wrap:wrap">' +
          '<input id="dj-pl-name" placeholder="プレイリスト名 (例: 作業用)" style="min-width:180px;flex:1" />' +
          '<button type="button" onclick="djSavePlaylist()">💾 保存</button>' +
        '</div>' +
        '<textarea id="dj-pl-queries" rows="3" placeholder="1行に1曲（曲名・URL）を入力" style="width:100%;font-size:0.8rem;margin-bottom:8px"></textarea>' +
        '<table><thead><tr><th>プレイリスト</th><th>収録曲</th><th>操作</th></tr></thead><tbody>' + plRowsHtml + '</tbody></table>' +
      '</div>' +
    '</div>';
  if (prevLyricsScrollTop !== null) {
    const lyrEl = document.getElementById("dj-lyrics-scroll");
    if (lyrEl) lyrEl.scrollTop = prevLyricsScrollTop;
  }
}

setInterval(() => {
  if (document.visibilityState === "hidden" || !djState?.music?.current || djState.music.paused) return;
  const m = djState.music;
  const dur = Math.max(1, Number(m.activeDurationSec || m.current.durationSec || 1));
  const elap = computeLiveElapsedSec(m);
  if (!djSeeking) {
    const bar = document.getElementById("dj-seek-bar");
    const cur = document.getElementById("dj-seek-cur");
    if (bar) bar.value = String(elap);
    if (cur) cur.textContent = fmtSec(elap);
  }
  if (elap >= dur && djEndedSyncTrackId !== m.current.id) {
    djEndedSyncTrackId = m.current.id;
    refreshDjState(false);
  }
}, 1000);

let djSpecCacheKey = "";
let djSpecCacheBytes = null;
function decodeDjSpectrumBytes(trackId, b64) {
  const key = trackId + ":" + b64.length;
  if (djSpecCacheKey === key && djSpecCacheBytes) return djSpecCacheBytes;
  try {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    djSpecCacheKey = key;
    djSpecCacheBytes = arr;
    return arr;
  } catch {
    return null;
  }
}

setInterval(() => {
  if (document.visibilityState === "hidden" || !djState?.music?.current || djState.music.paused) return;
  const vizEl = document.getElementById("dj-glass-viz");
  if (!vizEl) return;
  const m = djState.music;
  const dur = Math.max(1, Number(m.activeDurationSec || m.current.durationSec || 1));
  const exactSec = Math.min(dur, Math.max(0, Number(m.elapsedSec || 0) + (Date.now() - djFetchedAt) / 1000));
  const bars = vizEl.children;
  const nBars = bars.length;
  const spec = m.current.spectrum;
  const bytes = spec && spec.data ? decodeDjSpectrumBytes(m.current.id, spec.data) : null;
  if (bytes && bytes.length >= 4) {
    const stepMs = Math.max(50, Number(spec.stepMs || 200));
    const frameFloat = (exactSec * 1000) / stepMs;
    const maxFrame = Math.floor(bytes.length / 4) - 1;
    const f0 = Math.max(0, Math.min(maxFrame, Math.floor(frameFloat)));
    const f1 = Math.max(0, Math.min(maxFrame, f0 + 1));
    const frac = Math.max(0, Math.min(1, frameFloat - f0));
    const bands8 = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let b = 0; b < 8; b++) {
      const byte0 = bytes[f0 * 4 + (b >> 1)];
      const byte1 = bytes[f1 * 4 + (b >> 1)];
      const v0 = (b & 1) === 0 ? (byte0 >> 4) & 0x0f : byte0 & 0x0f;
      const v1 = (b & 1) === 0 ? (byte1 >> 4) & 0x0f : byte1 & 0x0f;
      bands8[b] = (v0 + (v1 - v0) * frac) / 15;
    }
    for (let i = 0; i < nBars; i++) {
      const pos = (i / Math.max(1, nBars - 1)) * 7;
      const bLo = Math.floor(pos);
      const bHi = Math.min(7, bLo + 1);
      const t = pos - bLo;
      const energy = bands8[bLo] + (bands8[bHi] - bands8[bLo]) * t;
      const h = Math.max(8, Math.min(98, Math.round(8 + energy * 90)));
      bars[i].style.height = h + "%";
    }
    return;
  }
  const wf = Array.isArray(m.current.waveform) && m.current.waveform.length > 0 ? m.current.waveform : null;
  if (wf) {
    const baseIdx = Math.floor(Math.max(0, Math.min(0.99, exactSec / dur)) * wf.length);
    const phase = Date.now() / 220;
    for (let i = 0; i < nBars; i++) {
      const sample = wf[(baseIdx + i) % wf.length] || 20;
      const pulse = 0.72 + 0.28 * Math.sin(phase + i * 0.6);
      const h = Math.max(10, Math.min(94, Math.round(sample * pulse)));
      bars[i].style.height = h + "%";
    }
  }
}, 100);

setInterval(() => {
  if (document.visibilityState === "visible") refreshDjState(false);
}, 5000);

const djClientId = "sh-" + Math.random().toString(36).slice(2, 10);
const djSeenReactionIds = new Set();
let djReactionsHydrated = false;
let djEventSource = null;
let djEventReconnectTimer = null;

function markDjReactionSeen(id) {
  if (!id) return true;
  if (djSeenReactionIds.has(id)) return false;
  djSeenReactionIds.add(id);
  if (djSeenReactionIds.size > 120) {
    const first = djSeenReactionIds.values().next().value;
    if (first) djSeenReactionIds.delete(first);
  }
  return true;
}

function flushDjRecentReactions(list) {
  if (!Array.isArray(list)) return;
  const isInitial = !djReactionsHydrated;
  djReactionsHydrated = true;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || !item.id || !item.emoji) continue;
    if (!markDjReactionSeen(item.id)) continue;
    if (!isInitial) {
      spawnDjFloatingEmoji(item.emoji);
    }
  }
}
function spawnDjFloatingEmoji(emoji) {
  const layer = document.getElementById("dj-react-layer");
  if (!layer) return;
  const el = document.createElement("span");
  el.className = "dj-float-emoji";
  el.textContent = emoji;
  el.style.left = (12 + Math.random() * 76).toFixed(1) + "%";
  el.style.setProperty("--dx1", ((Math.random() - 0.5) * 24).toFixed(0) + "px");
  el.style.setProperty("--dx2", ((Math.random() - 0.5) * 32).toFixed(0) + "px");
  el.style.setProperty("--dx3", ((Math.random() - 0.5) * 28).toFixed(0) + "px");
  layer.appendChild(el);
  setTimeout(() => {
    try { el.remove(); } catch {}
  }, 1900);
}

async function djAiQuickLaunch(label, mood) {
  if (djAiDjLoading) return;
  djAiDjMood = String(mood || "");
  const el = document.getElementById("dj-aidj-mood");
  if (el) el.value = djAiDjMood;
  showToast("🚀 " + label + " を1クリック起動中...", "ok");
  await djAiRun("enqueue", false);
}

function djToggleUpNext() {
  djUpNextEnabled = !djUpNextEnabled;
  try {
    localStorage.setItem("dj-upnext-enabled", djUpNextEnabled ? "1" : "0");
  } catch {}
  djUpNextRequestedKey = "";
  if (!djUpNextEnabled) {
    djUpNextLoading = false;
  }
  showToast(djUpNextEnabled ? "✨ AI 次の1曲おすすめを ON にしました" : "✨ AI 次の1曲おすすめを OFF にしました", "ok");
  renderDj();
}

async function djFetchUpNext(force) {
  if (!djUpNextEnabled || djUpNextLoading) return;
  djUpNextLoading = true;
  renderDj();
  try {
    const data = await djApi("/up-next", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: Boolean(force) }),
    });
    djUpNextData = data;
    djUpNextRequestedKey = data.trackKey || djUpNextRequestedKey;
    if (force) showToast("✨ 次の1曲おすすめを更新しました", "ok");
  } catch (err) {
    showToast("おすすめ選曲エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    djUpNextLoading = false;
    renderDj();
  }
}

let djPrevVolumePct = 40;

async function djToggleMute() {
  const sliderEl = document.getElementById("dj-vol");
  const vol = sliderEl
    ? Number(sliderEl.value)
    : Number(djState?.music?.volumePct ?? 40);
  let nextVol = 0;
  if (vol > 0) {
    djPrevVolumePct = vol;
    nextVol = 0;
  } else {
    nextVol = djPrevVolumePct > 0 ? djPrevVolumePct : 40;
  }
  await djControl("volume", { volumePct: nextVol });
}

async function djSendReaction(emoji) {
  try {
    const data = await djApi("/reaction", { method: "POST", body: { emoji, clientId: djClientId } });
    if (data?.event?.id && markDjReactionSeen(data.event.id)) {
      spawnDjFloatingEmoji(data.event.emoji || emoji);
    }
    if (data?.listenerCount) {
      const el = document.getElementById("dj-listener-count");
      if (el) el.textContent = String(Math.max(1, Number(data.listenerCount)));
    }
  } catch {}
}

function connectDjLiveEvents() {
  if (typeof EventSource === "undefined" || !djToken) return;
  if (djEventSource && djEventSource.readyState !== 2) return;
  if (djEventReconnectTimer) {
    clearTimeout(djEventReconnectTimer);
    djEventReconnectTimer = null;
  }
  try {
    const es = new EventSource(
      "/api/dj/" +
        encodeURIComponent(GUILD_ID) +
        "/events?token=" +
        encodeURIComponent(djToken) +
        "&clientId=" +
        encodeURIComponent(djClientId),
    );
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "reaction" && msg.emoji) {
          if (markDjReactionSeen(msg.id)) {
            spawnDjFloatingEmoji(msg.emoji);
          }
        } else if (msg.type === "listeners") {
          const el = document.getElementById("dj-listener-count");
          if (el) el.textContent = String(Math.max(1, Number(msg.count || 1)));
        } else if (msg.type === "volume" && typeof msg.volumePct === "number") {
          const vol = Math.max(0, Math.min(100, Math.round(msg.volumePct)));
          if (djState?.music) {
            if (djState.music.volumePct > 0 && vol === 0) {
              djPrevVolumePct = djState.music.volumePct;
            }
            djState.music.volumePct = vol;
          }
          const slider = document.getElementById("dj-vol");
          if (slider) slider.value = String(vol);
          const lbl = document.getElementById("dj-vol-lbl");
          if (lbl) lbl.textContent = vol + "%";
          const muteBtn = document.getElementById("dj-mute-btn");
          if (muteBtn) {
            muteBtn.textContent = vol === 0 ? "🔇" : "🔊";
            muteBtn.classList.toggle("active", vol === 0);
            muteBtn.title = vol === 0 ? "ミュート解除" : "ミュート";
            muteBtn.setAttribute("aria-label", vol === 0 ? "ミュート解除" : "ミュート");
          }
        }
      } catch {}
    };
    es.onerror = () => {
      if (es.readyState === 2) {
        if (djEventSource === es) djEventSource = null;
        if (!djEventReconnectTimer) {
          djEventReconnectTimer = setTimeout(() => {
            djEventReconnectTimer = null;
            connectDjLiveEvents();
          }, 3000);
        }
      }
    };
    djEventSource = es;
  } catch {}
}

connectDjLiveEvents();
refreshDjState(true);
</script>
</body>
</html>`;
}
