export const DASHBOARD_SCRIPT_ACTIONS_OPS = `async function removeMonitor(kind, id) {
  if (!(await showConfirmDialog("この監視登録 (" + kind + " / " + id + ") を削除しますか？", { title: "🗑️ 監視登録の削除", okLabel: "削除する" }))) return;
  await api("/api/monitors/" + encodeURIComponent(kind) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function removeTask(kind, id) {
  if (!(await showConfirmDialog("この項目 (" + kind + " / " + id + ") を削除/解除しますか？", { title: "🗑️ タスク・ミュートの削除", okLabel: "削除する" }))) return;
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
  if (!(await showConfirmDialog("この予約投稿を今すぐ Discord へ繰り上げ送信しますか？", { title: "📣 予約投稿の即時送信", okLabel: "今すぐ送信", danger: false }))) return;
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
  if (!(await showConfirmDialog("この記憶メモを削除しますか？", { title: "🗑️ 記憶メモ削除", okLabel: "削除する" }))) return;
  const prev = (state.ai?.memories || []).find((m) => m.channelId === channelId && m.id === id);
  await api("/api/memories/" + encodeURIComponent(channelId) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
  if (prev?.text) {
    showToast("🗑️ 記憶メモを削除しました", "ok", {
      onUndo: async () => {
        await api("/api/memories", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelId: prev.channelId, text: prev.text }),
        });
        await refreshAll();
        showToast("↩️ 記憶メモを元に戻しました", "ok");
      },
    });
  }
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
  if (!(await showConfirmDialog("この名言を削除しますか？", { title: "🗑️ 名言削除", okLabel: "削除する" }))) return;
  await api("/api/quotes/" + encodeURIComponent(scopeId) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function runManualBackup() {
  const res = await api("/api/ops/backup", { method: "POST" });
  alert("バックアップを作成しました: " + res.fileName + " (" + res.sizeKb + " KB)");
  await refreshAll();
}

async function restoreBackup(fileName) {
  if (!(await showConfirmDialog("バックアップ「" + fileName + "」から復元しますか？\\n（現在の状態は自動で事前退避されます）", { title: "♻️ バックアップ復元", okLabel: "復元する" }))) return;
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
  if (!clear && !(await showConfirmDialog("全エラー履歴サマリーの集計を現在時刻からリセットしますか？\\n（ログファイル本体は削除されません）", { title: "🧹 エラー集計リセット", okLabel: "リセット" }))) return;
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
  if (!(await showConfirmDialog("ダッシュボード操作監査ログをすべてクリアしますか？", { title: "🗑️ 監査ログクリア", okLabel: "すべてクリア" }))) return;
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
`;
