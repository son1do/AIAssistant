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
  if (!(await showConfirmDialog("チャンネル (" + channelId + ") の会話履歴をリセットしますか？", { title: "🗑️ 会話履歴リセット", okLabel: "リセットする" }))) return;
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

function parseAnnouncementButtons(raw) {
  return String(raw || "")
    .split(/\\r?\\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const sep = line.indexOf("|");
      if (sep <= 0) return null;
      const label = line.slice(0, sep).trim();
      const url = line.slice(sep + 1).trim();
      if (!label || !/^https?:\\/\\//i.test(url)) return null;
      return { label: label.slice(0, 80), url };
    })
    .filter(Boolean)
    .slice(0, 5);
}

function loadPostedAnnouncementForEdit(id) {
  const item = (state.overview?.postedAnnouncements || []).find((x) => x.id === id);
  if (!item) return;
  editingPostedAnnouncementId = id;
  if (activeTab !== "composer") {
    showTab("composer");
  } else {
    render();
  }
  setTimeout(() => {
    const setVal = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val ?? ""; };
    const nextMode = item.embed ? (item.embed.mode === "v2" ? "v2" : "embed") : "plain";
    setVal("ann-ch", item.channelId || "");
    setVal("ann-msg", item.content || "");
    setVal("ann-emb-mode", nextMode);
    setVal("ann-emb-title", item.embed?.title || "");
    setVal("ann-emb-color", item.embed?.color || "#5865f2");
    setVal("ann-emb-footer", item.embed?.footer || "");
    setVal("ann-emb-img", item.embed?.imageUrl || "");
    setVal("ann-emb-thumb", item.embed?.thumbnailUrl || "");
    setVal("ann-emb-desc", item.embed?.description || "");
    setVal("ann-emb-btns", (item.embed?.buttons || []).map((b) => b.label + " | " + b.url).join("\\n"));
    setVal("ann-send-at", "");
    syncComposerModeUi();
    captureComposerFormState();
    updateEmbedPreview();
    document.getElementById("ann-builder-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 0);
}

function syncComposerModeUi() {
  const mode = document.getElementById("ann-emb-mode")?.value || "plain";
  const embArea = document.getElementById("ann-embed-fields");
  if (embArea) embArea.style.display = mode === "plain" ? "none" : "";
  const msgEl = document.getElementById("ann-msg");
  const counterEl = document.getElementById("ann-msg-count");
  if (msgEl && counterEl) {
    counterEl.textContent = (msgEl.value || "").length + " / 2000";
  }
}

function insertComposerMd(targetId, kind) {
  const el = document.getElementById(targetId);
  if (!el) return;
  const val = el.value || "";
  const start = typeof el.selectionStart === "number" ? el.selectionStart : val.length;
  const end = typeof el.selectionEnd === "number" ? el.selectionEnd : val.length;
  const selected = val.slice(start, end);
  let inserted = "";
  let cursorOffset = 0;

  if (kind === "h1") { inserted = "# " + (selected || "見出し1"); cursorOffset = inserted.length; }
  else if (kind === "h2") { inserted = "## " + (selected || "見出し2"); cursorOffset = inserted.length; }
  else if (kind === "h3") { inserted = "### " + (selected || "見出し3"); cursorOffset = inserted.length; }
  else if (kind === "bold") { inserted = "**" + (selected || "太字テキスト") + "**"; cursorOffset = inserted.length - 2; }
  else if (kind === "italic") { inserted = "*" + (selected || "斜体テキスト") + "*"; cursorOffset = inserted.length - 1; }
  else if (kind === "underline") { inserted = "__" + (selected || "下線テキスト") + "__"; cursorOffset = inserted.length - 2; }
  else if (kind === "strike") { inserted = "~~" + (selected || "打ち消し") + "~~"; cursorOffset = inserted.length - 2; }
  else if (kind === "spoiler") { inserted = "||" + (selected || "ネタバレ内容") + "||"; cursorOffset = inserted.length - 2; }
  else if (kind === "quote") {
    const body = selected || "引用テキスト";
    inserted = body.split("\\n").map((line) => "> " + line).join("\\n");
    cursorOffset = inserted.length;
  }
  else if (kind === "list") {
    const body = selected || "項目1\\n項目2";
    inserted = body.split("\\n").map((line) => "- " + line).join("\\n");
    cursorOffset = inserted.length;
  }
  else if (kind === "code") { inserted = "\\x60" + (selected || "code") + "\\x60"; cursorOffset = inserted.length - 1; }
  else if (kind === "codeblock") { inserted = "\\x60\\x60\\x60\\n" + (selected || "コード内容") + "\\n\\x60\\x60\\x60"; cursorOffset = inserted.length - 4; }
  else if (kind === "link") { inserted = "[" + (selected || "リンク名") + "](https://example.com)"; cursorOffset = inserted.length - 1; }
  else if (kind === "ts") {
    const sendAtVal = document.getElementById("ann-send-at")?.value?.trim();
    const unix = Math.floor((sendAtVal ? new Date(sendAtVal).getTime() : Date.now()) / 1000);
    inserted = "<t:" + unix + ":F> (<t:" + unix + ":R>)";
    cursorOffset = inserted.length;
  }
  else if (kind === "here") { inserted = "@here "; cursorOffset = inserted.length; }
  else if (kind === "everyone") { inserted = "@everyone "; cursorOffset = inserted.length; }

  el.value = val.slice(0, start) + inserted + val.slice(end);
  el.focus();
  if (typeof el.setSelectionRange === "function") {
    const pos = start + cursorOffset;
    el.setSelectionRange(pos, pos);
  }
  syncComposerModeUi();
  updateEmbedPreview();
}

function setComposerSendAtPreset(preset) {
  const el = document.getElementById("ann-send-at");
  if (!el) return;
  if (preset === "clear") {
    el.value = "";
    updateEmbedPreview();
    return;
  }
  const d = new Date();
  if (preset === "30m") d.setMinutes(d.getMinutes() + 30);
  else if (preset === "1h") d.setHours(d.getHours() + 1);
  else if (preset === "tonight21") {
    d.setHours(21, 0, 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  } else if (preset === "tomorrow9") {
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
  }
  const pad = (n) => String(n).padStart(2, "0");
  el.value = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  updateEmbedPreview();
}

function applyComposerTemplate(kind) {
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const unix = Math.floor((Date.now() + 3600 * 1000) / 1000);
  if (kind === "notice") {
    setVal("ann-emb-mode", "plain");
    setVal("ann-msg", "## 📢 お知らせ\\nみなさんこんにちは！以下の内容をご案内します。\\n\\n- **ポイント1**: 詳細をここに記入\\n- **ポイント2**: 必要なリンクや日時を記入\\n\\n> ご質問があればお気軽に返信してください！");
  } else if (kind === "event") {
    setVal("ann-emb-mode", "v2");
    setVal("ann-msg", "@here イベント開催のお知らせです！");
    setVal("ann-emb-title", "🎉 週末サーバーイベント開催！");
    setVal("ann-emb-color", "#22c55e");
    setVal("ann-emb-desc", "### 📅 開催日時\\n<t:" + unix + ":F> (<t:" + unix + ":R>)\\n\\n### 🎮 内容\\n- 集合場所: 雑談 VC\\n- 参加条件: どなたでも参加OK！\\n\\n参加できる方はリアクションをお願いします 🙌");
    setVal("ann-emb-footer", "途中参加・途中抜けOK");
  } else if (kind === "maintenance") {
    setVal("ann-emb-mode", "embed");
    setVal("ann-msg", "");
    setVal("ann-emb-title", "🔧 メンテナンスのお知らせ");
    setVal("ann-emb-color", "#f59e0b");
    setVal("ann-emb-desc", "下記の日時でシステム更新・再起動を行います。\\n\\n- **開始予定**: <t:" + unix + ":F>\\n- **影響範囲**: 一時的に Bot が応答しなくなります（約 1〜2 分）\\n\\nご不便をおかけしますがよろしくお願いいたします。");
    setVal("ann-emb-footer", "Sonido Bot 運営");
  } else if (kind === "rules") {
    setVal("ann-emb-mode", "v2");
    setVal("ann-msg", "");
    setVal("ann-emb-title", "📜 サーバーガイド＆ルール");
    setVal("ann-emb-color", "#5865f2");
    setVal("ann-emb-desc", "### 1. 基本マナー\\n- 相手を尊重して楽しく交流しましょう\\n- ネタバレは ||スポイラー|| を活用してください\\n\\n### 2. 便利な機能\\n- \\x60/help\\x60 で Bot の機能一覧を確認できます");
    setVal("ann-emb-footer", "ルールは随時更新されます");
  }
  syncComposerModeUi();
  updateEmbedPreview();
}

function cancelPostedAnnouncementEdit() {
  editingPostedAnnouncementId = "";
  clearComposerFormSnapshot();
  render();
}

async function removePostedAnnouncementDirect(id) {
  if (!(await showConfirmDialog("この投稿済みメッセージ履歴を一覧から削除しますか？（Discord 上のメッセージ自体は消えません）", { title: "🗑️ 投稿履歴の削除", okLabel: "履歴から削除" }))) return;
  await api("/api/ops/announcements/posted/" + encodeURIComponent(id), { method: "DELETE" });
  if (editingPostedAnnouncementId === id) editingPostedAnnouncementId = "";
  await refreshAll();
}

function formatAnnFileSize(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + " MB";
  if (b >= 1024) return Math.round(b / 1024) + " KB";
  return b + " B";
}

function isAnnImageAttachment(a) {
  const mime = String(a?.mimeType || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  const name = String(a?.storedName || a?.fileName || "").toLowerCase();
  return name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".gif") || name.endsWith(".webp");
}

function renderAnnouncementAttachmentCard(a) {
  const isImg = isAnnImageAttachment(a);
  const mime = String(a?.mimeType || "").toLowerCase();
  const icon = mime.startsWith("video/")
    ? "🎬"
    : mime.startsWith("audio/")
      ? "🎵"
      : mime.endsWith("pdf")
        ? "📄"
        : mime.includes("zip")
          ? "📦"
          : "📎";
  const thumbHtml = isImg
    ? '<img src="' + esc(withToken("/api/ops/announce/image/" + encodeURIComponent(a.storedName))) + '" alt="" style="width:104px;height:72px;object-fit:cover;border-radius:6px;display:block" />'
    : '<div style="width:104px;height:72px;border-radius:6px;background:rgba(148,163,184,0.12);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px"><span style="font-size:1.5rem">' + icon + '</span><span class="muted" style="font-size:0.65rem">' + esc(formatAnnFileSize(a.sizeBytes)) + '</span></div>';
  return (
    '<div style="position:relative;border:1px solid var(--border);border-radius:8px;padding:4px;background:var(--card2);width:112px">' +
      thumbHtml +
      '<div class="muted" style="font-size:0.68rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px" title="' + esc(a.fileName) + '">' + esc(a.fileName) + '</div>' +
      '<button type="button" class="danger" style="position:absolute;top:2px;right:2px;padding:0 5px;font-size:0.7rem;line-height:1.3" onclick="event.stopPropagation();removeAnnouncementUploadedImage(\\'' + esc(a.storedName) + '\\')" title="削除">×</button>' +
    '</div>'
  );
}

function renderAnnouncementImageList() {
  const listEl = document.getElementById("ann-img-list");
  const countEl = document.getElementById("ann-img-count");
  if (countEl) countEl.textContent = (annUploadedImages.length || 0) + " / 4";
  if (listEl) {
    listEl.innerHTML = (annUploadedImages || []).map((a) => renderAnnouncementAttachmentCard(a)).join("");
  }
  updateEmbedPreview();
}

function readFileAsBase64DataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
    reader.readAsDataURL(file);
  });
}

