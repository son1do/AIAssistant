export const DASHBOARD_SCRIPT_RENDER_MONITORS_TASKS = `function renderMonitors() {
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
  const top10ChartHtml = currentRanking.length === 0
    ? ""
    : '<div class="hbar-list">' + currentRanking.slice(0, 10).map((r, i) => {
        const wPct = Math.max(4, Math.round((r.count / maxRankCount) * 100));
        const tip = "#" + (i + 1) + " " + r.feature + "\\n" + r.count.toLocaleString() + "回 (" + r.sharePercent + "%) / 最終利用: " + r.lastUsedDate;
        return '<div class="hbar-row" data-tip="' + esc(tip) + '">' +
          '<div class="hbar-lbl">' + (i < 3 ? ["🥇", "🥈", "🥉"][i] + " " : "#" + (i + 1) + " ") + esc(r.feature) + '</div>' +
          '<div class="hbar-track"><div class="hbar-fill" style="width:' + wPct + '%"></div></div>' +
          '<div class="hbar-val">' + r.count.toLocaleString() + '</div>' +
        '</div>';
      }).join("") + '</div>';
  const classifyCmdCategory = (feat) => {
    const s = String(feat || "").toLowerCase();
    if (/ask|image|summarize|translate|trip|recipe|chat|memory|persona|model|thinking|url|search/.test(s)) return "🤖 AI・会話";
    if (/pet|coin|gacha|fortune|rank|leaderboard|birthday|quote|suggest|event|schedule|profile/.test(s)) return "🐾 コミュニティ";
    if (/ogiri|quiz|debate|akinator|battle|bluff|codenames|insider|intro|ito|justone|lovestory|nazo|ranking|rpg|survival|synchro|turing|turtle|wordwolf|anison|dice|appraise/.test(s)) return "🎮 ゲーム";
    if (/monitor|watch|weather|quake|price|github|rss|steam|train|yt/.test(s)) return "📡 監視・通知";
    if (/admin|mod|audit|automod|guard|mute|purge|welcome|verify|rolepanel|ticket|tempvc|sticky|remind|digest|recap|countdown|usage/.test(s)) return "🛡️ 管理・運用";
    return "📦 その他";
  };
  const catTotals = new Map();
  for (const r of currentRanking) {
    const cat = classifyCmdCategory(r.feature);
    catTotals.set(cat, (catTotals.get(cat) || 0) + Number(r.count || 0));
  }
  const cmdCatDonutHtml = typeof buildDonutChartSvg === "function" && catTotals.size > 0
    ? buildDonutChartSvg(
        [...catTotals.entries()].map(([label, value]) => ({ label, value })),
        {
          unit: "回",
          centerValue: currentRanking.reduce((s, r) => s + Number(r.count || 0), 0).toLocaleString(),
          centerLabel: "カテゴリ比",
        },
      )
    : "";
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
        cmdCatDonutHtml +
        top10ChartHtml +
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

function clearLiveTailDirect() {
  liveTailEvents = [];
  liveTailSeeded = true;
  render();
}

function renderLogs() {
  const l = state.logs;
  if (!liveTailSeeded && Array.isArray(state.overview?.recentActivities) && state.overview.recentActivities.length > 0) {
    liveTailEvents = [...state.overview.recentActivities].reverse();
    liveTailSeeded = true;
  }
  const ltKindMeta = {
    command: { label: "CMD", color: "#60a5fa", bg: "rgba(59,130,246,0.18)" },
    vc: { label: "VC", color: "#34d399", bg: "rgba(16,185,129,0.18)" },
    ifttt: { label: "IFTTT", color: "#c084fc", bg: "rgba(168,85,247,0.18)" },
    error: { label: "ERR", color: "#f87171", bg: "rgba(239,68,68,0.22)" },
    monitor: { label: "MON", color: "#fbbf24", bg: "rgba(245,158,11,0.18)" },
    context: { label: "CTX", color: "#38bdf8", bg: "rgba(14,165,233,0.18)" },
    button: { label: "BTN", color: "#94a3b8", bg: "rgba(148,163,184,0.18)" },
    modal: { label: "MDL", color: "#94a3b8", bg: "rgba(148,163,184,0.18)" },
    select: { label: "SEL", color: "#94a3b8", bg: "rgba(148,163,184,0.18)" },
    system: { label: "SYS", color: "#a3e635", bg: "rgba(132,204,22,0.18)" },
  };
  const ltq = (liveTailQuery || "").trim().toLowerCase();
  const filteredLt = liveTailEvents.filter((ev) => {
    if (liveTailKind === "ui") {
      if (!["button", "modal", "select", "context"].includes(ev.kind)) return false;
    } else if (liveTailKind !== "all" && ev.kind !== liveTailKind) {
      return false;
    }
    if (ltq) {
      const hay = (ev.kind + " " + (ev.guildName || "") + " " + (ev.channelName || "") + " " + (ev.userName || "") + " " + (ev.summary || "")).toLowerCase();
      if (!hay.includes(ltq)) return false;
    }
    return true;
  });
  const ltLinesHtml = filteredLt.length === 0
    ? '<div style="color:#64748b;padding:12px 4px">$ waiting for events... （コマンド実行・VC 入退出・IFTTT 発火・エラーが発生するとここにリアルタイム表示されます）</div>'
    : filteredLt.slice(-150).map((ev) => {
        const meta = ltKindMeta[ev.kind] || ltKindMeta.system;
        const d = new Date(Number(ev.ts || Date.now()));
        const hhmmss = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + ":" + String(d.getSeconds()).padStart(2, "0");
        const loc = ev.guildName ? "[" + ev.guildName + (ev.channelName ? "/#" + ev.channelName : "") + "]" : "";
        const usr = ev.userName ? " @" + ev.userName : "";
        const rowBg = ev.kind === "error" ? "background:rgba(239,68,68,0.12);border-left:2px solid #ef4444;padding-left:6px;" : "";
        return '<div style="padding:2px 4px;border-bottom:1px solid rgba(148,163,184,0.08);white-space:pre-wrap;word-break:break-word;' + rowBg + '">' +
          '<span style="color:#64748b;margin-right:6px">' + hhmmss + '</span>' +
          '<span style="display:inline-block;min-width:44px;text-align:center;border-radius:4px;padding:0 5px;margin-right:6px;font-weight:700;font-size:0.7rem;color:' + meta.color + ';background:' + meta.bg + '">' + meta.label + '</span>' +
          (loc ? '<span style="color:#94a3b8;margin-right:4px">' + esc(loc) + '</span>' : '') +
          (usr ? '<span style="color:#7dd3fc;margin-right:6px">' + esc(usr) + '</span>' : '') +
          '<span style="color:#e2e8f0">' + esc(ev.summary || "") + '</span>' +
        '</div>';
      }).join("");
  const liveTailCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div class="row" style="gap:8px;align-items:center">' +
          '<h2 style="margin:0">🖥️ リアルタイム「Live Tail」イベントストリーム</h2>' +
          '<span class="badge ' + (liveTailPaused ? 'warn' : 'ok') + '">' + (liveTailPaused ? '⏸️ 一時停止中' : '🟢 LIVE 受信中') + ' (' + filteredLt.length + '件)</span>' +
        '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="' + (liveTailPaused ? 'active' : '') + '" onclick="liveTailPaused=!liveTailPaused;render()">' + (liveTailPaused ? '▶️ 再開' : '⏸️ 一時停止') + '</button>' +
          '<button type="button" class="' + (liveTailAutoScroll ? 'active' : '') + '" onclick="liveTailAutoScroll=!liveTailAutoScroll;render()">⬇️ 自動追従: ' + (liveTailAutoScroll ? 'ON' : 'OFF') + '</button>' +
          '<button type="button" onclick="clearLiveTailDirect()">🧹 クリア</button>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:5px;flex-wrap:wrap">' +
        [
          ["all", "すべて"],
          ["command", "⚡ コマンド"],
          ["vc", "🎙️ VC入退出"],
          ["ifttt", "🧩 IFTTT"],
          ["error", "🚨 エラー"],
          ["monitor", "📡 監視"],
          ["ui", "🖱️ UI操作"],
        ].map(([k, lbl]) => '<button type="button" class="' + (liveTailKind === k ? 'active' : '') + '" style="padding:3px 9px;font-size:0.78rem" onclick="liveTailKind=\\'' + k + '\\';render()">' + lbl + '</button>').join("") +
        '<input id="livetail-search" value="' + esc(liveTailQuery) + '" placeholder="サーバー・ユーザー・内容で絞り込み..." style="flex:1;min-width:180px" oninput="liveTailQuery=this.value;render()" />' +
      '</div>' +
      '<div id="livetail-stream-box" style="background:#0b1020;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:0.78rem;line-height:1.5;border:1px solid #1e293b;border-radius:8px;padding:8px 10px;height:260px;overflow-y:auto">' +
        ltLinesHtml +
      '</div>' +
    '</div>';
  const dateOpts = ['<option value="">最新ログ</option>']
    .concat(l.files.map((f) => {
      const key = f.replace(/\\.log$/, "");
      return '<option value="' + esc(key) + '"' + (key === logDate ? ' selected' : '') + '>' + esc(f) + '</option>';
    })).join("");
  const q = logQuery.trim().toLowerCase();
  const visibleLines = !q ? l.lines : l.lines.filter((line) => line.toLowerCase().includes(q));
  const highlightLogSearch = (safeHtml) => {
    if (!q) return safeHtml;
    const escapedQ = esc(logQuery.trim()).replace(/[.*+?^$()|[\\]\\\\]/g, "\\\\$&");
    if (!escapedQ) return safeHtml;
    try {
      return safeHtml.replace(new RegExp("(" + escapedQ + ")", "gi"), '<mark class="log-hl">$1</mark>');
    } catch {
      return safeHtml;
    }
  };
  const formatRichLogLine = (line) => {
    const raw = String(line || "");
    const m = raw.match(/^(\\[?\\d{4}-\\d{2}-\\d{2}[T\\s]\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z?\\]?)\\s*(\\[(ERROR|WARN|INFO|DEBUG)\\])?\\s*(.*)$/i);
    if (!m) {
      const cls = raw.includes("[ERROR]") ? "log-line log-err" : raw.includes("[WARN]") ? "log-line log-warn" : "log-line";
      return '<div class="' + cls + '">' + highlightLogSearch(esc(raw)) + '</div>';
    }
    const ts = m[1] || "";
    const lv = (m[3] || "").toUpperCase();
    let rest = esc(m[4] || "");
    rest = rest.replace(/^(\\[[^\\]]{1,36}\\])/, '<span class="log-tag">$1</span>');
    rest = highlightLogSearch(rest);
    const lvBadge = lv === "ERROR"
      ? '<span class="log-lv log-lv-err">ERROR</span>'
      : lv === "WARN"
        ? '<span class="log-lv log-lv-warn">WARN</span>'
        : lv
          ? '<span class="log-lv log-lv-info">' + esc(lv) + '</span>'
          : '';
    const lineCls = lv === "ERROR" ? "log-line log-err" : lv === "WARN" ? "log-line log-warn" : "log-line";
    return '<div class="' + lineCls + '"><span class="log-ts">' + esc(ts.replace(/^\\[|\\]$/g, "")) + '</span>' + lvBadge + rest + '</div>';
  };
  const errCntVis = visibleLines.filter((x) => x.includes("[ERROR]")).length;
  const warnCntVis = visibleLines.filter((x) => x.includes("[WARN]")).length;
  const infoCntVis = Math.max(0, visibleLines.length - errCntVis - warnCntVis);
  const ratioTotal = Math.max(1, visibleLines.length);
  const logRatioHtml = visibleLines.length > 0
    ? '<div style="width:100%"><div class="log-ratio-bar" data-tip="表示中ログ内訳: ERROR ' + errCntVis + ' / WARN ' + warnCntVis + ' / INFO・他 ' + infoCntVis + '">' +
        '<div class="log-ratio-err" style="width:' + ((errCntVis / ratioTotal) * 100).toFixed(1) + '%"></div>' +
        '<div class="log-ratio-warn" style="width:' + ((warnCntVis / ratioTotal) * 100).toFixed(1) + '%"></div>' +
        '<div class="log-ratio-info" style="width:' + ((infoCntVis / ratioTotal) * 100).toFixed(1) + '%"></div>' +
      '</div></div>'
    : '';
  const formatted = visibleLines.length === 0
    ? '<span class="muted">該当するログ行はありません。</span>'
    : visibleLines.map(formatRichLogLine).join("");
  const es = l.errorSummary || { scannedFiles: 0, totalErrors: 0, topErrors: [], resetAt: null };
  const resetHint = es.resetAt
    ? '<span class="muted" style="font-size:0.78rem">集計開始: ' + new Date(es.resetAt).toLocaleString("ja-JP") + ' 以降</span>'
    : '';
  const errSummaryRows = es.topErrors.length === 0
    ? '<tr><td colspan="3" class="muted">' + (es.resetAt ? 'リセット以降、エラーは発生していません 🎉' : '直近 ' + es.scannedFiles + ' 日間のログにエラーはありません 🎉') + '</td></tr>'
    : es.topErrors.map((e) => '<tr><td><span class="badge open">' + e.count + '回</span></td><td class="muted" style="white-space:nowrap">' + esc(e.lastSeen) + '</td><td><code>' + esc(e.sample || e.signature) + '</code></td></tr>').join("");
  return (
    liveTailCardHtml +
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
      logRatioHtml +
    '</div>' +
    '<div id="log-stream-box" class="log-box">' + formatted + '</div>'
  );
}
`;
