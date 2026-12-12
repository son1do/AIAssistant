export const DASHBOARD_SCRIPT_ACTIONS_GUILD = `async function toggleGuildGuard(guildId, nextEnabled) {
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
  if (!(await showConfirmDialog("全 " + guilds.length + " サーバーの " + label + " を一括 " + (enabled ? "ON" : "OFF") + " にしますか？", { title: "🛡️ 一括設定変更", okLabel: "一括適用", danger: !enabled }))) return;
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
  if (!guildId || !(await showConfirmDialog("Lv." + level + " のロール報酬を削除しますか？", { title: "🗑️ ロール報酬の削除", okLabel: "削除する" }))) return;
  const prev = (state.community?.rankConfig?.roleRewards || []).find((r) => Number(r.level) === Number(level));
  await api("/api/community/rank-rewards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, action: "remove", level }),
  });
  await refreshAll();
  if (prev?.roleId) {
    showToast("🗑️ Lv." + level + " のロール報酬を削除しました", "ok", {
      onUndo: async () => {
        await api("/api/community/rank-rewards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId, action: "upsert", level, roleId: prev.roleId }),
        });
        await refreshAll();
        showToast("↩️ Lv." + level + " のロール報酬を元に戻しました", "ok");
      },
    });
  }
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
  if (!(await showConfirmDialog("このイベントを削除しますか？", { title: "🗑️ イベント削除", okLabel: "削除する" }))) return;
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
  if (!(await showConfirmDialog("この日程調整投票を削除しますか？", { title: "🗑️ 日程調整削除", okLabel: "削除する" }))) return;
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
  const next = await showPromptDialog("お祝いメッセージに反映するメモを入力（空欄で削除）:", currentNote || "", {
    title: "✏️ 誕生日メモ編集",
    placeholder: "例: ラーメン好き / 今年から社会人",
    okLabel: "保存する",
  });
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

async function updateBirthdayChannelDirect(guildId) {
  const chEl = document.getElementById("bdc-row-ch-" + guildId);
  const channelId = chEl?.value?.trim() || "";
  if (!channelId) {
    alert("変更先の投稿チャンネルを選択してください");
    return;
  }
  await api("/api/guild-admin/birthday-config/channel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, channelId }),
  });
  await refreshAll();
}

async function disableBirthdayConfigForGuild(guildId) {
  await api("/api/guild-admin/birthday-config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, enabled: false }),
  });
  await refreshAll();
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

async function fetchUnifiedCalendarMonth(month) {
  try {
    const qs = "month=" + encodeURIComponent(month) +
      (globalGuildFilter ? "&guildId=" + encodeURIComponent(globalGuildFilter) : "");
    unifiedCalData = await api("/api/guild-admin/unified-calendar?" + qs);
    unifiedCalMonth = unifiedCalData.month || month;
    render();
  } catch (err) {
    alert("カレンダー取得エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function changeUnifiedCalMonth(delta) {
  if (delta === 0) {
    const nowM = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 7);
    unifiedCalSelectedDate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await fetchUnifiedCalendarMonth(nowM);
    return;
  }
  const parts = unifiedCalMonth.split("-");
  const y = Number(parts[0]) || new Date().getFullYear();
  const m = (Number(parts[1]) || (new Date().getMonth() + 1)) - 1 + delta;
  const d = new Date(y, m, 1);
  const nextMonth = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  unifiedCalSelectedDate = nextMonth + "-01";
  await fetchUnifiedCalendarMonth(nextMonth);
}

async function jumpUnifiedCalMonth(monthStr) {
  if (!/^\\d{4}-(0[1-9]|1[0-2])$/.test(String(monthStr || "").trim())) return;
  unifiedCalSelectedDate = monthStr + "-01";
  await fetchUnifiedCalendarMonth(monthStr);
}

function selectUnifiedCalDate(isoDate) {
  unifiedCalSelectedDate = isoDate;
  render();
}

function setUnifiedCalFilter(filter) {
  unifiedCalFilter = filter;
  render();
}

async function quickAddCalEvent(isoDate) {
  const channelId = document.getElementById("ucal-ev-ch")?.value?.trim() || "";
  const title = document.getElementById("ucal-ev-title")?.value?.trim() || "";
  const time = document.getElementById("ucal-ev-time")?.value?.trim() || "21:00";
  if (!channelId || !title) { alert("通知チャンネルとイベント名を入力してください"); return; }
  const eventAt = new Date(isoDate + "T" + time + ":00+09:00").getTime();
  const chMeta = (state.overview?.textChannels || []).find((c) => c.id === channelId);
  const guildId = chMeta?.guildId || globalGuildFilter || state.guildadmin?.guilds?.[0]?.guildId || "";
  try {
    await api("/api/guild-admin/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, channelId, title, eventAt }),
    });
    showToast("📅 イベントを登録しました", "ok");
    await refreshAll();
    await fetchUnifiedCalendarMonth(unifiedCalMonth);
  } catch (err) {
    alert("イベント登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function quickAddCalCountdown(isoDate) {
  const channelId = document.getElementById("ucal-cd-ch")?.value?.trim() || "";
  const title = document.getElementById("ucal-cd-title")?.value?.trim() || "";
  if (!channelId || !title) { alert("通知チャンネルとタイトルを入力してください"); return; }
  try {
    await api("/api/guild-admin/countdowns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId, title, targetDate: isoDate, mode: "milestones", hour: 8 }),
    });
    showToast("⏳ カウントダウンを登録しました", "ok");
    await refreshAll();
    await fetchUnifiedCalendarMonth(unifiedCalMonth);
  } catch (err) {
    alert("カウントダウン登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function quickAddCalBirthday(isoDate) {
  const guildId = document.getElementById("ucal-bd-guild")?.value?.trim() || globalGuildFilter || state.guildadmin?.guilds?.[0]?.guildId || "";
  const userName = document.getElementById("ucal-bd-name")?.value?.trim() || "";
  if (!guildId || !userName) { alert("サーバーと名前を入力してください"); return; }
  const parts = isoDate.split("-");
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  try {
    await api("/api/guild-admin/birthdays", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, userName, month, day, repeat: "yearly" }),
    });
    showToast("🎂 誕生日を登録しました", "ok");
    await refreshAll();
    await fetchUnifiedCalendarMonth(unifiedCalMonth);
  } catch (err) {
    alert("誕生日登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function issueCalendarIcsLink() {
  const guildId =
    document.getElementById("ucal-ics-guild")?.value?.trim() ||
    globalGuildFilter ||
    state.guildadmin?.guilds?.[0]?.guildId ||
    "";
  if (!guildId) { alert("対象サーバーを選択してください"); return; }
  try {
    const res = await api("/api/guild-admin/unified-calendar/ics-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId }),
    });
    const fullUrl = res?.icsUrl || (res?.icsPath ? location.origin + res.icsPath : "");
    if (fullUrl) {
      await copyText(fullUrl).catch(() => {});
    }
    showToast("📆 .ics 購読 URL を発行しました", "ok");
    await refreshAll();
  } catch (err) {
    alert(".ics 購読 URL の発行に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function copyCalendarIcsLink() {
  const inp = document.getElementById("ucal-ics-url");
  const val = String(inp?.value || "").trim();
  if (!val) { alert("コピー対象の URL がありません"); return; }
  await copyText(val);
  showToast("📋 .ics 購読 URL をコピーしました", "ok");
}

async function revokeCalendarIcsLink() {
  const guildId =
    document.getElementById("ucal-ics-guild")?.value?.trim() ||
    globalGuildFilter ||
    state.guildadmin?.guilds?.[0]?.guildId ||
    "";
  if (!guildId) return;
  const ok = await showConfirmDialog("このサーバーの .ics カレンダー購読リンクを停止しますか？（既存の外部カレンダー同期は止まります）", {
    title: "🚫 .ics 購読リンク停止",
    okLabel: "停止する",
  });
  if (!ok) return;
  try {
    await api("/api/guild-admin/unified-calendar/ics-token/" + encodeURIComponent(guildId), {
      method: "DELETE",
    });
    showToast("🚫 .ics 購読リンクを停止しました", "ok");
    await refreshAll();
  } catch (err) {
    alert(".ics 購読リンクの停止に失敗しました: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleGuildCommandDirect(guildId, commandName, enabled) {
  try {
    const res = await api("/api/guild-admin/commands/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, commandName, enabled }),
    });
    showToast(
      (enabled ? "✅ /" : "🚫 /") + commandName + (enabled ? " を ON にしました" : " を OFF にしました") + (res.synced ? "（Discord同期済）" : ""),
      "ok",
    );
    await refreshAll();
  } catch (err) {
    alert("コマンド切替エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function toggleGuildCommandCategoryDirect(guildId, categoryId, enabled) {
  try {
    const res = await api("/api/guild-admin/commands/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, categoryId, enabled }),
    });
    showToast(
      (enabled ? "✅ カテゴリ一括 ON" : "🚫 カテゴリ一括 OFF") + (res.synced ? "（Discord同期済）" : ""),
      "ok",
    );
    await refreshAll();
  } catch (err) {
    alert("カテゴリ一括切替エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerMusicSearchCandidates() {
  const input = document.getElementById("vcm-music-query");
  const query = input?.value?.trim() || "";
  if (!query) { showToast("検索キーワードを入力してください", "err"); return; }
  vcMusicSearching = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, limit: 5 }),
    });
    vcMusicSearchResults = Array.isArray(res.candidates) ? res.candidates : [];
    if (vcMusicSearchResults.length === 0) {
      showToast("一致する候補が見つかりませんでした", "warn");
    } else {
      showToast("🔍 " + vcMusicSearchResults.length + "件の候補を取得しました", "ok");
    }
  } catch (err) {
    showToast("検索エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicSearching = false;
    render();
  }
}

async function vcMixerImportYtPlaylist(guildId, mode) {
  const urlEl = document.getElementById("vcm-ytpl-url");
  const nameEl = document.getElementById("vcm-ytpl-name");
  const plUrl = urlEl?.value?.trim() || "";
  const name = nameEl?.value?.trim() || "";
  if (!plUrl) { showToast("YouTube 再生リスト URL を入力してください", "err"); return; }
  vcMusicImportingPl = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/import-playlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, url: plUrl, mode: mode || "save", name: name || undefined }),
    });
    if (urlEl) urlEl.value = "";
    if (nameEl) nameEl.value = "";
    if (res.mode === "queue") {
      showToast("🎵 再生リストから " + (res.added || 0) + " 曲をキューへ投入しました", "ok");
    } else {
      showToast("💾 再生リスト（" + (res.count || 0) + "曲）を保存しました", "ok");
    }
    await refreshAll();
  } catch (err) {
    showToast("再生リスト取込エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicImportingPl = false;
    render();
  }
}

async function vcMixerUploadAudioFile(guildId, file) {
  if (!file) return;
  if (file.size > 16 * 1024 * 1024) {
    showToast("音声ファイルは 16MB 以下にしてください", "err");
    return;
  }
  vcMusicUploading = true;
  render();
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("ファイルの読み込みに失敗しました"));
      reader.readAsDataURL(file);
    });
    const res = await api("/api/guild-admin/vc-mixer/music/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, fileName: file.name, dataBase64: dataUrl }),
    });
    showToast(res.startedImmediately ? "🎵 「" + file.name + "」の再生を開始しました" : "🎵 「" + file.name + "」をキュー #" + res.position + " に追加しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("音声アップロード再生エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicUploading = false;
    render();
  }
}

async function vcMixerToggleCurrentFavorite(guildId) {
  const g = (state.guildadmin?.vcMixer?.guilds || []).find((x) => x.guildId === guildId);
  const cur = g?.music?.current;
  if (!cur) return;
  await vcMixerToggleFavorite(guildId, {
    title: cur.title,
    artist: cur.artist,
    query: cur.url || (cur.artist ? cur.artist + " " + cur.title : cur.title),
    url: cur.url,
    durationSec: cur.durationSec,
  });
}

async function vcMixerToggleFavorite(guildId, payload) {
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/favorite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, ...(payload || {}) }),
    });
    showToast(res.entry?.favorite ? "⭐ お気に入りに登録しました" : "☆ お気に入りを解除しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("お気に入り更新エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

function vcMixerAiDjPreset(mood) {
  vcMusicAiDjMood = String(mood || "");
  const input = document.getElementById("vcm-aidj-mood");
  if (input) {
    input.value = vcMusicAiDjMood;
    input.focus();
  }
}

async function vcMixerAiDjQuickLaunch(guildId, label, mood) {
  if (vcMusicAiDjLoading) return;
  vcMusicAiDjMood = String(mood || "");
  const input = document.getElementById("vcm-aidj-mood");
  if (input) input.value = vcMusicAiDjMood;
  showToast("🚀 " + label + " を1クリック起動中...", "ok");
  await vcMixerAiDjRun(guildId, "enqueue", false);
}

async function vcMixerAiDjRun(guildId, mode, usePreviewTracks) {
  if (vcMusicAiDjLoading) return;
  const input = document.getElementById("vcm-aidj-mood");
  const countEl = document.getElementById("vcm-aidj-count");
  const mood = String(input?.value ?? vcMusicAiDjMood ?? "").trim();
  const count = Number(countEl?.value || 5);
  const tracksPayload = usePreviewTracks && Array.isArray(vcMusicAiDjTracks) && vcMusicAiDjTracks.length > 0
    ? vcMusicAiDjTracks
    : undefined;
  if (!tracksPayload && !mood) {
    showToast("ムード・テーマを入力してください（例: 深夜の作業向け）", "err");
    return;
  }
  vcMusicAiDjMood = mood;
  vcMusicAiDjLoading = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/ai-dj", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        guildId,
        mood,
        count,
        mode: mode || "enqueue",
        tracks: tracksPayload,
      }),
    });
    if (Array.isArray(res.tracks)) {
      vcMusicAiDjTracks = res.tracks;
    }
    if (mode === "preview") {
      showToast("🤖 Gemini が " + vcMusicAiDjTracks.length + " 曲を選曲しました", "ok");
    } else if (mode === "save_playlist") {
      showToast("💾 AI選曲プレイリスト「" + (res.playlist?.name || mood) + "」を保存しました", "ok");
      await refreshAll();
    } else {
      const failText = res.failed > 0 ? "（取得失敗 " + res.failed + "曲）" : "";
      showToast("🤖 AI選曲 " + (res.added || 0) + " 曲をキューへ一括投入しました" + failText, "ok");
      await refreshAll();
    }
  } catch (err) {
    showToast("AI オート DJ エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicAiDjLoading = false;
    render();
  }
}

async function vcMixerFetchTrackLyrics(guildId, force) {
  if (vcMusicLyricsLoading) return;
  vcMusicLyricsLoading = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/lyrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, force: Boolean(force) }),
    });
    vcMusicLyricsData = res;
    if (res.found) {
      showToast("📝 歌詞を取得しました", "ok");
    } else {
      showToast("LRCLIB で歌詞が見つかりませんでした（外部検索リンクを表示します）", "warn");
    }
  } catch (err) {
    showToast("歌詞取得エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicLyricsLoading = false;
    render();
  }
}

async function vcMixerFetchTrackTrivia(guildId, force) {
  if (vcMusicTriviaLoading) return;
  vcMusicTriviaLoading = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/trivia", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, force: Boolean(force) }),
    });
    vcMusicTriviaData = res;
    showToast(res.cached ? "📖 解説カードを表示しました" : "📖 Gemini が曲のミニ解説カードを作成しました", "ok");
  } catch (err) {
    showToast("解説カード取得エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicTriviaLoading = false;
    render();
  }
}

function vcMixerToggleUpNext(guildId) {
  vcMusicUpNextEnabled = !vcMusicUpNextEnabled;
  try {
    localStorage.setItem("vcm-upnext-enabled", vcMusicUpNextEnabled ? "1" : "0");
  } catch {}
  vcMusicUpNextRequestedKey = "";
  if (!vcMusicUpNextEnabled) {
    vcMusicUpNextLoading = false;
    showToast("✨ AI 次の1曲おすすめを OFF にしました", "ok");
    render();
    return;
  }
  showToast("✨ AI 次の1曲おすすめを ON にしました", "ok");
  render();
}

async function vcMixerFetchUpNext(guildId, force) {
  if (!vcMusicUpNextEnabled || vcMusicUpNextLoading) return;
  vcMusicUpNextLoading = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/up-next", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, force: Boolean(force) }),
    });
    vcMusicUpNextData = res;
    vcMusicUpNextRequestedKey = res.trackKey || vcMusicUpNextRequestedKey;
    if (force) {
      showToast("✨ 次の1曲おすすめを更新しました", "ok");
    }
  } catch (err) {
    showToast("おすすめ選曲エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicUpNextLoading = false;
    render();
  }
}

async function vcMixerMusicPlayQuery(guildId, rawQuery, displayLabel) {
  const query = String(rawQuery || "").trim();
  if (!query || vcMusicAdding) return;
  const label = String(displayLabel || query).slice(0, 60);
  vcMusicAdding = true;
  vcMusicAddingLabel = label;
  showToast("⏳ 曲を取得・デコード中: " + label, "ok");
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/play", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, query }),
    });
    showToast(res.startedImmediately ? "🎵 再生を開始しました" : "🎵 キュー #" + res.position + " に追加しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("音楽再生エラー: " + (err instanceof Error ? err.message : String(err)));
  } finally {
    vcMusicAdding = false;
    vcMusicAddingLabel = "";
    render();
  }
}

async function vcMixerMusicPlay(guildId) {
  if (vcMusicAdding) return;
  const input = document.getElementById("vcm-music-query");
  const query = input?.value?.trim() || "";
  if (!query) { alert("曲名または URL を入力してください"); return; }
  vcMusicAdding = true;
  vcMusicAddingLabel = query.slice(0, 60);
  showToast("⏳ 曲を取得・デコード中: " + vcMusicAddingLabel, "ok");
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/play", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, query }),
    });
    const curInput = document.getElementById("vcm-music-query");
    if (curInput) curInput.value = "";
    showToast(res.startedImmediately ? "🎵 再生を開始しました" : "🎵 キュー #" + res.position + " に追加しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("音楽再生エラー: " + (err instanceof Error ? err.message : String(err)));
  } finally {
    vcMusicAdding = false;
    vcMusicAddingLabel = "";
    render();
  }
}

const vcMixerPrevVolumeByGuild = {};

async function vcMixerToggleMute(guildId) {
  const sliderEl = document.getElementById("vcm-music-vol");
  const guilds = state.guildadmin?.vcMixer?.guilds || [];
  const g = guilds.find((x) => x.guildId === guildId);
  const vol = sliderEl
    ? Number(sliderEl.value)
    : Number(g?.music?.volumePct ?? 40);
  let nextVol = 0;
  if (vol > 0) {
    vcMixerPrevVolumeByGuild[guildId] = vol;
    nextVol = 0;
  } else {
    const saved = Number(vcMixerPrevVolumeByGuild[guildId] || 40);
    nextVol = saved > 0 ? saved : 40;
  }
  await vcMixerMusicControl(guildId, "volume", { volumePct: nextVol });
}

async function vcMixerMusicControl(guildId, action, extra) {
  try {
    await api("/api/guild-admin/vc-mixer/music/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action, ...(extra || {}) }),
    });
    showToast("🎵 音楽プレイヤーを更新しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("音楽操作エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerSavePlaylist(guildId) {
  const nameEl = document.getElementById("vcm-pl-name");
  const qEl = document.getElementById("vcm-pl-queries");
  const name = nameEl?.value?.trim() || "";
  const queries = qEl?.value?.trim() || "";
  if (!name || !queries) { alert("プレイリスト名と曲リストを入力してください"); return; }
  try {
    await api("/api/guild-admin/vc-mixer/music/playlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, name, queries }),
    });
    if (nameEl) nameEl.value = "";
    if (qEl) qEl.value = "";
    showToast("💾 プレイリストを保存しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("プレイリスト保存エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerDeletePlaylist(id) {
  try {
    await api("/api/guild-admin/vc-mixer/music/playlists/" + encodeURIComponent(id), {
      method: "DELETE",
    });
    showToast("🗑️ プレイリストを削除しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("プレイリスト削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function copyTextToClipboardSafe(text) {
  const value = String(text ?? "");
  if (!value) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {}
  }
  if (typeof document !== "undefined" && typeof document.createElement === "function" && document.body) {
    try {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      if (typeof ta.setSelectionRange === "function") {
        ta.setSelectionRange(0, value.length);
      }
      const ok = typeof document.execCommand === "function" && document.execCommand("copy");
      document.body.removeChild(ta);
      return Boolean(ok);
    } catch {}
  }
  return false;
}

async function vcMixerIssueDjShareLink(guildId) {
  vcMusicShareLoading = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/share-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId }),
    });
    const fallbackOrigin = (
      state.ops?.remoteAccess?.tailscaleHttpsUrl || location.origin
    ).replace(/\\/+$/, "");
    const fullUrl = res.shareUrl || (fallbackOrigin + res.path);
    vcMusicShareUrlByGuild[guildId] = fullUrl;
    const copied = await copyTextToClipboardSafe(fullUrl);
    showToast(
      copied
        ? "🔗 共有リンクを発行し、クリップボードにコピーしました"
        : "🔗 共有リンクを発行しました（URL欄からコピーしてください）",
      "ok",
    );
    await refreshAll();
  } catch (err) {
    showToast("共有リンク発行失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  } finally {
    vcMusicShareLoading = false;
    render();
  }
}

async function vcMixerCopyDjShareLink(guildId) {
  const guilds = state.guildadmin?.vcMixer?.guilds || [];
  const mg = guilds.find((g) => g.guildId === guildId);
  const url =
    vcMusicShareUrlByGuild[guildId] ||
    mg?.djShare?.shareUrl ||
    (mg?.djShare?.sharePath ? location.origin + mg.djShare.sharePath : "");
  if (!url) return;
  const copied = await copyTextToClipboardSafe(url);
  if (copied) {
    showToast("📋 共有リンクをコピーしました", "ok");
  } else {
    showToast("コピーに失敗しました。URL欄から手動コピーしてください", "warn");
  }
}

async function vcMixerRevokeDjShareLink(guildId) {
  const ok = await showConfirmDialog(
    "このサーバーの Web DJ ブース共有リンクを無効化しますか？\\n現在リンクを開いているメンバーは操作できなくなります。",
    { title: "🚫 共有リンクを停止", okLabel: "無効化する", danger: true },
  );
  if (!ok) return;
  try {
    await api("/api/guild-admin/vc-mixer/music/share-token/" + encodeURIComponent(guildId), {
      method: "DELETE",
    });
    delete vcMusicShareUrlByGuild[guildId];
    showToast("🚫 共有リンクを無効化しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("無効化失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function vcMixerLoadPlaylist(guildId, playlistId) {
  if (vcMusicAdding) return;
  vcMusicAdding = true;
  vcMusicAddingLabel = "プレイリスト一括投入";
  showToast("⏳ プレイリストの曲を順番に取得・キュー追加中...", "ok");
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/music/playlists/load", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, playlistId }),
    });
    showToast("▶️ 「" + (res.playlistName || "プレイリスト") + "」から " + (res.added || 0) + " 曲をキューへ投入しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("プレイリスト読込エラー: " + (err instanceof Error ? err.message : String(err)));
  } finally {
    vcMusicAdding = false;
    vcMusicAddingLabel = "";
    render();
  }
}

async function vcMixerPlaySfx(guildId, sfxId) {
  try {
    await api("/api/guild-admin/vc-mixer/sfx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, sfxId }),
    });
    showToast("🔊 効果音を VC へ送信しました", "ok");
  } catch (err) {
    alert("効果音再生エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerAmbient(guildId, action, presetId, volumePct) {
  try {
    const vol = volumePct != null ? volumePct : Number(document.getElementById("vcm-amb-vol")?.value || 30);
    await api("/api/guild-admin/vc-mixer/ambient", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action, presetId: presetId || undefined, volumePct: vol }),
    });
    showToast(action === "stop" ? "⏹️ 環境音を停止しました" : "🎧 環境音を更新しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("環境音操作エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerSpeakTts(guildId) {
  const input = document.getElementById("vcm-tts-text");
  const text = input?.value?.trim() || "";
  if (!text) return;
  try {
    await api("/api/guild-admin/vc-mixer/tts-speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, text }),
    });
    if (input) input.value = "";
    showToast("🗣️ 読み上げキューへ送信しました", "ok");
  } catch (err) {
    alert("読み上げ送信エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerControl(guildId, action) {
  try {
    await api("/api/guild-admin/vc-mixer/vc-control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action }),
    });
    showToast(action === "leave" ? "👋 VC から切断しました" : "⏭️ 再生をスキップしました", "ok");
    await refreshAll();
  } catch (err) {
    alert("VC 操作エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerJoinVc(guildId, selectId) {
  const sel = document.getElementById(selectId || "vcm-vc-select");
  const channelId = String(sel?.value || vcMixerSelectedVcId || "").trim();
  if (!channelId) {
    alert("接続先のボイスチャンネルを選択してください。");
    return;
  }
  vcMixerSelectedVcId = channelId;
  vcMixerJoiningVc = true;
  render();
  try {
    const res = await api("/api/guild-admin/vc-mixer/vc-control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action: "join", channelId }),
    });
    showToast("🔊 VC「" + (res?.voiceChannelName || channelId) + "」に接続しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("VC 接続エラー: " + (err instanceof Error ? err.message : String(err)));
  } finally {
    vcMixerJoiningVc = false;
    render();
  }
}

async function vcMixerPomodoro(guildId, action) {
  try {
    await api("/api/guild-admin/vc-mixer/pomodoro", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action }),
    });
    showToast("🍅 ポモドーロを更新しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("ポモドーロ操作エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerAddDict(guildId) {
  const wEl = document.getElementById("vcm-dict-word");
  const rEl = document.getElementById("vcm-dict-read");
  const word = wEl?.value?.trim() || "";
  const reading = rEl?.value?.trim() || "";
  if (!word || !reading) { alert("単語と読み方を入力してください"); return; }
  try {
    await api("/api/guild-admin/vc-mixer/tts-dict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action: "add", word, reading }),
    });
    if (wEl) wEl.value = "";
    if (rEl) rEl.value = "";
    showToast("📖 辞書へ登録しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("辞書登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerRemoveDict(guildId, word) {
  try {
    await api("/api/guild-admin/vc-mixer/tts-dict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action: "remove", word }),
    });
    showToast("🗑️ 辞書から削除しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("辞書削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function vcMixerImportDictCsv(guildId) {
  const el = document.getElementById("vcm-dict-csv");
  const csv = el?.value?.trim() || "";
  if (!csv) { alert("インポートする CSV を入力してください"); return; }
  try {
    const res = await api("/api/guild-admin/vc-mixer/tts-dict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, action: "import_csv", csv }),
    });
    if (el) el.value = "";
    showToast("📥 " + (res.imported || 0) + " 件の辞書を一括インポートしました", "ok");
    await refreshAll();
  } catch (err) {
    alert("CSV インポートエラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function vcMixerExportDictCsv(guildId) {
  const g = (state.guildadmin?.vcMixer?.guilds || []).find((x) => x.guildId === guildId);
  const dict = (g && g.ttsConfig && g.ttsConfig.dictionary) || {};
  const lines = ["word,reading", ...Object.entries(dict).map(([w, r]) => '"' + String(w).replace(/"/g, '""') + '","' + String(r).replace(/"/g, '""') + '"')];
  const blob = new Blob([lines.join("\\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "tts-dict-" + guildId + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function vcMixerToggleJingle(guildId, userId, enabled) {
  try {
    await api("/api/guild-admin/vc-mixer/jingle-toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, userId, enabled }),
    });
    showToast(enabled ? "🎵 入室ジングルを有効化しました" : "🔇 入室ジングルを無効化しました", "ok");
    await refreshAll();
  } catch (err) {
    alert("ジングル切替エラー: " + (err instanceof Error ? err.message : String(err)));
  }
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

async function downloadRecapNewspaperPng() {
  const guildId = document.getElementById("rc-guild")?.value?.trim() || recapPreview?.guildId || state.guildadmin?.guilds?.[0]?.guildId || "";
  const monthKey = document.getElementById("rc-month")?.value?.trim() || recapPreviewMonth;
  const customEditorial = document.getElementById("rc-editorial")?.value?.trim() || recapCustomEditorial.trim();
  if (!guildId) { alert("サーバーを選択してください"); return; }

  const qs = "guildId=" + encodeURIComponent(guildId) +
    "&month=" + encodeURIComponent(monthKey) +
    (customEditorial ? "&editorial=" + encodeURIComponent(customEditorial) : "");
  const filename = "recap-" + monthKey + ".png";

  try {
    const svgRes = await fetch("/api/guild-admin/recap/newspaper.svg?" + qs, {
      credentials: "same-origin",
    });
    if (!svgRes.ok) throw new Error("SVG取得失敗 (" + svgRes.status + ")");
    const svgText = await svgRes.text();
    const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("SVG描画エラー"));
        el.src = svgUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 1520;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");
      ctx.fillStyle = "#FAF6EC";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!pngBlob) throw new Error("PNG生成エラー");
      const dlUrl = URL.createObjectURL(pngBlob);
      const a = document.createElement("a");
      a.href = dlUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
      showToast("🖼️ 月間ハイライト新聞 PNG を保存しました", "ok");
      return;
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  } catch {
    // Canvas 変換失敗時はサーバー側 PNG 書き出しへフォールバック
    const a = document.createElement("a");
    a.href = "/api/guild-admin/recap/newspaper.png?" + qs;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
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
  if (!(await showConfirmDialog(monthKey + " の月間ハイライト新聞を指定チャンネルへ即時発行しますか？", { title: "📰 月間新聞の発行", okLabel: "発行する", danger: false }))) return;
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
  if (!(await showConfirmDialog("この電車遅延アラートを削除しますか？", { title: "🗑️ 電車遅延アラート削除", okLabel: "削除する" }))) return;
  const prev = (state.guildadmin?.trainAlerts || []).find((t) => t.id === id);
  await api("/api/guild-admin/train-alerts/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
  if (prev) {
    showToast("🗑️ 「" + prev.lineName + "」の遅延アラートを削除しました", "ok", {
      onUndo: async () => {
        await api("/api/guild-admin/train-alerts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: prev.channelId,
            lineName: prev.lineName,
            commuteOnly: Boolean(prev.commuteOnly),
            mentionRoleId: prev.mentionRoleId || null,
          }),
        });
        await refreshAll();
        showToast("↩️ 電車遅延アラートを元に戻しました", "ok");
      },
    });
  }
}

async function removeBirthdayDirect(guildId, userId) {
  if (!(await showConfirmDialog("この誕生日登録を削除しますか？", { title: "🗑️ 誕生日登録の削除", okLabel: "削除する" }))) return;
  const prev = (state.guildadmin?.birthdays || []).find((b) => b.guildId === guildId && b.userId === userId);
  await api("/api/guild-admin/birthdays/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(userId), { method: "DELETE" });
  await refreshAll();
  if (prev) {
    showToast("🗑️ " + (prev.userName || prev.userId) + " の誕生日を削除しました", "ok", {
      onUndo: async () => {
        await api("/api/guild-admin/birthdays", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: prev.guildId,
            userId: prev.userId,
            userName: prev.userName || "",
            month: prev.month,
            day: prev.day,
            repeat: prev.repeat === "once" ? "once" : "yearly",
            note: prev.note || "",
          }),
        });
        await refreshAll();
        showToast("↩️ 誕生日登録を元に戻しました", "ok");
      },
    });
  }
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
    if (!(await showConfirmDialog("「" + srcLabel + "」の設定をサーバーへインポート（上書き・追加）しますか？", { title: "📤 サーバー設定インポート", okLabel: "インポートする" }))) {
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
  if (!(await showConfirmDialog("このカウントダウンを削除しますか？", { title: "🗑️ カウントダウン削除", okLabel: "削除する" }))) return;
  const prev = (state.guildadmin?.countdowns || []).find((c) => c.id === id);
  await api("/api/guild-admin/countdowns/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
  if (prev) {
    showToast("🗑️ カウントダウン「" + prev.title + "」を削除しました", "ok", {
      onUndo: async () => {
        await api("/api/guild-admin/countdowns", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channelId: prev.channelId,
            title: prev.title,
            targetDate: prev.targetDate,
            mode: prev.notifyMode || "milestones",
            hour: prev.hour ?? 8,
          }),
        });
        await refreshAll();
        showToast("↩️ カウントダウンを元に戻しました", "ok");
      },
    });
  }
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

async function closeRecruitDirect(id) {
  await api("/api/guild-admin/recruits/" + encodeURIComponent(id) + "/close", { method: "POST" });
  await refreshAll();
}

async function removeRecruitDirect(id) {
  if (!(await showConfirmDialog("この募集データを削除しますか？", { title: "🗑️ 募集データ削除", okLabel: "削除する" }))) return;
  await api("/api/guild-admin/recruits/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function dismissQaDirect(id) {
  await api("/api/guild-admin/qa/" + encodeURIComponent(id) + "/dismiss", { method: "POST" });
  await refreshAll();
}

async function removeQaDirect(id) {
  if (!(await showConfirmDialog("このマシュマロデータを削除しますか？", { title: "🗑️ マシュマロ削除", okLabel: "削除する" }))) return;
  await api("/api/guild-admin/qa/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
}

async function addKeywordTriggerDirect() {
  const guildId = document.getElementById("trig-guild")?.value?.trim() || "";
  const keyword = document.getElementById("trig-kw")?.value?.trim() || "";
  const matchMode = document.getElementById("trig-match")?.value || "contains";
  const reaction = document.getElementById("trig-react")?.value?.trim() || "";
  const reply = document.getElementById("trig-reply")?.value?.trim() || "";
  const cooldownRaw = document.getElementById("trig-cd")?.value?.trim() || "";
  const cooldownSec = cooldownRaw !== "" ? Number(cooldownRaw) : 15;
  if (!guildId) { alert("対象サーバーを選択してください"); return; }
  if (!keyword) { alert("キーワードを入力してください"); return; }
  if (!reaction && !reply) { alert("絵文字リアクションか一言返信のどちらか1つ以上を入力してください"); return; }
  await api("/api/guild-admin/triggers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, keyword, matchMode, reaction, reply, cooldownSec }),
  });
  ["trig-kw", "trig-react", "trig-reply"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  await refreshAll();
}

async function toggleKeywordTriggerDirect(guildId, id) {
  await api("/api/guild-admin/triggers/toggle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildId, id }),
  });
  await refreshAll();
}

async function removeKeywordTriggerDirect(guildId, id) {
  if (!(await showConfirmDialog("このキーワードトリガーを削除しますか？", { title: "🗑️ トリガー削除", okLabel: "削除する" }))) return;
  const prev = (state.guildadmin?.keywordTriggers || []).find((t) => t.guildId === guildId && t.id === id);
  await api("/api/guild-admin/triggers/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(id), { method: "DELETE" });
  await refreshAll();
  if (prev) {
    showToast("🗑️ トリガー「" + prev.keyword + "」を削除しました", "ok", {
      onUndo: async () => {
        await api("/api/guild-admin/triggers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guildId: prev.guildId,
            keyword: prev.keyword,
            matchMode: prev.matchMode || "contains",
            reaction: prev.reaction || "",
            reply: prev.reply || "",
            cooldownSec: prev.cooldownSec ?? 15,
          }),
        });
        await refreshAll();
        showToast("↩️ キーワードトリガーを元に戻しました", "ok");
      },
    });
  }
}

let pendingLeaveGuild = null;

function openLeaveGuildModal(guildId, guildName) {
  if (!guildId) return;
  const label = guildName || guildId;
  pendingLeaveGuild = { guildId, guildName: label };
  const nameEl = document.getElementById("leave-guild-name");
  const idEl = document.getElementById("leave-guild-id");
  const confirmBtn = document.getElementById("leave-guild-confirm-btn");
  if (nameEl) nameEl.textContent = label;
  if (idEl) idEl.textContent = guildId;
  if (confirmBtn) {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "🚪 脱退する";
  }
  const backdrop = document.getElementById("leave-guild-backdrop");
  if (backdrop) {
    backdrop.classList.add("open");
    const cancelBtn = document.getElementById("leave-guild-cancel-btn");
    if (cancelBtn && typeof cancelBtn.focus === "function") {
      setTimeout(() => cancelBtn.focus(), 0);
    }
  }
}

function closeLeaveGuildModal() {
  pendingLeaveGuild = null;
  document.getElementById("leave-guild-backdrop")?.classList.remove("open");
}

async function confirmLeaveGuildFromModal() {
  if (!pendingLeaveGuild) return;
  const { guildId, guildName } = pendingLeaveGuild;
  const label = guildName || guildId;
  const confirmBtn = document.getElementById("leave-guild-confirm-btn");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.textContent = "脱退中...";
  }
  try {
    const res = await api("/api/guild-admin/leave-guild", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId }),
    });
    closeLeaveGuildModal();
    if (typeof showToast === "function") {
      showToast("🚪 サーバー「" + (res.guildName || label) + "」から脱退しました", "ok");
    }
    if (globalGuildFilter === guildId) {
      onGlobalGuildFilterChange("");
    }
    await refreshAll();
  } catch (e) {
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "🚪 脱退する";
    }
    if (typeof showToast === "function") {
      showToast("❌ 脱退に失敗しました: " + (e.message || e), "err");
    } else {
      alert("脱退に失敗しました: " + (e.message || e));
    }
  }
}

function leaveGuildFromDashboard(guildId, guildName) {
  openLeaveGuildModal(guildId, guildName);
}

function fillAutomationPreset(kind) {
  const nameEl = document.getElementById("ifttt-name");
  const trigEl = document.getElementById("ifttt-trig-type");
  const actEl = document.getElementById("ifttt-act-type");
  const cntEl = document.getElementById("ifttt-trig-cnt");
  const emoEl = document.getElementById("ifttt-trig-emoji");
  const timeEl = document.getElementById("ifttt-trig-time");
  const coinsEl = document.getElementById("ifttt-act-coins");
  const msgEl = document.getElementById("ifttt-act-msg");
  const thEl = document.getElementById("ifttt-act-thread");
  const cdEl = document.getElementById("ifttt-cd");
  if (kind === "role") {
    if (nameEl) nameEl.value = "特定ロール付与で歓迎告知";
    if (trigEl) trigEl.value = "role_added";
    if (actEl) actEl.value = "send_message";
    if (msgEl) msgEl.value = "🎉 {user} さんに **{role}** ロールが付与されました！ようこそ！";
    if (cdEl) cdEl.value = "30";
  } else if (kind === "vc") {
    if (nameEl) nameEl.value = "VC に 3 人集まったら募集告知";
    if (trigEl) trigEl.value = "vc_threshold";
    if (actEl) actEl.value = "send_message";
    if (cntEl) cntEl.value = "3";
    if (msgEl) msgEl.value = "🎙️ {channel} に **{count}人** 集まりました！よかったら通話に参加しませんか？";
    if (cdEl) cdEl.value = "300";
  } else if (kind === "image") {
    if (nameEl) nameEl.value = "画像投稿で自動スレッド作成";
    if (trigEl) trigEl.value = "image_posted";
    if (actEl) actEl.value = "create_thread";
    if (thEl) thEl.value = "🖼️ {userName} さんの作品 ({date})";
    if (msgEl) msgEl.value = "感想やコメントはこちらのスレッドへどうぞ！";
    if (cdEl) cdEl.value = "10";
  } else if (kind === "reaction") {
    if (nameEl) nameEl.value = "⭐リアクション3件で投稿者へコイン付与";
    if (trigEl) trigEl.value = "reaction_count";
    if (actEl) actEl.value = "grant_coins";
    if (cntEl) cntEl.value = "3";
    if (emoEl) emoEl.value = "⭐";
    if (coinsEl) coinsEl.value = "50";
    if (msgEl) msgEl.value = "🌟 {user} さんの投稿に ⭐ が {count}件 ついたため **+{coins} C** を付与しました！";
    if (cdEl) cdEl.value = "300";
  } else if (kind === "schedule") {
    if (nameEl) nameEl.value = "毎日朝9時のあいさつ定時告知";
    if (trigEl) trigEl.value = "schedule_time";
    if (actEl) actEl.value = "send_message";
    if (timeEl) timeEl.value = "09:00";
    if (msgEl) msgEl.value = "☀️ おはようございます！今日（{date}）もよい一日を！";
    if (cdEl) cdEl.value = "60";
  }
  showToast("🧩 テンプレートを入力しました。チャンネル／ロールを選んで「追加」を押してください", "ok");
}

async function addAutomationRuleDirect() {
  const guildId = (document.getElementById("ifttt-guild")?.value || "").trim();
  const name = (document.getElementById("ifttt-name")?.value || "").trim();
  const triggerType = (document.getElementById("ifttt-trig-type")?.value || "vc_threshold").trim();
  const actionType = (document.getElementById("ifttt-act-type")?.value || "send_message").trim();
  const triggerChannelId = (document.getElementById("ifttt-trig-ch")?.value || "").trim();
  const triggerRoleId = (document.getElementById("ifttt-trig-role")?.value || "").trim();
  const triggerCount = Number(document.getElementById("ifttt-trig-cnt")?.value || 3);
  const triggerKeyword = (document.getElementById("ifttt-trig-kw")?.value || "").trim();
  const triggerEmoji = (document.getElementById("ifttt-trig-emoji")?.value || "").trim();
  const triggerTimeJst = (document.getElementById("ifttt-trig-time")?.value || "").trim();
  const actionChannelId = (document.getElementById("ifttt-act-ch")?.value || "").trim();
  const actionRoleId = (document.getElementById("ifttt-act-role")?.value || "").trim();
  const actionCoins = Number(document.getElementById("ifttt-act-coins")?.value || 50);
  const actionMessage = (document.getElementById("ifttt-act-msg")?.value || "").trim();
  const actionThreadName = (document.getElementById("ifttt-act-thread")?.value || "").trim();
  const actionEmoji = (document.getElementById("ifttt-act-emoji")?.value || "").trim();
  const cooldownSec = Number(document.getElementById("ifttt-cd")?.value || 60);

  if (!guildId || !name) {
    showToast("サーバーとルール名を入力してください", "warn");
    return;
  }
  if (triggerType === "role_added" && !triggerRoleId) {
    showToast("ロール付与トリガーでは対象ロールを選択してください", "warn");
    return;
  }
  if (triggerType === "schedule_time" && !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(triggerTimeJst)) {
    showToast("定時実行では JST 時刻を HH:MM（例: 09:00）で入力してください", "warn");
    return;
  }
  if (actionType === "send_message" && !actionChannelId) {
    showToast("告知送信アクションでは告知先チャンネルを選択してください", "warn");
    return;
  }
  if (actionType === "remove_role" && !actionRoleId) {
    showToast("ロール剥奪アクションでは対象ロールを選択してください", "warn");
    return;
  }

  await api("/api/guild-admin/automation-rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guildId,
      name,
      triggerType,
      triggerChannelId,
      triggerRoleId,
      triggerCount,
      triggerKeyword,
      triggerEmoji,
      triggerTimeJst,
      actionType,
      actionChannelId,
      actionRoleId,
      actionCoins,
      actionMessage,
      actionThreadName,
      actionEmoji,
      cooldownSec,
    }),
  });
  showToast("🧩 自動化ルール「" + name + "」を追加しました", "ok");
  await refreshAll();
}

async function toggleAutomationRuleDirect(id, enabled) {
  await api("/api/guild-admin/automation-rules/toggle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, enabled }),
  });
  showToast(enabled ? "✅ 自動化ルールを有効にしました" : "⏸️ 自動化ルールを停止しました", "ok");
  await refreshAll();
}

async function removeAutomationRuleDirect(id, name) {
  const ok = await showConfirmDialog("自動化ルール「" + name + "」を削除しますか？", {
    title: "🗑️ 自動化ルールの削除",
    okLabel: "削除する",
  });
  if (!ok) return;
  const res = await api("/api/guild-admin/automation-rules/" + encodeURIComponent(id), {
    method: "DELETE",
  });
  const backup = res && res.removedRule ? res.removedRule : null;
  await refreshAll();
  showToast("🗑️ 自動化ルール「" + name + "」を削除しました", "ok", backup ? {
    onUndo: async () => {
      await api("/api/guild-admin/automation-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backup),
      });
      showToast("↩️ 自動化ルール「" + name + "」を復元しました", "ok");
      await refreshAll();
    },
  } : undefined);
}
`;