async function uploadAnnouncementImageFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (files.length === 0) return;
  for (const file of files) {
    if (annUploadedImages.length >= 4) {
      showToast("添付ファイルは最大 4 件までです", "warn");
      break;
    }
    if (file.size > 25 * 1024 * 1024) {
      showToast(file.name + " は 25MB を超えているためスキップしました", "err");
      continue;
    }
    try {
      const dataUrl = await readFileAsBase64DataUrl(file);
      const res = await api("/api/ops/announce/upload-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name || "attachment.bin",
          mimeType: file.type,
          dataBase64: dataUrl,
        }),
      });
      if (res && res.attachment) {
        annUploadedImages.push(res.attachment);
        renderAnnouncementImageList();
      }
    } catch (err) {
      showToast("ファイルアップロード失敗: " + (err instanceof Error ? err.message : String(err)), "err");
    }
  }
}

function handleAnnouncementDrop(ev) {
  ev.preventDefault();
  const dropEl = document.getElementById("ann-img-drop");
  if (dropEl) dropEl.style.borderColor = "var(--border)";
  if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
    void uploadAnnouncementImageFiles(ev.dataTransfer.files);
  }
}

function handleAnnouncementPaste(ev) {
  if (editingPostedAnnouncementId) return;
  const items = Array.from(ev.clipboardData?.items || []);
  const imageFiles = items
    .filter((item) => item.kind === "file" && item.type && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (imageFiles.length > 0) {
    ev.preventDefault();
    void uploadAnnouncementImageFiles(imageFiles);
  }
}

async function removeAnnouncementUploadedImage(storedName) {
  annUploadedImages = annUploadedImages.filter((a) => a.storedName !== storedName);
  renderAnnouncementImageList();
  try {
    await api("/api/ops/announce/image/" + encodeURIComponent(storedName), { method: "DELETE" });
  } catch {
    // ignore
  }
}

function renderAnnouncementExtraChannelList() {
  const el = document.getElementById("ann-extra-ch-list");
  if (!el) return;
  el.innerHTML = (annExtraChannelIds || []).map((cid) =>
    '<span class="badge" style="display:inline-flex;align-items:center;gap:4px">' + esc(getChannelLabel(cid)) +
      ' <button type="button" style="padding:0 4px;font-size:0.68rem" onclick="removeAnnouncementExtraChannel(\\'' + esc(cid) + '\\')">×</button></span>',
  ).join("");
}

function addAnnouncementExtraChannel() {
  const primary = document.getElementById("ann-ch")?.value?.trim() || "";
  const extra = document.getElementById("ann-extra-ch")?.value?.trim() || "";
  if (!extra) return;
  if (extra === primary || annExtraChannelIds.includes(extra)) {
    showToast("そのチャンネルはすでに配信先に含まれています", "warn");
    return;
  }
  if (annExtraChannelIds.length >= 9) {
    showToast("マルチ配信は最大 10 チャンネルまでです", "warn");
    return;
  }
  annExtraChannelIds.push(extra);
  renderAnnouncementExtraChannelList();
}

function removeAnnouncementExtraChannel(cid) {
  annExtraChannelIds = annExtraChannelIds.filter((id) => id !== cid);
  renderAnnouncementExtraChannelList();
}

const COMPOSER_FIELD_IDS = [
  "ann-ch",
  "ann-emb-mode",
  "ann-send-at",
  "ann-remind-min",
  "ann-msg",
  "ann-ai-tone",
  "ann-emb-title",
  "ann-emb-color",
  "ann-emb-footer",
  "ann-emb-img",
  "ann-emb-thumb",
  "ann-emb-desc",
  "ann-emb-btns",
];

function captureComposerFormState() {
  if (!document.getElementById("ann-builder-card")) return;
  const snap = {};
  for (const id of COMPOSER_FIELD_IDS) {
    const el = document.getElementById(id);
    if (el) snap[id] = el.value;
  }
  composerFormSnapshot = snap;
}

function restoreComposerFormState() {
  if (!document.getElementById("ann-builder-card")) return;
  if (composerFormSnapshot) {
    for (const id of COMPOSER_FIELD_IDS) {
      if (!(id in composerFormSnapshot)) continue;
      const el = document.getElementById(id);
      if (el) el.value = composerFormSnapshot[id] ?? "";
    }
  }
  syncComposerModeUi();
  updateEmbedPreview();
}

function clearComposerFormSnapshot() {
  composerFormSnapshot = null;
}

function loadAnnouncementIntoComposer(item, toastLabel) {
  editingPostedAnnouncementId = "";
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v || "";
  };
  setVal("ann-ch", item.channelId || "");
  setVal("ann-msg", item.rawContent ?? item.content ?? "");
  const emb = item.embed || null;
  setVal("ann-emb-mode", emb ? (emb.mode === "v2" ? "v2" : "embed") : "plain");
  setVal("ann-emb-title", emb?.title || item.embedTitle || "");
  setVal("ann-emb-desc", emb?.description || item.embedDescription || "");
  setVal("ann-emb-color", emb?.color || "#5865f2");
  setVal("ann-emb-footer", emb?.footer || "");
  setVal("ann-emb-img", emb?.imageUrl || "");
  setVal("ann-emb-thumb", emb?.thumbnailUrl || "");
  setVal(
    "ann-emb-btns",
    Array.isArray(emb?.buttons) ? emb.buttons.map((b) => b.label + " | " + b.url).join("\\n") : "",
  );
  setVal("ann-remind-min", String(item.remindBeforeMinutes || 0));
  annExtraChannelIds = Array.isArray(item.extraChannelIds) ? [...item.extraChannelIds] : [];
  renderAnnouncementExtraChannelList();
  captureComposerFormState();
  updateEmbedPreview();
  document.getElementById("ann-builder-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (toastLabel) showToast(toastLabel, "ok");
}

function duplicateScheduledAnnouncement(id) {
  const item = (state.tasks?.scheduledAnnouncements || []).find((x) => x.id === id);
  if (!item) return;
  loadAnnouncementIntoComposer(item, "📋 予約内容をフォームへ複製しました（日時を指定して登録できます）");
}

function duplicatePostedAnnouncement(id) {
  const item = (state.overview?.postedAnnouncements || []).find((x) => x.id === id);
  if (!item) return;
  loadAnnouncementIntoComposer(item, "📋 投稿済み内容をフォームへ複製しました");
}

async function saveAnnouncementDraftDirect() {
  const channelId = document.getElementById("ann-ch")?.value?.trim() || "";
  const message = document.getElementById("ann-msg")?.value?.trim() || "";
  const rawMode = document.getElementById("ann-emb-mode")?.value || "plain";
  const mode = rawMode === "v2" ? "v2" : rawMode === "embed" ? "embed" : "plain";
  const title = document.getElementById("ann-emb-title")?.value?.trim() || "";
  const description = document.getElementById("ann-emb-desc")?.value?.trim() || "";
  const color = document.getElementById("ann-emb-color")?.value || "#5865f2";
  const footer = document.getElementById("ann-emb-footer")?.value?.trim() || "";
  const imageUrl = document.getElementById("ann-emb-img")?.value?.trim() || "";
  const thumbnailUrl = document.getElementById("ann-emb-thumb")?.value?.trim() || "";
  const buttons = parseAnnouncementButtons(document.getElementById("ann-emb-btns")?.value || "");
  const remindBeforeMinutes = Number(document.getElementById("ann-remind-min")?.value || 0) || 0;
  const hasEmbed =
    mode !== "plain" &&
    Boolean(title || description || footer || imageUrl || thumbnailUrl || buttons.length > 0);
  if (!message && !hasEmbed) {
    showToast("下書き保存する本文またはカード内容を入力してください", "warn");
    return;
  }
  const draftName = await showPromptDialog("下書きの名前（空欄で自動命名）", title || message.slice(0, 30), {
    title: "📝 下書き保存",
    okLabel: "保存する",
  });
  if (draftName === null) return;
  await api("/api/ops/announcements/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: draftName.trim() || undefined,
      channelId: channelId || undefined,
      extraChannelIds: annExtraChannelIds.length > 0 ? annExtraChannelIds : undefined,
      message: message || undefined,
      embed: hasEmbed ? { mode: mode === "v2" ? "v2" : "embed", title, description, color, footer, imageUrl, thumbnailUrl, buttons } : undefined,
      remindBeforeMinutes: remindBeforeMinutes > 0 ? remindBeforeMinutes : undefined,
    }),
  });
  showToast("📝 下書きを保存しました！", "ok");
  await refreshAll();
}

