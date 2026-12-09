export const DASHBOARD_SCRIPT_ACTIONS_TOOLS = `async function savePresence(mode) {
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

function formatDiscordMiniMd(raw) {
  return esc(raw || "")
    .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
    .replace(/\\x60([^\\x60]+)\\x60/g, '<code style="background:#1e1f22;padding:1px 4px;border-radius:3px">$1</code>');
}

function updateEmbedPreview() {
  const box = document.getElementById("ann-preview-box");
  if (!box) return;
  const msg = document.getElementById("ann-msg")?.value?.trim() || "";
  const sendAt = document.getElementById("ann-send-at")?.value?.trim() || "";
  const title = document.getElementById("ann-emb-title")?.value?.trim() || "";
  const desc = document.getElementById("ann-emb-desc")?.value?.trim() || "";
  const color = document.getElementById("ann-emb-color")?.value || "#58a6ff";
  const footer = document.getElementById("ann-emb-footer")?.value?.trim() || "";
  const img = document.getElementById("ann-emb-img")?.value?.trim() || "";
  box.style.borderLeftColor = "transparent";
  if (!msg && !title && !desc && !footer && !img) {
    box.innerHTML = '<div class="muted">通常メッセージや Embed の内容を入力するとここに Discord 風ライブプレビューが表示されます</div>';
    return;
  }
  const botName = state.overview?.client?.botTag?.split("#")[0] || "Discord Gemini Bot";
  const timeText = sendAt ? "⏰ 予約: " + sendAt.replace("T", " ") : "今日 " + new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  const hasEmbed = Boolean(title || desc || footer || img);
  const embedHtml = hasEmbed
    ? '<div class="dc-embed" style="border-left-color:' + esc(color) + '">' +
        (title ? '<div class="dc-embed-title">' + formatDiscordMiniMd(title) + '</div>' : '') +
        (desc ? '<div class="dc-embed-desc">' + formatDiscordMiniMd(desc) + '</div>' : '') +
        (img && /^https?:\\/\\//i.test(img) ? '<img src="' + esc(img) + '" style="max-width:100%;max-height:180px;border-radius:6px;margin-top:8px" />' : '') +
        (footer ? '<div class="dc-embed-footer">' + esc(footer) + '</div>' : '') +
      '</div>'
    : '';
  box.innerHTML =
    '<div class="dc-preview">' +
      '<div class="dc-av">🤖</div>' +
      '<div class="dc-body">' +
        '<div class="dc-head"><span class="dc-name">' + esc(botName) + '</span><span class="dc-bot-tag">APP</span><span class="dc-time">' + esc(timeText) + '</span></div>' +
        (msg ? '<div class="dc-msg">' + formatDiscordMiniMd(msg) + '</div>' : '') +
        embedHtml +
      '</div>' +
    '</div>';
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
    .replace(/{user}/gi, "@サンプルユーザー")
    .replace(/{username}/gi, "サンプルユーザー")
    .replace(/{server}/gi, serverName || "テストサーバー")
    .replace(/{memberCount}/gi, "42");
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
`;