function loadAnnouncementDraft(id) {
  const item = (state.tasks?.announcementDrafts || []).find((x) => x.id === id);
  if (!item) return;
  loadAnnouncementIntoComposer(item, "📂 下書き「" + item.name + "」を読み込みました");
}

async function removeAnnouncementDraftDirect(id) {
  if (!(await showConfirmDialog("この下書きを削除しますか？", { title: "🗑️ 下書き削除", okLabel: "削除する" }))) return;
  await api("/api/ops/announcements/drafts/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function rewriteAnnouncementWithAi() {
  const mode = document.getElementById("ann-emb-mode")?.value || "plain";
  const tone = document.getElementById("ann-ai-tone")?.value || "polite";
  const msgEl = document.getElementById("ann-msg");
  const descEl = document.getElementById("ann-emb-desc");
  const titleEl = document.getElementById("ann-emb-title");
  const sourceText = (msgEl?.value?.trim() || descEl?.value?.trim() || "").trim();
  if (!sourceText) {
    showToast("先にメモや下書き文章を入力してください", "warn");
    return;
  }
  showToast("✨ Gemini で告知文章を整形しています...", "ok");
  try {
    const res = await api("/api/ops/announce/ai-rewrite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: sourceText, tone, mode }),
    });
    if (mode !== "plain" && descEl) {
      if (res.title && titleEl) titleEl.value = res.title;
      if (res.text) descEl.value = res.text;
    } else if (msgEl && res.text) {
      msgEl.value = res.text;
    }
    updateEmbedPreview();
    showToast("✨ AI で告知文章を整形しました！", "ok");
  } catch (err) {
    showToast("AI 整形エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function sendAnnouncement() {
  const channelId = document.getElementById("ann-ch")?.value?.trim() || "";
  const message = document.getElementById("ann-msg")?.value?.trim() || "";
  const rawMode = document.getElementById("ann-emb-mode")?.value || "plain";
  const mode = rawMode === "v2" ? "v2" : rawMode === "embed" ? "embed" : "plain";
  const title = document.getElementById("ann-emb-title")?.value?.trim() || "";
  const description = document.getElementById("ann-emb-desc")?.value?.trim() || "";
  const color = document.getElementById("ann-emb-color")?.value || "#5865f2";
  const footer = document.getElementById("ann-emb-footer")?.value?.trim() || "";
  const imageUrl = document.getElementById("ann-emb-img")?.value?.trim() || "";
  const thumbnailUrl = document.getElementById("ann-emb-thumb")?.value?.trim() || "";
  const buttons = parseAnnouncementButtons(document.getElementById("ann-emb-btns")?.value || "");
  const sendAtRaw = document.getElementById("ann-send-at")?.value?.trim() || "";
  const hasImages = !editingPostedAnnouncementId && annUploadedImages.length > 0;
  const hasEmbed =
    mode !== "plain" &&
    Boolean(title || description || footer || imageUrl || thumbnailUrl || buttons.length > 0 || (mode === "v2" && hasImages) || mode === "v2");
  if (!editingPostedAnnouncementId && !channelId) {
    alert("送信先チャンネルを選択してください");
    return;
  }
  if (!message && !hasEmbed && !hasImages) {
    alert("メッセージ本文、画像添付、または Embed / Components V2 の内容を入力してください");
    return;
  }
  if (message.length > 2000) {
    alert("通常メッセージ本文は 2000 文字以内にしてください（現在 " + message.length + " 文字）");
    return;
  }
  const embedPayload = hasEmbed
    ? { mode: mode === "v2" ? "v2" : "embed", title, description, color, footer, imageUrl, thumbnailUrl, buttons }
    : undefined;

  if (editingPostedAnnouncementId) {
    await api("/api/ops/announcements/posted/" + encodeURIComponent(editingPostedAnnouncementId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message || undefined, embed: embedPayload }),
    });
    editingPostedAnnouncementId = "";
    showToast("💾 Discord 上の投稿済みメッセージを更新しました！", "ok");
    await refreshAll();
    return;
  }

  const remindBeforeMinutes = Number(document.getElementById("ann-remind-min")?.value || 0) || 0;
  const body = {
    channelId,
    extraChannelIds: annExtraChannelIds.length > 0 ? annExtraChannelIds : undefined,
    message: message || undefined,
    embed: embedPayload,
    attachments: annUploadedImages.length > 0 ? annUploadedImages : undefined,
    remindBeforeMinutes: sendAtRaw && remindBeforeMinutes > 0 ? remindBeforeMinutes : undefined,
    sendAt: sendAtRaw ? new Date(sendAtRaw).toISOString() : undefined,
  };
  const res = await api("/api/ops/announce", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  annUploadedImages = [];
  annExtraChannelIds = [];
  clearComposerFormSnapshot();
  ["ann-msg", "ann-emb-title", "ann-emb-desc", "ann-emb-footer", "ann-emb-img", "ann-emb-thumb", "ann-emb-btns", "ann-send-at"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const remindEl = document.getElementById("ann-remind-min");
  if (remindEl) remindEl.value = "0";
  captureComposerFormState();
  renderAnnouncementImageList();
  renderAnnouncementExtraChannelList();
  const chNote = (res.channelCount || res.deliveredCount || 1) > 1
    ? "（" + (res.channelCount || res.deliveredCount) + "チャンネル同時）"
    : "";
  showToast(
    res.scheduled
      ? "⏰ 予約投稿を登録しました" + chNote + " (" + new Date(res.sendAt).toLocaleString("ja-JP") + ")"
      : "📣 Discord へメッセージを送信しました" + chNote + "！",
    "ok",
  );
  await refreshAll();
}

function formatDiscordMiniMd(raw) {
  let html = esc(raw || "");
  // コードブロック
  html = html.replace(/\\x60\\x60\\x60(?:[a-zA-Z0-9_-]+)?\\n?([\\s\\S]*?)\\x60\\x60\\x60/g, '<pre style="background:#1e1f22;padding:8px 10px;border-radius:6px;margin:4px 0;overflow-x:auto;font-size:0.8rem"><code>$1</code></pre>');
  // 見出し（行頭）
  html = html.replace(/^### (.+)$/gm, '<div style="font-size:0.95rem;font-weight:700;margin:4px 0 2px">$1</div>');
  html = html.replace(/^## (.+)$/gm, '<div style="font-size:1.08rem;font-weight:700;margin:5px 0 2px">$1</div>');
  html = html.replace(/^# (.+)$/gm, '<div style="font-size:1.22rem;font-weight:800;margin:6px 0 3px">$1</div>');
  // 引用
  html = html.replace(/^&gt; (.+)$/gm, '<div style="border-left:3px solid #6b7280;padding-left:8px;margin:2px 0;color:#cbd5e1">$1</div>');
  // 箇条書き
  html = html.replace(/^- (.+)$/gm, '<div style="padding-left:10px">• $1</div>');
  // インライン装飾
  html = html
    .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<u>$1</u>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/\\*([^*\\n]+)\\*/g, "<em>$1</em>")
    .replace(/\\|\\|([^|]+)\\|\\|/g, '<span style="background:#1e1f22;color:#94a3b8;padding:0 4px;border-radius:3px" title="スポイラー">$1</span>')
    .replace(/\\x60([^\\x60]+)\\x60/g, '<code style="background:#1e1f22;padding:1px 4px;border-radius:3px">$1</code>')
    .replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^)\\s]+)\\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#60a5fa">$1</a>')
    .replace(/&lt;t:(\\d+)(?::([a-zA-Z]))?&gt;/g, (_, sec) => {
      const dt = new Date(Number(sec) * 1000);
      return '<span style="background:rgba(148,163,184,0.2);padding:1px 5px;border-radius:4px;font-size:0.82em">🕒 ' + esc(dt.toLocaleString("ja-JP")) + '</span>';
    });
  return html.replace(/\\n/g, "<br>");
}

function updateEmbedPreview() {
  syncComposerModeUi();
  const box = document.getElementById("ann-preview-box");
  if (!box) return;
  const msg = document.getElementById("ann-msg")?.value?.trim() || "";
  const sendAt = document.getElementById("ann-send-at")?.value?.trim() || "";
  const rawMode = document.getElementById("ann-emb-mode")?.value || "plain";
  const mode = rawMode === "v2" ? "v2" : rawMode === "embed" ? "embed" : "plain";
  const title = document.getElementById("ann-emb-title")?.value?.trim() || "";
  const desc = document.getElementById("ann-emb-desc")?.value?.trim() || "";
  const color = document.getElementById("ann-emb-color")?.value || "#5865f2";
  const footer = document.getElementById("ann-emb-footer")?.value?.trim() || "";
  const img = document.getElementById("ann-emb-img")?.value?.trim() || "";
  const thumb = document.getElementById("ann-emb-thumb")?.value?.trim() || "";
  const buttons = parseAnnouncementButtons(document.getElementById("ann-emb-btns")?.value || "");
  const uploadedImgs = !editingPostedAnnouncementId && Array.isArray(annUploadedImages) ? annUploadedImages : [];
  const uploadedImgsHtml = uploadedImgs.length > 0
    ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">' +
        uploadedImgs.map((a) => {
          const isImg = isAnnImageAttachment(a);
          return isImg
            ? '<img src="' + esc(withToken("/api/ops/announce/image/" + encodeURIComponent(a.storedName))) + '" style="max-width:180px;max-height:140px;object-fit:cover;border-radius:6px" />'
            : '<div class="badge" style="padding:4px 8px">📎 ' + esc(a.fileName) + ' (' + esc(formatAnnFileSize(a.sizeBytes)) + ')</div>';
        }).join("") +
      '</div>'
    : '';
  box.style.borderLeftColor = "transparent";
  if (!msg && uploadedImgs.length === 0 && (mode === "plain" || (!title && !desc && !footer && !img && !thumb && buttons.length === 0))) {
    box.innerHTML = '<div class="muted">メッセージ本文やカード内容を入力すると、ここに Discord 風 Markdown ライブプレビューが表示されます</div>';
    return;
  }
  const botName = state.overview?.client?.botTag?.split("#")[0] || "Sonido Bot";
  const timeText = editingPostedAnnouncementId
    ? "✏️ 既存メッセージ編集中"
    : sendAt
      ? "⏰ 予約: " + sendAt.replace("T", " ")
      : "今日 " + new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  const btnsHtml = mode !== "plain" && buttons.length > 0
    ? '<div class="dc-v2-btns">' + buttons.map((b) => '<span class="dc-v2-btn">🔗 ' + esc(b.label) + '</span>').join("") + '</div>'
    : '';
  let contentBlock = "";
  if (mode === "plain") {
    contentBlock = (msg ? '<div class="dc-msg">' + formatDiscordMiniMd(msg) + '</div>' : '') + uploadedImgsHtml;
  } else if (mode === "v2") {
    contentBlock =
      '<div class="dc-v2-card" style="border-left-color:' + esc(color) + '">' +
        (msg ? '<div class="dc-msg">' + formatDiscordMiniMd(msg) + '</div>' : '') +
        (title ? '<div class="dc-embed-title">' + formatDiscordMiniMd(title) + '</div>' : '') +
        ((msg || title) && desc ? '<div class="dc-v2-sep"></div>' : '') +
        (desc ? '<div class="dc-embed-desc">' + formatDiscordMiniMd(desc) + '</div>' : '') +
        (img && /^https?:\\/\\//i.test(img) ? '<img src="' + esc(img) + '" style="max-width:100%;max-height:180px;border-radius:6px;margin-top:8px" />' : '') +
        (thumb && /^https?:\\/\\//i.test(thumb) ? '<img src="' + esc(thumb) + '" style="max-width:96px;max-height:96px;border-radius:8px;margin-top:8px" />' : '') +
        uploadedImgsHtml +
        btnsHtml +
        (footer ? '<div class="dc-v2-sep"></div><div class="dc-embed-footer">' + esc(footer) + '</div>' : '') +
      '</div>';
  } else {
    const hasEmbed = Boolean(title || desc || footer || img || thumb);
    contentBlock =
      (msg ? '<div class="dc-msg">' + formatDiscordMiniMd(msg) + '</div>' : '') +
      (hasEmbed
        ? '<div class="dc-embed" style="border-left-color:' + esc(color) + '">' +
            (title ? '<div class="dc-embed-title">' + formatDiscordMiniMd(title) + '</div>' : '') +
            (desc ? '<div class="dc-embed-desc">' + formatDiscordMiniMd(desc) + '</div>' : '') +
            (img && /^https?:\\/\\//i.test(img) ? '<img src="' + esc(img) + '" style="max-width:100%;max-height:180px;border-radius:6px;margin-top:8px" />' : '') +
            (footer ? '<div class="dc-embed-footer">' + esc(footer) + '</div>' : '') +
          '</div>'
        : '') +
      uploadedImgsHtml +
      btnsHtml;
  }
  const modeBadge = mode === "plain" ? "通常コメント" : mode === "v2" ? "Components V2" : "Embed";
  box.innerHTML =
    '<div class="dc-preview">' +
      '<div class="dc-av">🤖</div>' +
      '<div class="dc-body">' +
        '<div class="dc-head"><span class="dc-name">' + esc(botName) + '</span><span class="dc-bot-tag">APP</span><span class="badge" style="font-size:0.65rem">' + modeBadge + '</span><span class="dc-time">' + esc(timeText) + '</span></div>' +
        contentBlock +
      '</div>' +
    '</div>';
}

async function resyncCommands() {
  if (!(await showConfirmDialog("参加中の全サーバーへスラッシュコマンドを再登録しますか？", { title: "🔄 コマンド再同期", okLabel: "再同期する", danger: false }))) return;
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

async function deletePgTemplate(id) {
  if (!(await showConfirmDialog("このテンプレートを削除しますか？", { title: "🗑️ テンプレート削除", okLabel: "削除する" }))) return;
  const prev = customPgTemplates.find((t) => t.id === id);
  customPgTemplates = customPgTemplates.filter((t) => t.id !== id);
  persistPgTemplates(customPgTemplates);
  render();
  if (prev) {
    showToast("🗑️ テンプレート「" + prev.name + "」を削除しました", "ok", {
      onUndo: async () => {
        customPgTemplates = [prev, ...customPgTemplates].slice(0, 30);
        persistPgTemplates(customPgTemplates);
        render();
        showToast("↩️ テンプレートを元に戻しました", "ok");
      },
    });
  }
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
