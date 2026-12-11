export const DASHBOARD_SCRIPT_RENDER_GUILD_ADMIN = `function renderGuildAdmin() {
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
          recruits: (rawGa.recruits || []).filter((x) => isInGlobalGuild(x.guildId)),
          qaEntries: (rawGa.qaEntries || []).filter((x) => isInGlobalGuild(x.guildId)),
          keywordTriggers: (rawGa.keywordTriggers || []).filter((x) => isInGlobalGuild(x.guildId)),
          emojiUsage: (rawGa.emojiUsage || []).filter((x) => isInGlobalGuild(x.guildId)),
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
  const defaultBdGuildId =
    (globalGuildFilter && isInGlobalGuild(globalGuildFilter) ? globalGuildFilter : "") ||
    (g.guilds[0]?.guildId || "");
  const defaultBdCfg = bdCfgList.find((c) => c.guildId === defaultBdGuildId);
  const bdCfgSummary = bdCfgList.length === 0
    ? '<span class="muted">自動お祝い設定: なし（下のフォームから設定可能）</span>'
    : '<div style="display:flex;flex-direction:column;gap:6px;width:100%">' + bdCfgList.map((c) =>
        '<div class="row" style="justify-content:space-between;background:var(--card);border:1px solid var(--border);border-radius:6px;padding:6px 8px">' +
          '<div><span class="badge ok">' + esc(c.guildName) + '</span> ' +
            '<span class="muted">現在:</span> <strong>' + esc(getChannelLabel(c.channelId)) + '</strong>' +
            ' <span class="muted">/ 毎日 ' + c.hour + ':00' + (c.mentionRoleId ? ' / ' + esc(getRoleLabel(c.mentionRoleId)) : '') + '</span>' +
          '</div>' +
          '<div class="row" style="gap:6px">' +
            buildChannelPicker("bdc-row-ch-" + c.guildId, "投稿チャンネル変更", c.channelId) +
            '<button type="button" onclick="updateBirthdayChannelDirect(\\'' + esc(c.guildId) + '\\')">📌 チャンネル変更</button>' +
            '<button type="button" class="danger" onclick="disableBirthdayConfigForGuild(\\'' + esc(c.guildId) + '\\')">OFF</button>' +
          '</div>' +
        '</div>'
      ).join("") + '</div>';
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
        const svgUrl = "/api/guild-admin/recap/newspaper.svg?guildId=" +
          encodeURIComponent(recapPreview.guildId) +
          "&month=" + encodeURIComponent(recapPreview.monthKey) +
          (recapCustomEditorial.trim() ? "&editorial=" + encodeURIComponent(recapCustomEditorial.trim()) : "");
        return '<div class="embed-preview" style="border-left-color:#f59e0b;margin-top:8px">' +
          '<div class="embed-preview-title">📰 ' + esc(recapPreview.guildName) + ' 月間ハイライト新聞（' + esc(recapPreview.monthLabel) + '）</div>' +
          '<div class="embed-preview-desc" style="white-space:pre-wrap;margin-bottom:8px">' + esc(editorialPreview) + '</div>' +
          '<div class="grid-2" style="gap:8px;font-size:0.82rem;margin-bottom:8px">' +
            '<div><strong>🎮 人気コマンド・ゲーム Top 5</strong>' + featList + '</div>' +
            '<div><strong>🌟 アクティブメンバー Top 5</strong>' + userList + '</div>' +
          '</div>' +
          '<div style="font-size:0.82rem;margin-bottom:6px"><strong>' + (d.quotesAreAllTimeFallback ? "⭐ 殿堂入り名言（通算）" : "⭐ 今月のベスト名言") + '</strong>' + quoteList + '</div>' +
          '<div class="embed-preview-footer">総利用回数: ' + d.totalRequests + '回 ｜ 今月の名言クリップ: ' + d.monthlyQuoteCount + '件</div>' +
          '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
              '<strong style="font-size:0.84rem">🖼️ 1枚新聞画像プレビュー（Discord / SNS シェア用）</strong>' +
              '<button type="button" onclick="downloadRecapNewspaperPng()">⬇️ PNG 画像を保存</button>' +
            '</div>' +
            '<div style="text-align:center"><img id="rc-newspaper-img" src="' + svgUrl + '" alt="月間ハイライト新聞プレビュー" style="width:100%;max-width:640px;height:auto;border-radius:8px;border:1px solid var(--border);box-shadow:0 4px 16px rgba(0,0,0,.22)" /></div>' +
          '</div>' +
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
  const joinedGuildMap = new Map();
  Object.entries(state.overview?.guildNames || {}).forEach(([gid, gname]) => {
    if (gid) joinedGuildMap.set(gid, gname || gid);
  });
  (state.overview?.permissionChecks || []).forEach((p) => {
    if (p?.guildId && !joinedGuildMap.has(p.guildId)) {
      joinedGuildMap.set(p.guildId, p.guildName || p.guildId);
    }
  });
  const joinedGuildEntries = [...joinedGuildMap.entries()]
    .filter(([gid]) => !globalGuildFilter || gid === globalGuildFilter)
    .sort((a, b) => String(a[1] || a[0]).localeCompare(String(b[1] || b[0]), "ja"));
  const joinedGuildRows = joinedGuildEntries.length === 0
    ? '<tr><td colspan="3" class="muted">参加中のサーバーはありません</td></tr>'
    : joinedGuildEntries.map(([gid, gname]) =>
        '<tr>' +
          '<td><strong>' + esc(gname || gid) + '</strong></td>' +
          '<td><code class="copyable-code" title="クリックでIDをコピー" onclick="copyTextValue(\\'' + esc(gid) + '\\',\\'サーバーID\\')">' + esc(gid) + '</code></td>' +
          '<td><button type="button" class="danger" data-guild-id="' + esc(gid) + '" data-guild-name="' + esc(gname || gid) + '" onclick="openLeaveGuildModal(this.dataset.guildId, this.dataset.guildName)">🚪 サーバーから抜ける</button></td>' +
        '</tr>'
      ).join("");

  const settingsSectionHtml =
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
    '<div class="card">' +
      '<h2>🚪 参加中サーバー管理・Bot 脱退 (' + joinedGuildEntries.length + 'サーバー)</h2>' +
      '<div class="muted" style="margin-bottom:8px;font-size:0.8rem">不要になったサーバーから Bot を脱退させます（再招待するまでそのサーバーでは動作しなくなります）。</div>' +
      '<table><thead><tr><th>サーバー名</th><th>サーバー ID</th><th>操作</th></tr></thead><tbody>' + joinedGuildRows + '</tbody></table>' +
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
    (() => {
      const allRules = (g.automationRules || []).filter((r) => isInGlobalGuild(r.guildId));
      const trigLabels = {
        role_added: "🎭 特定ロール付与",
        vc_threshold: "🎙️ VC 人数到達",
        image_posted: "🖼️ 画像が投稿された",
        keyword_match: "💬 キーワード発言",
        reaction_count: "⭐ リアクション件数到達",
        schedule_time: "⏰ 毎日定時実行 (JST)",
      };
      const actLabels = {
        send_message: "📣 チャンネルへ告知",
        create_thread: "🧵 自動スレッド作成",
        add_reaction: "👍 リアクション付与",
        remove_role: "🚫 ロール剥奪",
        send_dm: "✉️ DM 送信",
        grant_coins: "🪙 コイン付与",
      };
      const ruleRows = allRules.length === 0
        ? '<tr><td colspan="6" class="muted">まだ自動化ルールは登録されていません（上のテンプレートボタンから 1 クリックで作成できます）</td></tr>'
        : allRules.map((r) => {
            const condParts = [];
            if (r.triggerRoleId) condParts.push("ロール: " + esc(getRoleLabel(r.triggerRoleId)));
            if (r.triggerChannelId) condParts.push("CH: " + esc(formatChannelDisplay(r.triggerChannelId)));
            if (r.triggerType === "vc_threshold") condParts.push((r.triggerCount || 3) + "人以上");
            if (r.triggerType === "reaction_count") condParts.push((r.triggerEmoji ? esc(r.triggerEmoji) + " " : "") + (r.triggerCount || 3) + "件以上");
            if (r.triggerType === "schedule_time" && r.triggerTimeJst) condParts.push("毎日 " + esc(r.triggerTimeJst) + " JST");
            if (r.triggerKeyword) condParts.push("KW: " + esc(r.triggerKeyword));
            const actParts = [actLabels[r.actionType] || r.actionType];
            if (r.actionChannelId) actParts.push("→ " + esc(formatChannelDisplay(r.actionChannelId)));
            if (r.actionRoleId) actParts.push("ロール: " + esc(getRoleLabel(r.actionRoleId)));
            if (r.actionType === "grant_coins") actParts.push("+" + (r.actionCoins || 50) + "C");
            if (r.actionThreadName) actParts.push("「" + esc(r.actionThreadName) + "」");
            if (r.actionEmoji) actParts.push(esc(r.actionEmoji));
            return '<tr>' +
              '<td><strong>' + esc(r.name) + '</strong><div class="muted" style="font-size:0.74rem">' + esc(r.guildName || r.guildId) + ' / CD ' + (r.cooldownSec ?? 60) + '秒</div></td>' +
              '<td><div>' + esc(trigLabels[r.triggerType] || r.triggerType) + '</div><div class="muted" style="font-size:0.76rem">' + (condParts.join(" ・ ") || "全対象") + '</div></td>' +
              '<td><div>' + actParts.join(" ") + '</div>' + (r.actionMessage ? '<div class="muted" style="font-size:0.74rem">' + esc(r.actionMessage.slice(0, 60)) + '</div>' : '') + '</td>' +
              '<td><button type="button" class="mx-btn ' + (r.enabled ? "mx-on" : "mx-off") + '" onclick="toggleAutomationRuleDirect(\\'' + esc(r.id) + '\\',' + (!r.enabled) + ')">' + (r.enabled ? "✅ ON" : "⚪ OFF") + '</button></td>' +
              '<td><strong>' + (r.hitCount || 0) + '</strong> 回</td>' +
              '<td><button type="button" class="danger" onclick="removeAutomationRuleDirect(\\'' + esc(r.id) + '\\',\\'' + esc(r.name) + '\\')">削除</button></td>' +
            '</tr>';
          }).join("");
      return '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2 style="margin:0">🧩 ノーコード自動化ルール（もし〜なら〜する / 簡易 IFTTT・' + allRules.length + '件）</h2>' +
          '<div class="row">' +
            '<button type="button" onclick="fillAutomationPreset(\\'role\\')">🎭 ロール付与→告知</button>' +
            '<button type="button" onclick="fillAutomationPreset(\\'vc\\')">🎙️ VC3人→募集告知</button>' +
            '<button type="button" onclick="fillAutomationPreset(\\'image\\')">🖼️ 画像→自動スレッド</button>' +
            '<button type="button" onclick="fillAutomationPreset(\\'reaction\\')">⭐ リアクション3件→コイン</button>' +
            '<button type="button" onclick="fillAutomationPreset(\\'schedule\\')">⏰ 毎日定時告知</button>' +
          '</div>' +
        '</div>' +
        '<div class="row" style="margin-bottom:6px">' +
          '<select id="ifttt-guild">' + guildOpts + '</select>' +
          '<input id="ifttt-name" placeholder="ルール名 (例: VC3人集合で募集告知)" style="min-width:210px;flex:1" />' +
          '<select id="ifttt-trig-type">' +
            '<option value="vc_threshold">🎙️ もし: VC に指定人数集まったら</option>' +
            '<option value="role_added">🎭 もし: 特定ロールが付与されたら</option>' +
            '<option value="image_posted">🖼️ もし: 画像が投稿されたら</option>' +
            '<option value="keyword_match">💬 もし: 特定ワードが発言されたら</option>' +
            '<option value="reaction_count">⭐ もし: リアクションが指定件数ついたら</option>' +
            '<option value="schedule_time">⏰ もし: 毎日指定時刻(JST)になったら</option>' +
          '</select>' +
          '<select id="ifttt-act-type">' +
            '<option value="send_message">📣 なら: チャンネルへ告知送信</option>' +
            '<option value="create_thread">🧵 なら: 自動スレッド作成</option>' +
            '<option value="add_reaction">👍 なら: 絵文字リアクション</option>' +
            '<option value="grant_coins">🪙 なら: コインを付与</option>' +
            '<option value="send_dm">✉️ なら: 対象者へ DM 送信</option>' +
            '<option value="remove_role">🚫 なら: 指定ロールを剥奪</option>' +
          '</select>' +
        '</div>' +
        '<div class="row" style="margin-bottom:6px">' +
          buildChannelPicker("ifttt-trig-ch", "条件チャンネル (任意)") +
          buildRolePicker("ifttt-trig-role") +
          '<input id="ifttt-trig-cnt" type="number" min="1" max="100" value="3" style="width:74px" title="VC人数 / リアクション件数" />' +
          '<input id="ifttt-trig-kw" placeholder="条件キーワード" style="width:130px" />' +
          '<input id="ifttt-trig-emoji" placeholder="条件絵文字 (例: ⭐)" style="width:125px" />' +
          '<input id="ifttt-trig-time" placeholder="JST時刻 (例: 09:00)" style="width:130px" />' +
        '</div>' +
        '<div class="row" style="margin-bottom:8px">' +
          buildChannelPicker("ifttt-act-ch", "告知先チャンネル (任意)") +
          buildRolePicker("ifttt-act-role") +
          '<input id="ifttt-act-coins" type="number" min="1" max="10000" value="50" style="width:82px" title="付与コイン数" />' +
          '<input id="ifttt-act-msg" placeholder="本文 / DM ({user} {role} {channel} {count} {coins} 可)" style="flex:1;min-width:210px" />' +
          '<input id="ifttt-act-thread" placeholder="スレッド名" style="width:140px" />' +
          '<input id="ifttt-act-emoji" placeholder="絵文字" style="width:80px" />' +
          '<input id="ifttt-cd" type="number" min="0" max="3600" value="60" style="width:70px" title="クールダウン秒" />' +
          '<button type="button" onclick="addAutomationRuleDirect()">＋ 自動化ルール追加</button>' +
        '</div>' +
        '<table><thead><tr><th>ルール名</th><th>もし（トリガー）</th><th>なら（アクション）</th><th>状態</th><th>発動</th><th>操作</th></tr></thead><tbody>' + ruleRows + '</tbody></table>' +
      '</div>';
    })() +
      (() => {
        const cc = rawGa.commandControls || { catalog: [], disabledByGuild: {} };
        const knownGuilds = g.guilds || [];
        const selGid =
          (knownGuilds.some((x) => x.guildId === cmdCtrlGuildId) ? cmdCtrlGuildId : "") ||
          (globalGuildFilter || "") ||
          knownGuilds[0]?.guildId ||
          "";
        if (selGid && cmdCtrlGuildId !== selGid) cmdCtrlGuildId = selGid;
        const disabledSet = new Set((cc.disabledByGuild && selGid && cc.disabledByGuild[selGid]) || []);
        const q = cmdCtrlQuery.trim().toLowerCase();
        const totalCmds = (cc.catalog || []).reduce((s, c) => s + (c.commands || []).length, 0);
        const disabledCount = disabledSet.size;
        const catBlocks = !selGid
          ? '<div class="muted">管理対象のサーバーがまだありません。</div>'
          : (cc.catalog || []).map((cat) => {
              const cmds = (cat.commands || []).filter((c) => !q || c.name.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q));
              if (cmds.length === 0) return "";
              const toggleable = cmds.filter((c) => !c.protected);
              const enabledCnt = cmds.filter((c) => !disabledSet.has(c.name)).length;
              const chips = cmds.map((c) => {
                const isOff = disabledSet.has(c.name);
                if (c.protected) {
                  return '<span class="badge ok" title="保護コマンド（常時ON）">🔒 /' + esc(c.name) + '</span>';
                }
                return '<button type="button" class="mx-btn ' + (isOff ? "mx-off" : "mx-on") + '" title="' + esc(c.description || "") + '" onclick="toggleGuildCommandDirect(\\'' + esc(selGid) + '\\',\\'' + esc(c.name) + '\\',' + isOff + ')">' + (isOff ? "🚫" : "✅") + ' /' + esc(c.name) + '</button>';
              }).join("");
              return '<div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:var(--bg);border:1px solid var(--border)">' +
                '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap">' +
                  '<div><strong>' + esc(cat.label) + '</strong> <span class="badge ' + (enabledCnt === cmds.length ? "ok" : enabledCnt === 0 ? "open" : "warn") + '">' + enabledCnt + '/' + cmds.length + ' ON</span></div>' +
                  (toggleable.length > 0
                    ? '<div class="row" style="gap:4px">' +
                        '<button type="button" onclick="toggleGuildCommandCategoryDirect(\\'' + esc(selGid) + '\\',\\'' + esc(cat.id) + '\\',true)">すべて ON</button>' +
                        '<button type="button" class="danger" onclick="toggleGuildCommandCategoryDirect(\\'' + esc(selGid) + '\\',\\'' + esc(cat.id) + '\\',false)">すべて OFF</button>' +
                      '</div>'
                    : '') +
                '</div>' +
                '<div class="row" style="flex-wrap:wrap;gap:5px">' + chips + '</div>' +
              '</div>';
            }).join("");

        return '<div class="card">' +
          '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
            '<h2>🎛️ コマンド単位・カテゴリ別 ON/OFF 管理（有効 ' + (totalCmds - disabledCount) + '/' + totalCmds + '）</h2>' +
            '<div class="row" style="gap:6px;flex-wrap:wrap">' +
              '<select id="cmd-ctrl-guild" onchange="cmdCtrlGuildId=this.value;render()" style="min-width:170px">' +
                knownGuilds.map((x) => '<option value="' + esc(x.guildId) + '"' + (x.guildId === selGid ? " selected" : "") + '>' + esc(x.guildName) + '</option>').join("") +
              '</select>' +
              '<input id="cmd-ctrl-search" value="' + esc(cmdCtrlQuery) + '" placeholder="コマンド検索 (例: bet, quiz)..." style="min-width:180px" oninput="cmdCtrlQuery=this.value;render()" />' +
            '</div>' +
          '</div>' +
          '<div class="muted" style="font-size:0.8rem;margin-bottom:8px">※ OFF にしたコマンドは該当サーバーでの実行をブロックし、Discord のスラッシュコマンド一覧からも自動非表示になります（<code>/admin</code>・<code>/help</code>・<code>/status</code> は常時保護）。</div>' +
          catBlocks +
        '</div>';
      })();

  const communitySectionHtml =
    bdCalendarSectionHtml +
    '<div class="card"><h2>🎂 誕生日登録＆管理 (' + g.birthdays.length + '件)</h2>' +
      '<div style="background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">' +
        '<div style="font-size:0.84rem;font-weight:600;margin-bottom:6px">⚙️ 自動お祝い設定 (/birthday config / channel)</div>' +
        '<div class="row" style="margin-bottom:8px">' + bdCfgSummary + '</div>' +
        '<div class="row">' +
          '<select id="bdc-guild" onchange="loadBirthdayConfigFormForGuild()">' + guildOpts + '</select>' +
          buildChannelPicker("bdc-ch", "お祝い投稿チャンネル", defaultBdCfg?.channelId || "") +
          '<input id="bdc-hour" type="number" min="0" max="23" value="' + (defaultBdCfg ? defaultBdCfg.hour : 8) + '" style="width:68px" title="お祝い時刻 (0〜23時)" />' +
          buildRolePicker("bdc-role", defaultBdCfg?.mentionRoleId || "") +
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
    '<div class="card"><h2>📮 意見箱 (/suggest) 集計＆管理</h2>' + sugSummaryHtml + sugFilterBarHtml + '<table><thead><tr><th>No.</th><th>内容</th><th>状態</th><th>ステータス変更</th></tr></thead><tbody>' + sugRows + '</tbody></table></div>' +
    '<div class="card"><h2>⭐ 名言クリップしきい値 (/quote config)</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<select id="qc-guild" onchange="loadQuoteConfigForGuild()">' + guildOpts + '</select>' +
        '<span class="muted">⭐ 必要数:</span>' +
        '<input id="qc-threshold" type="number" min="1" max="20" value="' + (g.guilds[0]?.quoteThreshold ?? 2) + '" style="width:72px" />' +
        '<button type="button" onclick="saveQuoteConfigDirect()">💾 保存</button>' +
      '</div>' +
      '<div class="muted" style="font-size:0.8rem">' + g.guilds.map((x) => esc(x.guildName) + ': ⭐' + (x.quoteThreshold ?? 2)).join(" / ") + '</div>' +
    '</div>' +
    '<div class="card"><h2>⭐ 名言集 (/quote)</h2><table><thead><tr><th>発言者</th><th>本文</th><th>星</th><th>操作</th></tr></thead><tbody>' + qRows + '</tbody></table></div>' +
    (() => {
      const qaList = g.qaEntries || [];
      const openQaCount = qaList.filter((q) => q.status === "open").length;
      const qaStatusBadge = (s) =>
        s === "answered"
          ? '<span class="badge ok">✅ 回答済</span>'
          : s === "dismissed"
            ? '<span class="badge">🗑️ 非表示</span>'
            : '<span class="badge warn">🕒 回答待ち</span>';
      const qaRows = qaList.length === 0
        ? '<tr><td colspan="5" class="muted">まだ匿名マシュマロは届いていません</td></tr>'
        : qaList.slice(0, 30).map((q) =>
            '<tr>' +
              '<td><strong>#' + q.number + '</strong> <span class="muted">(' + esc(q.guildName) + ')</span></td>' +
              '<td>' + qaStatusBadge(q.status) + '</td>' +
              '<td><div>' + esc(q.question.slice(0, 120)) + '</div>' + (q.answer ? '<div class="muted" style="font-size:0.78rem;margin-top:3px">💬 ' + esc(q.answeredBy || "回答者") + ': ' + esc(q.answer.slice(0, 100)) + '</div>' : '') + '</td>' +
              '<td class="muted" style="white-space:nowrap">' + new Date(q.createdAt).toLocaleString("ja-JP") + '</td>' +
              '<td><div class="row">' +
                (q.status === "open" ? '<button type="button" onclick="dismissQaDirect(\\'' + esc(q.id) + '\\')">非表示</button>' : '') +
                '<button type="button" class="danger" onclick="removeQaDirect(\\'' + esc(q.id) + '\\')">削除</button>' +
              '</div></td>' +
            '</tr>'
          ).join("");
      return '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2 style="margin:0">🍡 匿名質問箱・マシュマロ (/qa) (' + qaList.length + '件)</h2>' +
          '<span class="badge ' + (openQaCount > 0 ? "warn" : "ok") + '">回答待ち ' + openQaCount + ' 件</span>' +
        '</div>' +
        '<table><thead><tr><th>番号 / サーバー</th><th>状態</th><th>質問 / 回答</th><th>受信日時</th><th>操作</th></tr></thead><tbody>' + qaRows + '</tbody></table>' +
      '</div>';
    })() +
    (() => {
      const trigs = g.keywordTriggers || [];
      const matchLabels = { contains: "部分一致", exact: "完全一致", startsWith: "前方一致" };
      const trigRows = trigs.length === 0
        ? '<tr><td colspan="6" class="muted">登録されているキーワードトリガーはありません</td></tr>'
        : trigs.map((t) =>
            '<tr>' +
              '<td><strong>「' + esc(t.keyword) + '」</strong> <span class="muted">(' + esc(t.guildName) + ' / ' + esc(matchLabels[t.matchMode] || t.matchMode) + ')</span></td>' +
              '<td>' + (t.reaction ? '<span class="badge">' + esc(t.reaction) + '</span>' : '<span class="muted">-</span>') + '</td>' +
              '<td>' + (t.reply ? esc(t.reply.slice(0, 80)) : '<span class="muted">-</span>') + '</td>' +
              '<td class="muted">CD ' + t.cooldownSec + '秒 / <strong>' + t.hitCount + '回</strong></td>' +
              '<td><span class="badge ' + (t.enabled ? "ok" : "warn") + '">' + (t.enabled ? "🟢 ON" : "⏸️ OFF") + '</span></td>' +
              '<td><div class="row">' +
                '<button type="button" onclick="toggleKeywordTriggerDirect(\\'' + esc(t.guildId) + '\\', \\'' + esc(t.id) + '\\')">' + (t.enabled ? "OFF" : "ON") + '</button>' +
                '<button type="button" class="danger" onclick="removeKeywordTriggerDirect(\\'' + esc(t.guildId) + '\\', \\'' + esc(t.id) + '\\')">削除</button>' +
              '</div></td>' +
            '</tr>'
          ).join("");
      return '<div class="card">' +
        '<h2>⚡ キーワード自動反応トリガー (/trigger) (' + trigs.length + '件)</h2>' +
        '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
          '<select id="trig-guild">' + guildOpts + '</select>' +
          '<input id="trig-kw" placeholder="キーワード (例: おはよう)" style="min-width:140px" />' +
          '<select id="trig-match"><option value="contains">部分一致</option><option value="exact">完全一致</option><option value="startsWith">前方一致</option></select>' +
          '<input id="trig-react" placeholder="絵文字 (例: ☀️)" style="width:110px" />' +
          '<input id="trig-reply" placeholder="一言返信 ({user}対応・任意)" style="flex:1;min-width:170px" />' +
          '<input id="trig-cd" type="number" min="0" max="3600" value="15" style="width:72px" title="クールダウン秒" />' +
          '<button type="button" onclick="addKeywordTriggerDirect()">＋ トリガー追加</button>' +
        '</div>' +
        '<table><thead><tr><th>キーワード / 条件</th><th>リアクション</th><th>自動返信</th><th>CD / 発動数</th><th>状態</th><th>操作</th></tr></thead><tbody>' + trigRows + '</tbody></table>' +
      '</div>';
    })() +
    (() => {
      const emojis = g.emojiUsage || [];
      const top10 = emojis.slice(0, 10);
      const maxEmoji = Math.max(1, ...top10.map((e) => e.total || 0));
      const medals = ["🥇", "🥈", "🥉"];
      const barHtml = top10.length === 0
        ? ''
        : '<div class="hbar-list">' + top10.map((e, i) => {
            const wPct = Math.max(4, Math.round((e.total / maxEmoji) * 100));
            const label = (e.kind === "sticker" ? "🏷️ " : ":") + e.name + (e.kind === "sticker" ? "" : ":");
            const tip = label + " (" + e.guildName + ")\\n合計: " + e.total.toLocaleString() + "回 (送信 " + e.messageCount + " / リアクション " + e.reactionCount + ")";
            return '<div class="hbar-row" data-tip="' + esc(tip) + '">' +
              '<div class="hbar-lbl">' + (medals[i] || "#" + (i + 1)) + ' ' + esc(label) + '</div>' +
              '<div class="hbar-track"><div class="hbar-fill" style="width:' + wPct + '%"></div></div>' +
              '<div class="hbar-val">' + e.total.toLocaleString() + '</div>' +
            '</div>';
          }).join("") + '</div>';
      const eRows = emojis.length === 0
        ? '<tr><td colspan="5" class="muted">カスタム絵文字・スタンプの利用データはまだありません</td></tr>'
        : emojis.slice(0, 20).map((e, i) =>
            '<tr>' +
              '<td>' + (medals[i] || "#" + (i + 1)) + '</td>' +
              '<td><strong>' + (e.kind === "sticker" ? "🏷️ " + esc(e.name) : ":" + esc(e.name) + ":") + '</strong> <span class="badge">' + (e.kind === "sticker" ? "スタンプ" : e.animated ? "アニメ絵文字" : "絵文字") + '</span></td>' +
              '<td class="muted">' + esc(e.guildName) + '</td>' +
              '<td><strong>' + e.total.toLocaleString() + ' 回</strong> <span class="muted">(💬' + e.messageCount + ' / 👆' + e.reactionCount + ')</span></td>' +
              '<td class="muted">' + new Date(e.lastUsedAt).toLocaleDateString("ja-JP") + '</td>' +
            '</tr>'
          ).join("");
      return '<div class="card">' +
        '<h2>📊 カスタム絵文字・スタンプ利用 Top 10 (/emojistats) (' + emojis.length + '種)</h2>' +
        barHtml +
        '<table><thead><tr><th>順位</th><th>絵文字 / スタンプ</th><th>サーバー</th><th>利用回数 (内訳)</th><th>最終利用</th></tr></thead><tbody>' + eRows + '</tbody></table>' +
      '</div>';
    })();

  const recruitList = g.recruits || [];
  const openRecruitCount = recruitList.filter((r) => !r.closed).length;
  const recruitRows = recruitList.length === 0
    ? '<tr><td colspan="6" class="muted">募集パネルはまだありません（Discord で /recruit create から作成できます）</td></tr>'
    : recruitList.slice(0, 25).map((r) => {
        const badge = r.closed
          ? '<span class="badge">🔒 〆切</span>'
          : r.remaining === 0
            ? '<span class="badge ok">✅ 満員</span>'
            : '<span class="badge warn">📢 @' + r.remaining + '</span>';
        return '<tr>' +
          '<td><strong>' + esc(r.title) + '</strong>' + (r.note ? '<div class="muted" style="font-size:0.76rem">' + esc(r.note) + '</div>' : '') + '</td>' +
          '<td class="muted">' + esc(r.guildName) + '</td>' +
          '<td>' + badge + '</td>' +
          '<td><strong>' + r.memberCount + ' / ' + r.slots + '人</strong>' + (r.waitlistCount > 0 ? ' <span class="muted">(補欠 ' + r.waitlistCount + ')</span>' : '') + '</td>' +
          '<td class="muted">' + esc(r.hostName) + '</td>' +
          '<td><div class="row">' +
            (!r.closed ? '<button type="button" onclick="closeRecruitDirect(\\'' + esc(r.id) + '\\')">🔒 〆切</button>' : '') +
            '<button type="button" class="danger" onclick="removeRecruitDirect(\\'' + esc(r.id) + '\\')">削除</button>' +
          '</div></td>' +
        '</tr>';
      }).join("");

  const eventsSectionHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2 style="margin:0">🎮 ゲーム・作業募集パネル (/recruit) (募集中 ' + openRecruitCount + ' / 全 ' + recruitList.length + '件)</h2>' +
        '<span class="muted" style="font-size:0.78rem">Discord で /recruit create するとここにリアルタイム反映</span>' +
      '</div>' +
      '<table><thead><tr><th>タイトル / メモ</th><th>サーバー</th><th>状態</th><th>人数 / 補欠</th><th>主催</th><th>操作</th></tr></thead><tbody>' + recruitRows + '</tbody></table>' +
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
          '<button type="button" onclick="downloadRecapNewspaperPng()">🖼️ PNG書き出し</button>' +
          '<label style="font-size:0.78rem"><input type="checkbox" ' + (recapUseAi ? "checked" : "") + ' onchange="recapUseAi=this.checked" /> 🤖 AIコラム生成</label>' +
          '<button type="button" onclick="publishRecapDirect()">📰 今すぐ発行</button>' +
        '</div>' +
        '<input id="rc-editorial" value="' + esc(recapCustomEditorial) + '" placeholder="見出し・編集後記を手動指定（任意・空なら自動生成／定型文）" style="width:100%;font-size:0.82rem" oninput="recapCustomEditorial=this.value" />' +
        recapPreviewHtml +
      '</div>' +
    '</div>' +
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
    '</div>';

  const vcMixerData = rawGa.vcMixer || { sfxPresets: [], ambientPresets: [], guilds: [] };
  const mixerGuilds = globalGuildFilter
    ? (vcMixerData.guilds || []).filter((x) => isInGlobalGuild(x.guildId))
    : (vcMixerData.guilds || []);
  const activeMixerGuild =
    mixerGuilds.find((x) => x.guildId === vcMixerGuildId) ||
    mixerGuilds.find((x) => x.ttsSession) ||
    mixerGuilds[0] ||
    null;
  if (activeMixerGuild && vcMixerGuildId !== activeMixerGuild.guildId) {
    vcMixerGuildId = activeMixerGuild.guildId;
  }
  const activeVcCount = mixerGuilds.filter((x) => x.ttsSession).length;
  const activePomoCount = mixerGuilds.filter((x) => x.pomodoro).length;

  const vcMixerSectionHtml = (() => {
    if (!activeMixerGuild) {
      return '<div class="card"><h2>🎙️ VC・オーディオ Web ミキサー＆リモコン</h2><div class="muted">管理対象のサーバーがまだありません。</div></div>';
    }
    const mg = activeMixerGuild;
    const gidEsc = esc(mg.guildId);
    const isConnected = Boolean(mg.ttsSession);
    const amb = mg.ambient;
    const ambVol = amb ? amb.volumePct : 18;
    const pomo = mg.pomodoro;
    const sfxMap = {};
    (vcMixerData.sfxPresets || []).forEach((p) => { sfxMap[p.id] = p; });

    const guildSelectHtml =
      '<select id="vcm-guild" onchange="vcMixerGuildId=this.value;render()" style="min-width:190px">' +
      mixerGuilds.map((x) =>
        '<option value="' + esc(x.guildId) + '"' + (x.guildId === mg.guildId ? " selected" : "") + '>' +
        (x.ttsSession ? "🟢 " : "⚪ ") + esc(x.guildName) + (x.pomodoro ? " 🍅" : "") +
        '</option>',
      ).join("") +
      '</select>';

    const sfxButtonsHtml = (vcMixerData.sfxPresets || []).map((p) =>
      '<button type="button" ' + (!isConnected ? 'disabled ' : '') +
      'title="' + esc(p.description || "") + '" ' +
      'onclick="vcMixerPlaySfx(\\'' + gidEsc + '\\',\\'' + esc(p.id) + '\\')">' +
      esc(p.emoji) + ' ' + esc(p.label) + '</button>',
    ).join("");

    const ambButtonsHtml = (vcMixerData.ambientPresets || []).map((p) =>
      '<button type="button" ' + (!isConnected ? 'disabled ' : '') +
      'class="' + (amb && amb.presetId === p.id ? 'active' : '') + '" ' +
      'onclick="vcMixerAmbient(\\'' + gidEsc + '\\',\\'play\\',\\'' + esc(p.id) + '\\')">' +
      esc(p.emoji) + ' ' + esc(p.label) + '</button>',
    ).join("");

    const pomoCardHtml = !pomo
      ? '<div class="muted">現在進行中のポモドーロタイマーはありません（Discord で <code>/pomodoro start</code> を実行するとここにライブ表示されます）。</div>'
      : (() => {
          const remSec = Math.max(0, Math.floor((pomo.remainingMs || 0) / 1000));
          const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
          const ss = String(remSec % 60).padStart(2, "0");
          const phaseLabel = pomo.paused
            ? "⏸️ 一時停止中"
            : pomo.phase === "work"
              ? "🍅 集中作業中"
              : "☕ 休憩タイム";
          return '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
            '<div><span class="badge ' + (pomo.paused ? "warn" : "ok") + '">' + phaseLabel + '</span> ' +
            '<strong>第 ' + pomo.currentCycle + ' / ' + pomo.totalCycles + ' サイクル</strong> ' +
            '<span class="muted">(作業 ' + pomo.workMinutes + '分 / 休憩 ' + pomo.breakMinutes + '分)</span></div>' +
            '<div style="font-size:1.4rem;font-weight:800;font-variant-numeric:tabular-nums">⏱️ ' + mm + ':' + ss + '</div>' +
          '</div>' +
          '<div class="row" style="flex-wrap:wrap;gap:6px">' +
            '<button type="button" onclick="vcMixerPomodoro(\\'' + gidEsc + '\\',\\'toggle\\')">' + (pomo.paused ? "▶️ 再開" : "⏸️ 一時停止") + '</button>' +
            '<button type="button" onclick="vcMixerPomodoro(\\'' + gidEsc + '\\',\\'skip\\')">⏭️ 次のフェーズへ</button>' +
            '<button type="button" onclick="vcMixerPomodoro(\\'' + gidEsc + '\\',\\'bgm\\')">🎧 BGM切替 (' + esc(pomo.ambientPreset) + ')</button>' +
            '<button type="button" class="danger" onclick="vcMixerPomodoro(\\'' + gidEsc + '\\',\\'stop\\')">⏹️ 終了</button>' +
          '</div>';
        })();

    const dictEntries = Object.entries((mg.ttsConfig && mg.ttsConfig.dictionary) || {});
    const dictRowsHtml = dictEntries.length === 0
      ? '<tr><td colspan="3" class="muted">読み上げ辞書はまだ登録されていません</td></tr>'
      : dictEntries.map(([w, r]) =>
          '<tr><td><strong>' + esc(w) + '</strong></td><td>' + esc(r) + '</td><td><button type="button" class="danger" onclick="vcMixerRemoveDict(\\'' + gidEsc + '\\',\\'' + esc(w) + '\\')">削除</button></td></tr>',
        ).join("");

    const jingleList = mg.jingles || [];
    const jingleRowsHtml = jingleList.length === 0
      ? '<tr><td colspan="4" class="muted">個人専用 VC 入室ジングルを設定しているメンバーはまだいません（Discord で <code>/sfx jingle</code> から設定できます）</td></tr>'
      : jingleList.map((j) => {
          const sp = sfxMap[j.sfxId];
          const sfxLabel = sp ? (sp.emoji + " " + sp.label) : j.sfxId;
          return '<tr>' +
            '<td><code>' + esc(j.userId) + '</code></td>' +
            '<td>' + esc(sfxLabel) + ' <span class="muted">(解放 ' + (j.unlockedCount || 3) + '種)</span></td>' +
            '<td><span class="badge ' + (j.enabled ? "ok" : "warn") + '">' + (j.enabled ? "ON" : "OFF") + '</span></td>' +
            '<td><button type="button" onclick="vcMixerToggleJingle(\\'' + gidEsc + '\\',\\'' + esc(j.userId) + '\\',' + (!j.enabled) + ')">' + (j.enabled ? "無効化" : "有効化") + '</button></td>' +
          '</tr>';
        }).join("");

    return '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
        '<h2>🎙️ VC・オーディオ Web ミキサー＆リモコン</h2>' +
        '<div class="row" style="flex-wrap:wrap">' +
          guildSelectHtml +
          '<span class="badge ' + (isConnected ? "ok" : "warn") + '">' + (isConnected ? "🟢 VC接続中 (" + esc(getChannelLabel(mg.ttsSession.voiceChannelId)) + ")" : "⚪ VC未接続") + '</span>' +
          (isConnected ? '<button type="button" class="' + (mg.ttsSession.ttsEnabled ? 'active' : '') + '" onclick="vcMixerControl(\\'' + gidEsc + '\\',\\'toggle_tts\\')">' + (mg.ttsSession.ttsEnabled ? '🗣️ 自動読み上げ: ON' : '🔇 自動読み上げ: OFF') + '</button><button type="button" onclick="vcMixerControl(\\'' + gidEsc + '\\',\\'skip\\')">⏭️ 再生スキップ</button><button type="button" class="danger" onclick="vcMixerControl(\\'' + gidEsc + '\\',\\'leave\\')">👋 VC切断</button>' : '') +
          '<button type="button" onclick="showTab(\\'webdj\\')">🎵 Web DJ ブース</button>' +
        '</div>' +
      '</div>' +
      (!isConnected ? '<div class="muted" style="margin-bottom:10px">※ 効果音・環境音・読み上げの遠隔再生は、Discord 側で Bot を VC に接続（<code>/tts join</code> や <code>/music play</code>）すると有効になります。</div>' : '') +
      '<div style="margin-bottom:12px">' +
        '<div style="font-size:0.84rem;font-weight:700;margin-bottom:6px">🔊 サウンドボード（ワンタップ効果音 /sfx）</div>' +
        '<div class="row" style="flex-wrap:wrap;gap:6px">' + sfxButtonsHtml + '</div>' +
      '</div>' +
      '<div style="margin-bottom:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap">' +
          '<strong style="font-size:0.84rem">🎧 環境音ミキサー (/ambient)</strong>' +
          '<div class="row" style="align-items:center;gap:6px">' +
            '<span class="muted" style="font-size:0.8rem">音量: <strong id="vcm-vol-label">' + ambVol + '%</strong></span>' +
            '<input id="vcm-amb-vol" type="range" min="1" max="100" step="1" value="' + ambVol + '" ' + (!isConnected ? 'disabled ' : '') + 'oninput="document.getElementById(\\'vcm-vol-label\\').textContent=this.value+\\'%\\'" onchange="vcMixerAmbient(\\'' + gidEsc + '\\',\\'volume\\',null,Number(this.value))" style="width:130px" />' +
            '<button type="button" ' + (!isConnected || !amb ? 'disabled ' : '') + 'onclick="vcMixerAmbient(\\'' + gidEsc + '\\',\\'stop\\')">⏹️ 停止</button>' +
          '</div>' +
        '</div>' +
        '<div class="row" style="flex-wrap:wrap;gap:6px">' + ambButtonsHtml + '</div>' +
      '</div>' +
      '<div style="padding-top:10px;border-top:1px dashed var(--border)">' +
        '<div style="font-size:0.84rem;font-weight:700;margin-bottom:6px">🗣️ TTS テキスト即時読み上げ送信</div>' +
        '<div class="row card-head-keep">' +
          '<input id="vcm-tts-text" placeholder="VC で今すぐ読み上げたいテキストを入力（最大200文字）" style="flex:1;min-width:200px" onkeydown="if(event.key===\\'Enter\\'){vcMixerSpeakTts(\\'' + gidEsc + '\\')}" />' +
          '<button type="button" onclick="vcMixerSpeakTts(\\'' + gidEsc + '\\')">🔊 読み上げ送信</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>🍅 ポモドーロタイマー ライブモニター＆遠隔操作</h2>' + pomoCardHtml + '</div>' +
    '<div class="card"><h2>📖 TTS 読み上げ辞書（' + dictEntries.length + '件）＆ CSV 一括インポート</h2>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<input id="vcm-dict-word" placeholder="単語 (例: 草 / w / URL)" style="min-width:140px" />' +
        '<input id="vcm-dict-read" placeholder="読み方 (例: わら)" style="flex:1;min-width:160px" />' +
        '<button type="button" onclick="vcMixerAddDict(\\'' + gidEsc + '\\')">＋ 辞書登録</button>' +
        '<button type="button" onclick="vcMixerExportDictCsv(\\'' + gidEsc + '\\')">📤 CSV 書き出し</button>' +
      '</div>' +
      '<div style="margin-bottom:10px">' +
        '<textarea id="vcm-dict-csv" rows="3" placeholder="CSV 一括インポート（1行ごとに 単語,読み方）&#10;例:&#10;草,わら&#10;Discord,ディスコード" style="width:100%;font-family:monospace;font-size:0.8rem"></textarea>' +
        '<div class="row" style="justify-content:flex-end;margin-top:4px"><button type="button" onclick="vcMixerImportDictCsv(\\'' + gidEsc + '\\')">📥 CSV 一括インポート</button></div>' +
      '</div>' +
      '<table><thead><tr><th>単語</th><th>読み方</th><th>操作</th></tr></thead><tbody>' + dictRowsHtml + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🎵 個人専用 VC 入室ジングル一覧（' + jingleList.length + '人）</h2>' +
      '<table><thead><tr><th>ユーザー ID</th><th>設定ジングル</th><th>状態</th><th>操作</th></tr></thead><tbody>' + jingleRowsHtml + '</tbody></table>' +
    '</div>';
  })();

  const ucal =
    unifiedCalData && unifiedCalData.month === unifiedCalMonth
      ? unifiedCalData
      : (rawGa.unifiedCalendar && rawGa.unifiedCalendar.month === unifiedCalMonth
          ? rawGa.unifiedCalendar
          : rawGa.unifiedCalendar || {
              month: unifiedCalMonth,
              year: Number(unifiedCalMonth.slice(0, 4)) || new Date().getFullYear(),
              monthNum: Number(unifiedCalMonth.slice(5, 7)) || (new Date().getMonth() + 1),
              daysInMonth: 31,
              firstWeekday: 0,
              itemsByDate: {},
              dailyIftttRules: [],
              counts: { event: 0, birthday: 0, countdown: 0, announcement: 0, ifttt: 0 },
            });
  const ucalCounts = ucal.totalCounts || ucal.counts || {};
  const ucalTotalItems =
    (ucalCounts.event || 0) +
    (ucalCounts.birthday || 0) +
    (ucalCounts.countdown || 0) +
    (ucalCounts.announcement || 0) +
    (ucalCounts.ifttt || 0);

  const unifiedCalendarSectionHtml = (() => {
    const typeMeta = {
      event: { icon: "📅", label: "イベント", color: "#3b82f6" },
      birthday: { icon: "🎂", label: "誕生日", color: "#ec4899" },
      countdown: { icon: "⏳", label: "カウントダウン", color: "#f59e0b" },
      announcement: { icon: "📣", label: "予約投稿", color: "#8b5cf6" },
      ifttt: { icon: "⏰", label: "定時IFTTT", color: "#10b981" },
    };
    const todayIso = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (!unifiedCalSelectedDate || !unifiedCalSelectedDate.startsWith(ucal.month + "-")) {
      unifiedCalSelectedDate = todayIso.startsWith(ucal.month + "-")
        ? todayIso
        : (ucal.month + "-01");
    }

    const filterButtons = [
      { key: "all", label: "すべて (" + ucalTotalItems + ")" },
      { key: "event", label: "📅 イベント (" + (ucalCounts.event || 0) + ")" },
      { key: "birthday", label: "🎂 誕生日 (" + (ucalCounts.birthday || 0) + ")" },
      { key: "countdown", label: "⏳ カウントダウン (" + (ucalCounts.countdown || 0) + ")" },
      { key: "announcement", label: "📣 予約投稿 (" + (ucalCounts.announcement || 0) + ")" },
      { key: "ifttt", label: "⏰ 定時IFTTT (" + (ucalCounts.ifttt || 0) + ")" },
    ].map((f) =>
      '<button type="button" class="' + (unifiedCalFilter === f.key ? "active" : "") + '" onclick="setUnifiedCalFilter(\\'' + f.key + '\\')">' + f.label + '</button>',
    ).join("");

    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    const headerCells = weekdays.map((w, idx) =>
      '<div style="text-align:center;font-size:0.78rem;font-weight:700;padding:4px 0;color:' + (idx === 0 ? "#f87171" : idx === 6 ? "#60a5fa" : "var(--muted)") + '">' + w + '</div>',
    ).join("");

    const cells = [];
    for (let i = 0; i < (ucal.firstWeekday || 0); i++) {
      cells.push('<div style="min-height:76px;border-radius:6px;background:rgba(128,128,128,0.04)"></div>');
    }
    const dailyIftttCount = (ucal.dailyIftttRules || []).length;
    for (let day = 1; day <= (ucal.daysInMonth || 31); day++) {
      const dd = String(day).padStart(2, "0");
      const iso = ucal.month + "-" + dd;
      const rawItems = (ucal.itemsByDate && ucal.itemsByDate[iso]) || [];
      const filteredItems = unifiedCalFilter === "all"
        ? rawItems
        : rawItems.filter((it) => it.type === unifiedCalFilter);
      const showIftttBadge = dailyIftttCount > 0 && (unifiedCalFilter === "all" || unifiedCalFilter === "ifttt");
      const isToday = iso === todayIso;
      const isSelected = iso === unifiedCalSelectedDate;
      const pills = filteredItems.slice(0, 3).map((it) => {
        const tm = typeMeta[it.type] || { icon: "•", color: "#64748b" };
        return '<div style="font-size:0.7rem;line-height:1.25;padding:1px 4px;margin-top:2px;border-radius:4px;background:' + tm.color + '22;border-left:2px solid ' + tm.color + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
          tm.icon + ' ' + esc(it.title) +
        '</div>';
      }).join("");
      const moreHtml = filteredItems.length > 3
        ? '<div class="muted" style="font-size:0.68rem;margin-top:1px">+' + (filteredItems.length - 3) + '件</div>'
        : "";
      const iftttMini = showIftttBadge
        ? '<div style="font-size:0.66rem;color:#10b981;margin-top:2px">⏰ 毎日×' + dailyIftttCount + '</div>'
        : "";
      cells.push(
        '<div onclick="selectUnifiedCalDate(\\'' + iso + '\\')" style="min-height:78px;padding:4px 5px;border-radius:6px;cursor:pointer;border:1px solid ' +
        (isSelected ? "var(--accent)" : isToday ? "#f59e0b" : "var(--border)") +
        ';background:' + (isSelected ? "rgba(88,166,255,0.12)" : "var(--bg)") + ';overflow:hidden">' +
          '<div style="display:flex;justify-content:space-between;align-items:center">' +
            '<span style="font-size:0.78rem;font-weight:' + (isToday || isSelected ? "800" : "600") + ';color:' + (isToday ? "#f59e0b" : "inherit") + '">' + day + '</span>' +
            (filteredItems.length > 0 ? '<span class="muted" style="font-size:0.68rem">' + filteredItems.length + '</span>' : '') +
          '</div>' +
          pills + moreHtml + iftttMini +
        '</div>',
      );
    }

    const selRawItems = (ucal.itemsByDate && ucal.itemsByDate[unifiedCalSelectedDate]) || [];
    const selItems = unifiedCalFilter === "all"
      ? selRawItems
      : selRawItems.filter((it) => it.type === unifiedCalFilter);
    const selListHtml = selItems.length === 0
      ? '<div class="muted" style="margin-bottom:8px">この日の予定はありません。下のフォームからそのまま新規登録できます。</div>'
      : selItems.map((it) => {
          const tm = typeMeta[it.type] || { icon: "•", label: it.type, color: "#64748b" };
          return '<div style="padding:8px 10px;border-radius:6px;border-left:3px solid ' + tm.color + ';background:var(--bg);margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<div>' +
              '<span class="badge" style="border-color:' + tm.color + '">' + tm.icon + ' ' + tm.label + '</span> ' +
              (it.time ? '<code>' + esc(it.time) + '</code> ' : '') +
              '<strong>' + esc(it.title) + '</strong>' +
              (it.detail ? ' <span class="muted">(' + esc(it.detail) + ')</span>' : '') +
            '</div>' +
            '<div class="muted" style="font-size:0.78rem">' +
              (it.guildName ? esc(it.guildName) : '') +
              (it.channelId ? ' / ' + esc(getChannelLabel(it.channelId)) : '') +
            '</div>' +
          '</div>';
        }).join("");

    const dailyIftttHtml = (ucal.dailyIftttRules || []).length > 0 && (unifiedCalFilter === "all" || unifiedCalFilter === "ifttt")
      ? '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border)">' +
          '<div style="font-size:0.8rem;font-weight:700;margin-bottom:4px">⏰ 毎日定時実行 IFTTT ルール（' + ucal.dailyIftttRules.length + '件）</div>' +
          ucal.dailyIftttRules.map((r) =>
            '<div style="font-size:0.8rem;margin-bottom:3px"><code>' + esc(r.time) + '</code> <strong>' + esc(r.name) + '</strong> <span class="muted">(' + esc(r.guildName) + ' / ' + esc(r.actionType) + ')</span></div>',
          ).join("") +
        '</div>'
      : "";

    const selParts = unifiedCalSelectedDate.split("-");
    const selLabel = selParts.length === 3 ? (selParts[0] + "年" + Number(selParts[1]) + "月" + Number(selParts[2]) + "日") : unifiedCalSelectedDate;

    return '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
        '<h2>📅 統合イベントカレンダー（' + ucal.year + '年' + ucal.monthNum + '月）</h2>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<button type="button" onclick="changeUnifiedCalMonth(-1)">◀ 先月</button>' +
          '<button type="button" onclick="changeUnifiedCalMonth(0)">今月</button>' +
          '<button type="button" onclick="changeUnifiedCalMonth(1)">来月 ▶</button>' +
          '<input type="month" value="' + esc(ucal.month) + '" onchange="jumpUnifiedCalMonth(this.value)" style="padding:4px 8px" title="年月を直接選択" />' +
        '</div>' +
      '</div>' +
      '<div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">' + filterButtons + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px">' + headerCells + cells.join("") + '</div>' +
    '</div>' +
    '<div class="card">' +
      '<h2>📌 ' + esc(selLabel) + ' の予定詳細 ＆ クイック新規登録</h2>' +
      selListHtml +
      dailyIftttHtml +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">' +
        '<div style="font-size:0.84rem;font-weight:700;margin-bottom:8px">➕ ' + esc(selLabel) + ' にクイック登録</div>' +
        '<div class="row" style="margin-bottom:6px;flex-wrap:wrap">' +
          '<strong style="font-size:0.8rem;min-width:110px">📅 イベント:</strong>' +
          buildChannelPicker("ucal-ev-ch", "通知チャンネル") +
          '<input id="ucal-ev-title" placeholder="イベント名" style="flex:1;min-width:140px" />' +
          '<input id="ucal-ev-time" type="time" value="21:00" style="width:105px" />' +
          '<button type="button" onclick="quickAddCalEvent(\\'' + esc(unifiedCalSelectedDate) + '\\')">＋ 追加</button>' +
        '</div>' +
        '<div class="row" style="margin-bottom:6px;flex-wrap:wrap">' +
          '<strong style="font-size:0.8rem;min-width:110px">⏳ カウントダウン:</strong>' +
          buildChannelPicker("ucal-cd-ch", "通知チャンネル") +
          '<input id="ucal-cd-title" placeholder="記念日・発売日など" style="flex:1;min-width:140px" />' +
          '<button type="button" onclick="quickAddCalCountdown(\\'' + esc(unifiedCalSelectedDate) + '\\')">＋ 追加</button>' +
        '</div>' +
        '<div class="row" style="flex-wrap:wrap">' +
          '<strong style="font-size:0.8rem;min-width:110px">🎂 誕生日:</strong>' +
          '<select id="ucal-bd-guild" style="min-width:150px">' + guildOpts + '</select>' +
          '<input id="ucal-bd-name" placeholder="お祝い対象の名前" style="flex:1;min-width:140px" />' +
          '<button type="button" onclick="quickAddCalBirthday(\\'' + esc(unifiedCalSelectedDate) + '\\')">＋ 追加</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  })();

  const subTabBarHtml =
    '<div id="guildadmin-subtabs" class="subtabs" role="tablist" aria-label="サーバー管理・投稿カテゴリ">' +
      '<button type="button" role="tab" aria-selected="' + (guildAdminSubTab === "settings") + '" class="subtab-btn' + (guildAdminSubTab === "settings" ? " active" : "") + '" onclick="setGuildAdminSubTab(\\'settings\\')">🛡️ 基本設定・権限<span class="subtab-badge">' + coveragePct + '%</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (guildAdminSubTab === "calendar") + '" class="subtab-btn' + (guildAdminSubTab === "calendar" ? " active" : "") + '" onclick="setGuildAdminSubTab(\\'calendar\\')">📅 統合カレンダー<span class="subtab-badge">' + ucalTotalItems + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (guildAdminSubTab === "vcmixer") + '" class="subtab-btn' + (guildAdminSubTab === "vcmixer" ? " active" : "") + '" onclick="setGuildAdminSubTab(\\'vcmixer\\')">🎙️ VCミキサー<span class="subtab-badge">' + (activeVcCount + activePomoCount) + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (guildAdminSubTab === "community") + '" class="subtab-btn' + (guildAdminSubTab === "community" ? " active" : "") + '" onclick="setGuildAdminSubTab(\\'community\\')">🎂 コミュニティ（誕生日・意見箱・名言）<span class="subtab-badge">' + (g.birthdays.length + sugStats.pendingCount) + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (guildAdminSubTab === "events") + '" class="subtab-btn' + (guildAdminSubTab === "events" ? " active" : "") + '" onclick="setGuildAdminSubTab(\\'events\\')">📣 投稿・イベント・パネル<span class="subtab-badge">' + (g.events.length + openPollCount) + '</span></button>' +
      '<button type="button" role="tab" aria-selected="' + (guildAdminSubTab === "all") + '" class="subtab-btn' + (guildAdminSubTab === "all" ? " active" : "") + '" onclick="setGuildAdminSubTab(\\'all\\')">📋 すべて表示</button>' +
    '</div>';

  const bodyHtml =
    guildAdminSubTab === "settings"
      ? settingsSectionHtml
      : guildAdminSubTab === "calendar"
        ? unifiedCalendarSectionHtml
        : guildAdminSubTab === "vcmixer"
          ? vcMixerSectionHtml
          : guildAdminSubTab === "community"
            ? communitySectionHtml
            : guildAdminSubTab === "events"
              ? eventsSectionHtml
              : settingsSectionHtml + unifiedCalendarSectionHtml + vcMixerSectionHtml + communitySectionHtml + eventsSectionHtml;

  return subTabBarHtml + bodyHtml;
}

function renderWebDj() {
  const rawGa = state.guildadmin;
  if (!rawGa) return '<div class="muted">読み込み中...</div>';
  const vcMixerData = rawGa.vcMixer || { sfxPresets: [], ambientPresets: [], guilds: [] };
  const mixerGuilds = globalGuildFilter
    ? (vcMixerData.guilds || []).filter((x) => isInGlobalGuild(x.guildId))
    : (vcMixerData.guilds || []);
  const activeMixerGuild =
    mixerGuilds.find((x) => x.guildId === vcMixerGuildId) ||
    mixerGuilds.find((x) => x.music?.current) ||
    mixerGuilds.find((x) => x.ttsSession) ||
    mixerGuilds[0] ||
    null;
  if (activeMixerGuild && vcMixerGuildId !== activeMixerGuild.guildId) {
    vcMixerGuildId = activeMixerGuild.guildId;
  }
  if (!activeMixerGuild) {
    return '<div class="card"><h2>🎵 Web DJ ブース（/music 音楽プレイヤー＆キュー管理）</h2><div class="muted">管理対象のサーバーがまだありません。</div></div>';
  }
  const mg = activeMixerGuild;
  const gidEsc = esc(mg.guildId);
  const isConnected = Boolean(mg.ttsSession);
  const guildSelectHtml =
    '<select id="vcm-guild" onchange="vcMixerGuildId=this.value;vcMixerSelectedVcId=\\'\\';render()" style="min-width:190px">' +
    mixerGuilds.map((x) =>
      '<option value="' + esc(x.guildId) + '"' + (x.guildId === mg.guildId ? " selected" : "") + '>' +
      (x.music?.current ? "🎵 " : x.ttsSession ? "🟢 " : "⚪ ") + esc(x.guildName) +
      '</option>',
    ).join("") +
    '</select>';
  const guildVcs = (state.overview?.voiceChannels || []).filter((c) => c.guildId === mg.guildId);
  const currentVcId = mg.ttsSession?.voiceChannelId || "";
  const effectiveVcId =
    (vcMixerSelectedVcId && guildVcs.some((c) => c.id === vcMixerSelectedVcId) ? vcMixerSelectedVcId : "") ||
    (currentVcId && guildVcs.some((c) => c.id === currentVcId) ? currentVcId : "") ||
    (guildVcs[0]?.id || "");
  const vcJoinControlHtml = guildVcs.length > 0
    ? '<select id="vcm-vc-select" onchange="vcMixerSelectedVcId=this.value" style="min-width:140px;max-width:210px" title="接続先のボイスチャンネル">' +
        guildVcs.map((c) =>
          '<option value="' + esc(c.id) + '"' + (c.id === effectiveVcId ? " selected" : "") + '>🔊 ' + esc(c.name) + '</option>',
        ).join("") +
      '</select>' +
      '<button type="button" class="' + (isConnected ? "" : "primary") + '" ' + (vcMixerJoiningVc ? 'disabled ' : '') + 'onclick="vcMixerJoinVc(\\'' + gidEsc + '\\',\\'vcm-vc-select\\')">' +
        (vcMixerJoiningVc ? '⏳ 接続中...' : (isConnected ? '🔀 VC移動' : '🔊 VC接続')) +
      '</button>'
    : '';

  const mState = mg.music || {
    current: null,
    queue: [],
    paused: false,
    loopMode: "off",
    volumePct: 40,
    elapsedSec: 0,
    activeDurationSec: 0,
    effect: "normal",
    history: [],
    sleepTimer: { mode: "off", endsAtMs: null, leaveVc: false },
  };
  const mVol = mState.volumePct ?? 40;
  const mEffect = mState.effect || "normal";
  const mSleep = mState.sleepTimer || { mode: "off", endsAtMs: null, leaveVc: false };
  const mDur = Math.max(1, mState.activeDurationSec || mState.current?.durationSec || 1);
  const mElapsed = computeLiveMusicElapsedSec(mState);
  const fmtSec = (sec) => {
    const s = Math.max(0, Math.round(sec || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const svgPlay = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.8c0-1.1 1.2-1.8 2.2-1.2l10.6 6.7c.9.6.9 1.9 0 2.4L9.7 19.4c-1 .6-2.2-.1-2.2-1.2V4.8z"/></svg>';
  const svgPause = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.5" height="15" rx="1.5"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.5"/></svg>';
  const svgPrev = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4.5" y="5" width="2.5" height="14" rx="1.2"/><path d="M18.5 5.6c0-1-1.1-1.6-2-1.1l-8.4 5.4c-.8.5-.8 1.7 0 2.2l8.4 5.4c.9.5 2-.1 2-1.1V5.6z"/></svg>';
  const svgSkip = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.5 5.6c0-1 1.1-1.6 2-1.1l8.4 5.4c.8.5.8 1.7 0 2.2l-8.4 5.4c-.9.5-2-.1-2-1.1V5.6z"/><rect x="17" y="5" width="2.5" height="14" rx="1.2"/></svg>';
  const svgShuffle = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>';
  const svgLoop = mState.loopMode === "track"
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><text x="12" y="15" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">1</text></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';
  const svgFx = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/></svg>';
  const svgEq = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><circle cx="4" cy="12" r="2"/><circle cx="12" cy="10" r="2"/><circle cx="20" cy="14" r="2"/></svg>';
  const svgSleep = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const svgAutoDuck = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"/><path d="M8 7v10"/><path d="M16 7v10"/><path d="M4 10v4"/><path d="M20 10v4"/></svg>';
  const svgNorm = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/><path d="M5 14l4-4 4 4 6-6"/></svg>';
  const svgStop = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';
  const mLoopTitle = mState.loopMode === "track" ? "1曲ループ中（クリックで全曲ループ）" : mState.loopMode === "queue" ? "全曲ループ中（クリックでOFF）" : "ループOFF（クリックで1曲ループ）";
  const mEffectNames = { normal: "標準", nightcore: "Nightcore", lofi: "Lo-Fi", bass: "重低音", vaporwave: "チル", hall: "ライブ会場", underwater: "水中", karaoke: "カラオケ", radio: "ラジオ" };
  const mEqObj = mState.eq || { bands: [0,0,0,0,0,0,0,0,0,0], q: 1.4, bassDb: 0, midDb: 0, trebleDb: 0 };
  const mEqBands = Array.isArray(mEqObj.bands) && mEqObj.bands.length === 10 ? mEqObj.bands : [0,0,0,0,0,0,0,0,0,0];
  const mEqQ = Number(mEqObj.q || 1.4);
  const mEqFlat = mEqBands.every((g) => !Number(g || 0));
  const fmtDb = (v) => (Number(v || 0) > 0 ? "+" + Number(v) : String(Number(v || 0))) + "dB";
  const mEqBadge = mEqFlat ? "フラット" : ("10Band Q" + mEqQ.toFixed(1));
  const sleepRemainMinTop = mSleep.mode === "duration" && mSleep.endsAtMs
    ? Math.max(1, Math.ceil((mSleep.endsAtMs - Date.now()) / 60000))
    : null;
  const mSleepLabel = mSleep.mode === "off"
    ? "OFF"
    : mSleep.mode === "after_track"
      ? "今の曲で終了"
      : mSleep.mode === "after_queue"
        ? "キュー終了後"
        : "あと" + sleepRemainMinTop + "分";
  const mAutoDuck = mState.autoDuck || { enabled: false, holdSec: 2, active: false, speakerCount: 0 };
  const mAutoDuckLabel = !mAutoDuck.enabled
    ? "OFF"
    : mAutoDuck.active
      ? "減音中 (" + mAutoDuck.holdSec + "秒復帰)"
      : "ON (" + mAutoDuck.holdSec + "秒復帰)";
  const inlineSettingsPanelHtml = (() => {
    const fxOpen = vcMusicPanelSection === "effect";
    const eqOpen = vcMusicPanelSection === "eq";
    const pitchOpen = vcMusicPanelSection === "pitch";
    const slOpen = vcMusicPanelSection === "sleep";
    const adOpen = vcMusicPanelSection === "autoduck";
    const mPitch = Number(mState.pitchSemitones || 0);
    const mPitchLabel = mPitch === 0 ? "原曲" : (mPitch > 0 ? "+" + mPitch : String(mPitch));
    const svgPitch = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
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
        '<span id="vcm-eq-b' + idx + '" class="dj-eq-val">' + (n > 0 ? "+" + n : String(n)) + '</span>' +
        '<input class="dj-eq-vrange" type="range" min="-12" max="12" step="1" value="' + n + '" aria-label="' + label + 'Hz" ' +
          'oninput="const el=document.getElementById(\\'vcm-eq-b' + idx + '\\');if(el){const v=Number(this.value);el.textContent=v>0?\\'+\\'+v:String(v);}" ' +
          'onchange="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'eq\\',{bandIndex:' + idx + ',gainDb:Number(this.value)})" />' +
        '<span class="dj-eq-freq">' + label + '</span>' +
      '</div>';
    };
    const leaveChk = 'document.getElementById(\\'vcm-sleep-leave\\')?.checked';
    const mHall = mState.hall || { reverbPct: 60, roomSizePct: 60, widthPct: 60 };
    const hallSlider = (key, label, val) =>
      '<label style="display:inline-flex;align-items:center;gap:6px;font-size:0.74rem">' +
        '<span class="muted" style="min-width:72px">' + label + '</span>' +
        '<input type="range" min="0" max="100" step="5" value="' + Number(val ?? 60) + '" style="width:110px" ' +
          'oninput="const el=document.getElementById(\\'vcm-hall-' + key + '\\');if(el)el.textContent=this.value+\\'%\\';" ' +
          'onchange="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'hall_settings\\',{' + key + ':Number(this.value)})" />' +
        '<strong id="vcm-hall-' + key + '" style="min-width:34px;font-variant-numeric:tabular-nums">' + Number(val ?? 60) + '%</strong>' +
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
              return '<button type="button" class="' + (isAct ? 'active' : '') + '" style="padding:2px 8px;font-size:0.73rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'hall_settings\\',{reverbPct:' + rv + ',roomSizePct:' + rm + ',widthPct:' + wd + '})">' + lbl + '</button>';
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
              ["normal", "🎵 標準"],
              ["nightcore", "⚡ Nightcore (1.2x)"],
              ["lofi", "🌙 Lo-Fi (0.85x)"],
              ["bass", "🔊 重低音 (Bass)"],
              ["vaporwave", "🌊 チル・リバーブ"],
              ["hall", "🏟️ ライブ会場"],
              ["underwater", "🌌 水中"],
              ["karaoke", "🔇 ボーカルカット"],
              ["radio", "📻 ラジオ / 喫茶店"],
            ].map(([k, lbl]) => '<button type="button" class="' + (mEffect === k ? 'active' : '') + '" style="padding:3px 9px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'effect\\',{effect:\\'' + k + '\\'})">' + lbl + '</button>').join("") +
          '</div>' +
          hallCustomHtml +
        '</div>'
      : eqOpen
        ? '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22)">' +
            '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:6px">' +
              eqPresets.map(([lbl, arr]) => {
                const isAct = arr.every((v, i) => Number(mEqBands[i] || 0) === v);
                return '<button type="button" class="' + (isAct ? 'active' : '') + '" style="padding:3px 9px;font-size:0.74rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'eq\\',{bands:[' + arr.join(",") + ']})">' + lbl + '</button>';
              }).join("") +
            '</div>' +
            '<div class="row" style="justify-content:center;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:8px">' +
              '<span class="muted" style="font-size:0.73rem">パライコ Q値（帯域幅）:</span>' +
              [[0.7, "ワイド (0.7)"], [1.4, "標準 (1.4)"], [2.8, "シャープ (2.8)"], [4.0, "鋭角 (4.0)"]].map(([qv, ql]) =>
                '<button type="button" class="' + (Math.abs(mEqQ - qv) < 0.05 ? 'active' : '') + '" style="padding:2px 8px;font-size:0.72rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'eq\\',{q:' + qv + '})">' + ql + '</button>'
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
                [-4, -2, -1, 0, 1, 2, 4].map((st) => '<button type="button" class="' + (mPitch === st ? 'active' : '') + '" style="padding:3px 8px;font-size:0.75rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'pitch\\',{semitones:' + st + '})">' + (st === 0 ? '原曲 (0)' : (st > 0 ? '+' + st : String(st))) + '</button>').join("") +
              '</div>' +
              '<div class="row" style="align-items:center;gap:8px;flex-wrap:wrap">' +
                '<span class="muted" style="font-size:0.74rem">-6 半音</span>' +
                '<input type="range" min="-6" max="6" step="1" value="' + mPitch + '" style="width:200px" oninput="const el=document.getElementById(\\'vcm-pitch-val\\');if(el){const n=Number(this.value);el.textContent=n===0?\\'原曲 (±0)\\':(n>0?\\'+\\'+n:String(n))+\\' 半音\\';}" onchange="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'pitch\\',{semitones:Number(this.value)})" />' +
                '<span class="muted" style="font-size:0.74rem">+6 半音</span>' +
                '<strong id="vcm-pitch-val" style="font-size:0.78rem;min-width:68px;font-variant-numeric:tabular-nums">' + (mPitch === 0 ? '原曲 (±0)' : (mPitch > 0 ? '+' + mPitch : String(mPitch)) + ' 半音') + '</strong>' +
              '</div>' +
            '</div>'
        : slOpen
          ? '<div class="row" style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22);flex-wrap:wrap;gap:5px;align-items:center">' +
              '<button type="button" class="' + (mSleep.mode === 'off' ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'sleep_timer\\',{mode:\\'off\\'})">OFF</button>' +
              '<button type="button" class="' + (mSleep.mode === 'after_track' ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'sleep_timer\\',{mode:\\'after_track\\',leaveVc:Boolean(' + leaveChk + ')})">今の曲で終了</button>' +
              '<button type="button" class="' + (mSleep.mode === 'after_queue' ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'sleep_timer\\',{mode:\\'after_queue\\',leaveVc:Boolean(' + leaveChk + ')})">キュー終了後</button>' +
              [15, 30, 60].map((min) => '<button type="button" style="padding:3px 8px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'sleep_timer\\',{mode:\\'duration\\',minutes:' + min + ',leaveVc:Boolean(' + leaveChk + ')})">' + min + '分後</button>').join("") +
              '<label style="font-size:0.76rem;display:inline-flex;align-items:center;gap:4px;margin-left:4px"><input id="vcm-sleep-leave" type="checkbox"' + (mSleep.leaveVc ? ' checked' : '') + ' /> 終了時VC退出</label>' +
            '</div>'
          : adOpen
            ? '<div class="row" style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.22);flex-wrap:wrap;gap:6px;align-items:center">' +
                '<button type="button" class="' + (mAutoDuck.enabled ? 'active' : '') + '" style="padding:3px 10px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'auto_duck\\',{enabled:' + (!mAutoDuck.enabled) + '})">' + (mAutoDuck.enabled ? '🟢 VC発話連動 ON' : '⚪ VC発話連動 OFF') + '</button>' +
                '<span class="muted" style="font-size:0.75rem;margin-left:4px">無音後の自動復帰:</span>' +
                [1, 2, 3, 5].map((sec) => '<button type="button" class="' + (mAutoDuck.holdSec === sec ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'auto_duck\\',{enabled:true,holdSec:' + sec + '})">' + sec + '秒</button>').join("") +
                '<span class="muted" style="font-size:0.73rem;margin-left:4px">※ VC で誰かが話している間だけ自動で音量を下げます</span>' +
              '</div>'
            : '';
    return '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(128,128,128,0.2)">' +
      '<div class="row" style="justify-content:center;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="' + (fxOpen || mEffect !== 'normal' ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMusicPanelSection=(vcMusicPanelSection===\\'effect\\'?\\'\\':\\'effect\\');render()">' + svgFx + '<span>エフェクト: ' + (mEffectNames[mEffect] || mEffect) + '</span></button>' +
        '<button type="button" class="' + (eqOpen || !mEqFlat ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMusicPanelSection=(vcMusicPanelSection===\\'eq\\'?\\'\\':\\'eq\\');render()">' + svgEq + '<span>EQ: ' + mEqBadge + '</span></button>' +
        '<button type="button" class="' + (pitchOpen || mPitch !== 0 ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMusicPanelSection=(vcMusicPanelSection===\\'pitch\\'?\\'\\':\\'pitch\\');render()" title="再生速度を変えずに音程（キー）を ±6 半音調整します">' + svgPitch + '<span>キー: ' + mPitchLabel + '</span></button>' +
        '<button type="button" class="' + (slOpen || mSleep.mode !== 'off' ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMusicPanelSection=(vcMusicPanelSection===\\'sleep\\'?\\'\\':\\'sleep\\');render()">' + svgSleep + '<span>スリープ: ' + mSleepLabel + '</span></button>' +
        '<button type="button" class="' + (adOpen || mAutoDuck.enabled ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMusicPanelSection=(vcMusicPanelSection===\\'autoduck\\'?\\'\\':\\'autoduck\\');render()" title="VC で誰かが話すと自動で音量を下げ、無音後に自動復帰します">' + svgAutoDuck + '<span>自動減音: ' + mAutoDuckLabel + '</span></button>' +
        '<button type="button" class="' + (mState.normalizeVolume ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'normalize\\')" title="曲ごとの音量差を自動で揃えます（任意のエフェクト・EQ と併用可能）">' + svgNorm + '<span>' + (mState.normalizeVolume ? '音量均一化 ON' : '音量均一化 OFF') + '</span></button>' +
        '<button type="button" class="' + (vcMusicUpNextEnabled ? 'active' : '') + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMixerToggleUpNext(\\'' + gidEsc + '\\')" title="再生中の曲に合う次の3曲をAIが自動提案します（OFFでAPI消費ゼロ）"><span>✨ ' + (vcMusicUpNextEnabled ? 'おすすめ ON' : 'おすすめ OFF') + '</span></button>' +
        '<button type="button" class="danger" ' + (!mState.current && (mState.queue || []).length === 0 ? 'disabled ' : '') + 'style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;font-size:0.75rem" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'stop\\')">' + svgStop + '<span>停止＆キュー消去</span></button>' +
      '</div>' +
      detailHtml +
    '</div>';
  })();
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
        buildGlassVizHtml("vcm-glass-viz", mState.current, mElapsed, mDur, mState.paused) +
        '<div id="vcm-react-layer" class="dj-react-layer" aria-hidden="true"></div>' +
        '<div class="dj-glass-content">' +
        '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;margin-bottom:8px;gap:10px">' +
          '<div style="display:flex;align-items:center;gap:10px;min-width:0">' +
            (mState.current.thumbnail
              ? '<img class="dj-glass-art" src="' + esc(mState.current.thumbnail) + '" referrerpolicy="no-referrer" alt="" />'
              : '<div class="dj-glass-art-fallback">🎵</div>') +
            '<div style="min-width:0">' +
              '<div><span class="badge ' + (mState.paused ? "warn" : "ok") + '">' + (mState.paused ? "一時停止中" : "再生中") + '</span> ' +
              '<strong>' + esc(mState.current.title) + '</strong></div>' +
              '<div class="muted" style="font-size:0.8rem">' + esc(mState.current.artist) + (mState.current.requestedBy ? ' <span class="badge" style="margin-left:4px;font-size:0.7rem">🙋 ' + esc(mState.current.requestedBy) + '</span>' : '') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="row" style="align-items:center;gap:6px;flex-shrink:0">' +
            '<span class="muted" style="font-size:0.8rem">' + esc(mState.current.sourceLabel) + '</span>' +
            (() => {
              const curFav = (mg.favorites || []).some((f) =>
                (f.url && mState.current.url && f.url === mState.current.url) ||
                (String(f.title || "").toLowerCase() === String(mState.current.title || "").toLowerCase() &&
                  String(f.artist || "").toLowerCase() === String(mState.current.artist || "").toLowerCase()),
              );
              return '<button type="button" class="' + (curFav ? 'active' : '') + '" style="padding:3px 9px;font-size:0.76rem" title="' + (curFav ? 'お気に入り解除' : 'お気に入りに登録') + '" onclick="vcMixerToggleCurrentFavorite(\\'' + gidEsc + '\\')">' + (curFav ? '⭐ お気に入り済み' : '☆ お気に入り') + '</button>';
            })() +
            '<button type="button" style="padding:3px 9px;font-size:0.76rem" ' + (vcMusicLyricsLoading ? 'disabled ' : '') + 'onclick="vcMixerFetchTrackLyrics(\\'' + gidEsc + '\\',false)">' + (vcMusicLyricsLoading ? '⏳ 取得中...' : '📝 歌詞') + '</button>' +
            '<button type="button" style="padding:3px 9px;font-size:0.76rem" ' + (vcMusicTriviaLoading ? 'disabled ' : '') + 'onclick="vcMixerFetchTrackTrivia(\\'' + gidEsc + '\\',false)">' + (vcMusicTriviaLoading ? '⏳ 生成中...' : '📖 曲の解説') + '</button>' +
            '<button type="button" class="' + (vcMusicUpNextEnabled ? 'active' : '') + '" style="padding:3px 9px;font-size:0.76rem" onclick="vcMixerToggleUpNext(\\'' + gidEsc + '\\')" title="AI次の1曲おすすめをON/OFF">' + (vcMusicUpNextEnabled ? '✨ おすすめ ON' : '✨ おすすめ OFF') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="row" style="align-items:center;gap:8px;flex-wrap:nowrap;margin-bottom:8px">' +
          '<span id="vcm-seek-cur" class="muted" style="font-size:0.78rem;min-width:38px;text-align:right;font-variant-numeric:tabular-nums">' + fmtSec(mElapsed) + '</span>' +
          '<input id="vcm-seek-bar" type="range" min="0" max="' + mDur + '" step="1" value="' + mElapsed + '" style="flex:1" onpointerdown="vcMusicSeeking=true" onpointerup="vcMusicSeeking=false" onblur="vcMusicSeeking=false" oninput="vcMusicSeeking=true;const el=document.getElementById(\\'vcm-seek-cur\\');if(el){const s=Number(this.value);el.textContent=Math.floor(s/60)+\\':\\'+String(s%60).padStart(2,\\'0\\');}" onchange="vcMusicSeeking=false;vcMixerMusicControl(\\'' + gidEsc + '\\',\\'seek\\',{seconds:Number(this.value)})" />' +
          '<span class="muted" style="font-size:0.78rem;min-width:38px;font-variant-numeric:tabular-nums">' + fmtSec(mDur) + '</span>' +
        '</div>' +
        '<div class="row" style="justify-content:center;align-items:center;gap:10px;flex-wrap:wrap">' +
          '<button type="button" ' + ((mState.queue || []).length < 2 ? 'disabled ' : '') + 'title="待機キューをシャッフル" aria-label="シャッフル" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'shuffle\\')">' + svgShuffle + '</button>' +
          '<button type="button" title="頭出し / 前の曲へ戻る" aria-label="戻る" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'previous\\')">' + svgPrev + '</button>' +
          '<button type="button" class="primary" title="' + (mState.paused ? '再生を再開' : '一時停止') + '" aria-label="' + (mState.paused ? '再生' : '一時停止') + '" style="display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;padding:0;border-radius:50%" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'pause\\')">' + (mState.paused ? svgPlay : svgPause) + '</button>' +
          '<button type="button" title="次の曲へスキップ" aria-label="スキップ" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'skip\\')">' + svgSkip + '</button>' +
          '<button type="button" class="' + (mState.loopMode !== 'off' ? 'active' : '') + '" title="' + mLoopTitle + '" aria-label="' + mLoopTitle + '" style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:50%" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'loop\\')">' + svgLoop + '</button>' +
        '</div>' +
        '<div class="dj-react-bar">' +
          '<span class="dj-listener-pill" title="この Web DJ ブースを開いている人数">👀 <span id="vcm-listener-count">' + Math.max(1, Number(mState.listenerCount || 0)) + '</span>人視聴中</span>' +
          ["🔥", "👏", "❤️", "🎵"].map((em) => '<button type="button" class="dj-react-btn" title="全員の画面に ' + em + ' を飛ばす" onclick="vcMixerSendReaction(\\'' + gidEsc + '\\',\\'' + em + '\\')">' + em + '</button>').join("") +
        '</div>' +
        inlineSettingsPanelHtml +
        (() => {
          const curKey = (String(mState.current.title || "").toLowerCase() + "::" + String(mState.current.artist || "").toLowerCase());
          if (!vcMusicTriviaData || vcMusicTriviaData.trackKey !== curKey || !vcMusicTriviaData.card) return "";
          const card = vcMusicTriviaData.card;
          const tagsHtml = (card.moodTags || []).map((t) => '<span class="badge">' + esc(t) + '</span>').join(" ");
          return '<div class="dj-glass-subcard" style="border-color:rgba(16,185,129,0.32)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
              '<div><strong>📖 ミニ解説カード</strong> ' + tagsHtml + (vcMusicTriviaData.cached ? ' <span class="muted" style="font-size:0.72rem">(キャッシュ)</span>' : '') + '</div>' +
              '<div class="row" style="gap:4px">' +
                '<button type="button" style="padding:2px 7px;font-size:0.72rem" ' + (vcMusicTriviaLoading ? 'disabled ' : '') + 'onclick="vcMixerFetchTrackTrivia(\\'' + gidEsc + '\\',true)">🔄 再生成</button>' +
                '<button type="button" style="padding:2px 7px;font-size:0.72rem" onclick="vcMusicTriviaData=null;render()">✕ 閉じる</button>' +
              '</div>' +
            '</div>' +
            '<div style="margin-bottom:4px"><strong>🎵 概要:</strong> ' + esc(card.summary) + '</div>' +
            '<div style="margin-bottom:4px"><strong>🎤 アーティスト:</strong> ' + esc(card.artistNote) + '</div>' +
            '<div style="margin-bottom:4px"><strong>✨ 聴きどころ:</strong> ' + esc(card.highlight) + '</div>' +
            '<div><strong>💡 豆知識:</strong> ' + esc(card.trivia) + '</div>' +
          '</div>';
        })() +
        (() => {
          if (!vcMusicUpNextEnabled) return "";
          const curKey = (String(mState.current.title || "").toLowerCase() + "::" + String(mState.current.artist || "").toLowerCase());
          if (typeof window !== "undefined" && typeof fetch === "function" && activeTab === "webdj" && vcMusicUpNextRequestedKey !== curKey && !vcMusicUpNextLoading) {
            vcMusicUpNextRequestedKey = curKey;
            setTimeout(() => { void vcMixerFetchUpNext(mg.guildId, false); }, 50);
          }
          const matched = vcMusicUpNextData && vcMusicUpNextData.trackKey === curKey && Array.isArray(vcMusicUpNextData.suggestions) && vcMusicUpNextData.suggestions.length > 0;
          if (!matched && !vcMusicUpNextLoading) return "";
          const itemsHtml = matched
            ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:6px;margin-top:6px">' +
                vcMusicUpNextData.suggestions.slice(0, 3).map((s) => {
                  const qEsc = esc(s.query || (s.artist + " " + s.title)).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
                  const lblEsc = esc(s.title).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
                  return '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12)">' +
                    '<div style="min-width:0">' +
                      '<div style="font-weight:600;font-size:0.76rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.title) + '</div>' +
                      '<div class="muted" style="font-size:0.7rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.artist) + (s.reason ? ' · ' + esc(s.reason) : '') + '</div>' +
                    '</div>' +
                    '<button type="button" style="padding:3px 8px;font-size:0.72rem;flex-shrink:0" ' + (!isConnected || vcMusicAdding ? 'disabled ' : '') + 'onclick="vcMixerMusicPlayQuery(\\'' + gidEsc + '\\',\\'' + qEsc + '\\',\\'' + lblEsc + '\\')">➕ 追加</button>' +
                  '</div>';
                }).join("") +
              '</div>'
            : '<div class="muted" style="font-size:0.74rem;margin-top:4px">⏳ 相性の良い次の3曲を選曲中...</div>';
          return '<div class="dj-glass-subcard" style="border-color:rgba(168,85,247,0.32)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;gap:6px">' +
              '<div style="font-size:0.76rem"><strong>✨ AI 次の1曲おすすめ (Up Next)</strong></div>' +
              '<div class="row" style="gap:4px">' +
                '<button type="button" style="padding:2px 7px;font-size:0.7rem" ' + (vcMusicUpNextLoading ? 'disabled ' : '') + 'onclick="vcMixerFetchUpNext(\\'' + gidEsc + '\\',true)">🔄 別の3曲</button>' +
                '<button type="button" style="padding:2px 7px;font-size:0.7rem" onclick="vcMixerToggleUpNext(\\'' + gidEsc + '\\')">OFF</button>' +
              '</div>' +
            '</div>' +
            itemsHtml +
          '</div>';
        })() +
        (() => {
          const curKey = (String(mState.current.title || "").toLowerCase() + "::" + String(mState.current.artist || "").toLowerCase());
          if (!vcMusicLyricsData || vcMusicLyricsData.trackKey !== curKey) return "";
          const lyr = vcMusicLyricsData;
          const links = lyr.searchLinks || {};
          const searchLinksHtml =
            '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' +
              (links.utanet ? '<a href="' + esc(links.utanet) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.75rem;padding:3px 9px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🔍 歌ネットで検索</a>' : '') +
              (links.genius ? '<a href="' + esc(links.genius) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.75rem;padding:3px 9px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🔍 Genius で検索</a>' : '') +
              (links.google ? '<a href="' + esc(links.google) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.75rem;padding:3px 9px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🔍 Google で歌詞検索</a>' : '') +
            '</div>';
          let bodyHtml = "";
          if (lyr.plain) {
            bodyHtml = '<div id="vcm-lyrics-scroll" style="max-height:260px;overflow-y:auto;white-space:pre-wrap;line-height:1.65;font-size:0.82rem;padding:4px 6px">' + esc(lyr.plain) + '</div>';
          } else if (lyr.instrumental) {
            bodyHtml = '<div class="muted" style="font-size:0.8rem">🎼 インストゥルメンタル（歌詞なし）楽曲です。</div>' + searchLinksHtml;
          } else {
            bodyHtml = '<div class="muted" style="font-size:0.8rem">LRCLIB で歌詞が見つかりませんでした。外部歌詞サイトから検索できます：</div>' + searchLinksHtml;
          }
          return '<div class="dj-glass-subcard" style="border-color:rgba(59,130,246,0.32)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
              '<div><strong>📝 歌詞</strong> ' +
                (lyr.plain ? '<span class="badge ok">LRCLIB</span>' : '<span class="badge warn">未ヒット</span>') +
                (lyr.matchedTitle ? ' <span class="muted" style="font-size:0.72rem">(' + esc(lyr.matchedTitle) + (lyr.matchedArtist ? ' / ' + esc(lyr.matchedArtist) : '') + ')</span>' : '') +
              '</div>' +
              '<div class="row" style="gap:4px">' +
                '<button type="button" style="padding:2px 7px;font-size:0.72rem" ' + (vcMusicLyricsLoading ? 'disabled ' : '') + 'onclick="vcMixerFetchTrackLyrics(\\'' + gidEsc + '\\',true)">🔄 再取得</button>' +
                '<button type="button" style="padding:2px 7px;font-size:0.72rem" onclick="vcMusicLyricsData=null;render()">✕ 閉じる</button>' +
              '</div>' +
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
          inlineSettingsPanelHtml +
        '</div>' +
      '</div>';

  const mQueueRowsHtml = (mState.queue || []).length === 0
    ? '<tr><td colspan="4" class="muted">待機キューは空です</td></tr>'
    : mState.queue.map((t, idx) =>
        '<tr draggable="true" style="cursor:grab" ' +
          'ondragstart="vcMusicDragIndex=' + idx + ';this.style.opacity=\\'0.45\\'" ' +
          'ondragend="vcMusicDragIndex=-1;this.style.opacity=\\'1\\'" ' +
          'ondragover="event.preventDefault();this.style.outline=\\'2px solid var(--accent)\\'" ' +
          'ondragleave="this.style.outline=\\'\\'" ' +
          'ondrop="event.preventDefault();this.style.outline=\\'\\';if(vcMusicDragIndex>=0&&vcMusicDragIndex!==' + idx + '){const fi=vcMusicDragIndex;vcMusicDragIndex=-1;vcMixerMusicControl(\\'' + gidEsc + '\\',\\'reorder\\',{fromIndex:fi,toIndex:' + idx + '})}">' +
          '<td style="white-space:nowrap"><span title="ドラッグして順番入れ替え" style="opacity:0.6;margin-right:4px">⠿</span>#' + (idx + 1) + '</td>' +
          '<td><strong>' + esc(t.title) + '</strong> <span class="muted">— ' + esc(t.artist) + '</span>' + (t.requestedBy ? ' <span class="badge" style="font-size:0.68rem">🙋 ' + esc(t.requestedBy) + '</span>' : '') + '</td>' +
          '<td class="muted">' + fmtSec(t.durationSec) + '</td>' +
          '<td class="row" style="gap:4px">' +
            '<button type="button" ' + (idx === 0 ? 'disabled ' : '') + 'onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'move\\',{index:' + idx + ',direction:\\'up\\'})">⬆️</button>' +
            '<button type="button" ' + (idx === mState.queue.length - 1 ? 'disabled ' : '') + 'onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'move\\',{index:' + idx + ',direction:\\'down\\'})">⬇️</button>' +
            '<button type="button" class="danger" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'remove\\',{index:' + idx + '})">🗑️</button>' +
          '</td>' +
        '</tr>',
      ).join("");

  const plList = mg.playlists || [];
  const plRowsHtml = plList.length === 0
    ? '<tr><td colspan="3" class="muted">保存済みプレイリストはまだありません</td></tr>'
    : plList.map((pl) =>
        '<tr>' +
          '<td><strong>' + esc(pl.name) + '</strong> <span class="muted">(' + (pl.queries || []).length + '曲)</span></td>' +
          '<td class="muted" style="font-size:0.78rem">' + esc((pl.queries || []).slice(0, 3).join(" / ")) + ((pl.queries || []).length > 3 ? " …" : "") + '</td>' +
          '<td class="row" style="gap:4px">' +
            '<button type="button" ' + (!isConnected ? 'disabled ' : '') + 'onclick="vcMixerLoadPlaylist(\\'' + gidEsc + '\\',\\'' + esc(pl.id) + '\\')">▶️ 一括投入</button>' +
            '<button type="button" class="danger" onclick="vcMixerDeletePlaylist(\\'' + esc(pl.id) + '\\')">削除</button>' +
          '</td>' +
        '</tr>',
      ).join("");

  const djShareMeta = mg.djShare || null;
  const djShareUrl =
    vcMusicShareUrlByGuild[mg.guildId] ||
    (djShareMeta && djShareMeta.shareUrl) ||
    (djShareMeta && djShareMeta.sharePath
      ? location.origin + djShareMeta.sharePath
      : "");
  if (djShareUrl) {
    vcMusicShareUrlByGuild[mg.guildId] = djShareUrl;
  }
  const djShareBarHtml =
    '<div style="margin-bottom:10px;padding:9px 12px;border-radius:8px;background:rgba(16,185,129,0.07);border:1px solid rgba(16,185,129,0.28)">' +
      '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
        '<div style="font-size:0.8rem">' +
          '<strong>🔗 サーバーメンバー共有リンク</strong> ' +
          (djShareMeta && djShareMeta.active
            ? '<span class="badge ok">有効（無期限）</span>' + (djShareMeta.lastUsedAt ? ' <span class="muted">最終利用: ' + new Date(Number(djShareMeta.lastUsedAt)).toLocaleString("ja-JP") + '</span>' : '')
            : '<span class="badge">未発行</span> <span class="muted">（このサーバーの DJ ブースだけを共有できます）</span>') +
        '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="' + (djShareMeta && djShareMeta.active ? '' : 'primary') + '" style="padding:4px 10px;font-size:0.76rem" ' + (vcMusicShareLoading ? 'disabled ' : '') + 'onclick="vcMixerIssueDjShareLink(\\'' + gidEsc + '\\')">' +
            (vcMusicShareLoading ? '⏳ 発行中...' : (djShareMeta && djShareMeta.active ? '🔄 リンク再発行' : '🔗 共有リンクを発行')) +
          '</button>' +
          (djShareMeta && djShareMeta.active
            ? '<button type="button" class="danger" style="padding:4px 10px;font-size:0.76rem" onclick="vcMixerRevokeDjShareLink(\\'' + gidEsc + '\\')">🚫 共有停止</button>'
            : '') +
        '</div>' +
      '</div>' +
      (djShareUrl
        ? '<div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap;align-items:center">' +
            '<input type="text" readonly value="' + esc(djShareUrl) + '" onclick="this.select()" style="flex:1;min-width:220px;font-family:monospace;font-size:0.76rem" />' +
            '<button type="button" style="padding:4px 10px;font-size:0.76rem" onclick="vcMixerCopyDjShareLink(\\'' + gidEsc + '\\')">📋 コピー</button>' +
            '<a href="' + esc(djShareUrl) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.76rem;padding:4px 10px;border-radius:6px;border:1px solid var(--border);text-decoration:none;color:inherit">🌐 開く</a>' +
          '</div>' +
          '<div class="muted" style="font-size:0.72rem;margin-top:4px">無期限の固定共有リンクです（再発行・共有停止するまで Bot 再起動後もそのまま使えます。他サーバーや管理画面にはアクセスできません）。</div>'
        : (djShareMeta && djShareMeta.active
            ? '<div class="muted" style="font-size:0.72rem;margin-top:6px">※ 旧バージョンで発行したリンクのため URL が保存されていません。一度「🔄 リンク再発行」を押すと常時表示されます。</div>'
            : '')) +
    '</div>';

  return '<div class="card">' +
    '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">' +
      '<h2>🎵 Web DJ ブース（/music 音楽プレイヤー＆キュー管理）</h2>' +
      '<div class="row" style="align-items:center;gap:6px;flex-wrap:wrap">' +
        guildSelectHtml +
        '<span class="badge ' + (isConnected ? "ok" : "warn") + '">' + (isConnected ? "🟢 VC接続中 (" + esc(getChannelLabel(mg.ttsSession.voiceChannelId)) + ")" : "⚪ VC未接続") + '</span>' +
        vcJoinControlHtml +
        (isConnected ? '<button type="button" class="danger" onclick="vcMixerControl(\\'' + gidEsc + '\\',\\'leave\\')">👋 VC切断</button>' : '') +
        '<button type="button" onclick="openGuildAdminSubTab(\\'vcmixer\\')">🎙️ VCミキサーへ</button>' +
      '</div>' +
    '</div>' +
    djShareBarHtml +
    (!isConnected ? '<div class="muted" style="margin-bottom:10px">※ 上のボイスチャンネルを選んで「🔊 VC接続」を押すか、Discord 側で Bot を VC に接続（<code>/dj</code>・<code>/music play</code>・<code>/tts join</code>）すると音楽再生が有効になります。</div>' : '') +
    '<div class="row" style="justify-content:flex-end;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
      '<button id="vcm-music-mute-btn" type="button" class="btn-sm' + (mVol === 0 ? ' active' : '') + '" title="' + (mVol === 0 ? 'ミュート解除' : 'ミュート') + '" aria-label="' + (mVol === 0 ? 'ミュート解除' : 'ミュート') + '" onclick="vcMixerToggleMute(\\'' + gidEsc + '\\')">' + (mVol === 0 ? '🔇' : '🔊') + '</button>' +
      '<span class="muted" style="font-size:0.8rem">音楽音量: <strong id="vcm-music-vol-lbl">' + mVol + '%</strong></span>' +
      '<input id="vcm-music-vol" type="range" min="0" max="100" step="1" value="' + mVol + '" oninput="document.getElementById(\\'vcm-music-vol-lbl\\').textContent=this.value+\\'%\\'" onchange="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'volume\\',{volumePct:Number(this.value)})" style="width:220px;max-width:45vw" />' +
    '</div>' +
    nowPlayingHtml +
    '<div class="row card-head-keep" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">' +
      '<input id="vcm-music-query" placeholder="曲名・アーティスト名・音声URL・YouTube URL を入力..." style="flex:1;min-width:200px" onkeydown="if(event.key===\\'Enter\\'){vcMixerMusicPlay(\\'' + gidEsc + '\\')}" />' +
      '<button type="button" ' + (vcMusicSearching || vcMusicAdding ? 'disabled ' : '') + 'onclick="vcMixerMusicSearchCandidates()">' + (vcMusicSearching ? '⏳ 検索中...' : '🔍 候補検索 (Top 5)') + '</button>' +
      '<button type="button" class="primary" ' + (vcMusicAdding ? 'disabled ' : '') + 'onclick="vcMixerMusicPlay(\\'' + gidEsc + '\\')">' + (vcMusicAdding ? '⏳ 追加中...' : '🎵 再生 / キュー追加') + '</button>' +
    '</div>' +
    (vcMusicAdding
      ? '<div style="margin-bottom:10px;padding:8px 12px;border-radius:8px;background:rgba(96,165,250,0.12);border:1px solid rgba(96,165,250,0.4);font-size:0.8rem;display:flex;align-items:center;gap:8px">' +
          '<span>⏳</span><span><strong>キューへ追加中:</strong> ' + esc(vcMusicAddingLabel || "読み込み中...") + ' <span class="muted">（音声を取得・デコードしています）</span></span>' +
        '</div>'
      : '') +
    (() => {
      if (!vcMusicSearchResults || vcMusicSearchResults.length === 0) return "";
      return '<div style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:var(--card2);border:1px solid var(--border)">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px">' +
          '<strong style="font-size:0.82rem">🔍 検索候補 Top ' + vcMusicSearchResults.length + '（クリックしてキュー投入）</strong>' +
          '<button type="button" style="padding:2px 8px;font-size:0.74rem" onclick="vcMusicSearchResults=[];render()">✕ 閉じる</button>' +
        '</div>' +
        vcMusicSearchResults.map((c) => {
          const safeUrl = esc(c.url || "").replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
          return '<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-top:1px dashed rgba(128,128,128,0.2)">' +
            (c.thumbnail ? '<img src="' + esc(c.thumbnail) + '" referrerpolicy="no-referrer" alt="" style="width:56px;height:36px;object-fit:cover;border-radius:4px;flex-shrink:0" />' : '') +
            '<div style="flex:1;min-width:0">' +
              '<div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(c.title) + '</div>' +
              '<div class="muted" style="font-size:0.74rem">' + esc(c.artist) + ' ・ ' + fmtSec(c.durationSec) + ' ・ YouTube</div>' +
            '</div>' +
            '<button type="button" class="primary" ' + (vcMusicAdding ? 'disabled ' : '') + 'style="padding:3px 9px;font-size:0.76rem;flex-shrink:0" onclick="vcMixerMusicPlayQuery(\\'' + gidEsc + '\\',\\'' + safeUrl + '\\',\\'' + esc(c.title).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'") + '\\')">' + (vcMusicAdding ? '⏳ 追加中...' : '▶️ 追加') + '</button>' +
          '</div>';
        }).join("") +
      '</div>';
    })() +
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
          '<button type="button" style="padding:4px 11px;border-radius:999px;font-size:0.76rem;font-weight:600" ' + (!isConnected || vcMusicAiDjLoading ? 'disabled ' : '') + 'onclick="vcMixerAiDjQuickLaunch(\\'' + gidEsc + '\\',\\'' + lbl + '\\',\\'' + moodPrompt + '\\')">' + lbl + '</button>'
        ).join("") +
      '</div>' +
      '<div class="row card-head-keep" style="margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
        '<input id="vcm-aidj-mood" value="' + esc(vcMusicAiDjMood) + '" placeholder="気分・テーマを入力（例: 深夜の作業向け Lo-Fi / 盛り上がるアニソン / 雨の日のジャズ）" style="flex:1;min-width:210px" oninput="vcMusicAiDjMood=this.value" onkeydown="if(event.key===\\'Enter\\'){vcMixerAiDjRun(\\'' + gidEsc + '\\',\\'enqueue\\',false)}" />' +
        '<select id="vcm-aidj-count" style="width:76px">' +
          '<option value="3">3曲</option>' +
          '<option value="5" selected>5曲</option>' +
          '<option value="8">8曲</option>' +
          '<option value="10">10曲</option>' +
        '</select>' +
        '<button type="button" ' + (vcMusicAiDjLoading ? 'disabled ' : '') + 'onclick="vcMixerAiDjRun(\\'' + gidEsc + '\\',\\'preview\\',false)">' + (vcMusicAiDjLoading ? '⏳ 選曲中...' : '👀 選曲プレビュー') + '</button>' +
        '<button type="button" class="primary" ' + (vcMusicAiDjLoading ? 'disabled ' : '') + 'onclick="vcMixerAiDjRun(\\'' + gidEsc + '\\',\\'enqueue\\',false)">' + (vcMusicAiDjLoading ? '⏳ 処理中...' : '✨ AI選曲して一括投入') + '</button>' +
      '</div>' +
      '<div class="row" style="gap:5px;flex-wrap:wrap;margin-bottom:' + (vcMusicAiDjTracks.length > 0 ? '8px' : '0') + '">' +
        ["深夜の作業向け Lo-Fi", "盛り上がるアニソン", "雨の日のカフェジャズ", "作業用ボカロ名曲", "ドライブ邦ロック"].map((p) =>
          '<button type="button" style="padding:2px 8px;font-size:0.74rem" onclick="vcMixerAiDjPreset(\\'' + p + '\\')">' + p + '</button>'
        ).join("") +
      '</div>' +
      (vcMusicAiDjTracks.length > 0
        ? '<div style="padding:8px 10px;border-radius:6px;background:var(--card2);border:1px solid var(--border)">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
              '<strong style="font-size:0.8rem">✨ AI 選曲リスト（' + vcMusicAiDjTracks.length + '曲）</strong>' +
              '<div class="row" style="gap:5px;flex-wrap:wrap">' +
                '<button type="button" class="primary" style="padding:3px 9px;font-size:0.75rem" ' + (vcMusicAiDjLoading ? 'disabled ' : '') + 'onclick="vcMixerAiDjRun(\\'' + gidEsc + '\\',\\'enqueue\\',true)">📥 全曲キュー一括投入</button>' +
                '<button type="button" style="padding:3px 9px;font-size:0.75rem" ' + (vcMusicAiDjLoading ? 'disabled ' : '') + 'onclick="vcMixerAiDjRun(\\'' + gidEsc + '\\',\\'save_playlist\\',true)">💾 プレイリスト保存</button>' +
                '<button type="button" style="padding:3px 8px;font-size:0.74rem" onclick="vcMusicAiDjTracks=[];render()">✕ 閉じる</button>' +
              '</div>' +
            '</div>' +
            vcMusicAiDjTracks.map((t, idx) => {
              const safeQ = esc(t.query || "").replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
              return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px dashed rgba(128,128,128,0.2)">' +
                '<div style="min-width:0;flex:1">' +
                  '<div style="font-size:0.82rem;font-weight:700">' + (idx + 1) + '. ' + esc(t.title) + ' <span class="muted" style="font-weight:400">— ' + esc(t.artist) + '</span></div>' +
                  '<div class="muted" style="font-size:0.74rem">' + esc(t.reason || "") + '</div>' +
                '</div>' +
                '<button type="button" style="padding:2px 8px;font-size:0.74rem;flex-shrink:0" onclick="vcMixerMusicPlayQuery(\\'' + gidEsc + '\\',\\'' + safeQ + '\\')">▶️ 追加</button>' +
              '</div>';
            }).join("") +
          '</div>'
        : '') +
    '</div>' +
    '<div style="margin-bottom:10px;padding:10px 12px;border:1px dashed var(--border);border-radius:8px;text-align:center;background:rgba(148,163,184,0.05);cursor:pointer" ' +
      'ondragover="event.preventDefault();this.style.borderColor=\\'var(--accent)\\'" ' +
      'ondragleave="this.style.borderColor=\\'var(--border)\\'" ' +
      'ondrop="event.preventDefault();this.style.borderColor=\\'var(--border)\\';if(event.dataTransfer?.files?.[0])vcMixerUploadAudioFile(\\'' + gidEsc + '\\',event.dataTransfer.files[0])" ' +
      'onclick="document.getElementById(\\'vcm-audio-file-input\\')?.click()">' +
      '<input id="vcm-audio-file-input" type="file" accept=".mp3,.wav,.m4a,.ogg,.flac,.webm,audio/*" style="display:none" onchange="if(this.files?.[0]){vcMixerUploadAudioFile(\\'' + gidEsc + '\\',this.files[0]);this.value=\\'\\';}" />' +
      '<div style="font-size:0.8rem">' + (vcMusicUploading ? '⏳ 音声ファイルをデコード＆VC 送信中...' : '📂 ローカル音声ファイル（.mp3 / .wav / .m4a / .ogg / .flac・最大16MB）をここにドロップ、またはクリックして即 VC 再生') + '</div>' +
    '</div>' +
    '<h3 style="font-size:0.86rem;margin:8px 0 4px">📋 待機キュー（' + (mState.queue || []).length + '曲）</h3>' +
    '<table><thead><tr><th>順</th><th>トラック</th><th>時間</th><th>操作</th></tr></thead><tbody>' + mQueueRowsHtml + '</tbody></table>' +
    (() => {
      const hist = mState.history || [];
      const histRows = hist.length === 0
        ? '<tr><td colspan="4" class="muted">まだ再生履歴はありません</td></tr>'
        : hist.slice(0, 10).map((h) =>
            '<tr>' +
              '<td class="muted" style="white-space:nowrap;font-size:0.76rem">' + new Date(Number(h.playedAt || 0)).toLocaleTimeString("ja-JP") + '</td>' +
              '<td><strong>' + esc(h.title) + '</strong> <span class="muted">— ' + esc(h.artist) + '</span></td>' +
              '<td class="muted">' + fmtSec(h.durationSec) + '</td>' +
              '<td><button type="button" style="padding:2px 8px;font-size:0.75rem" onclick="vcMixerMusicPlayQuery(\\'' + gidEsc + '\\',\\'' + esc(h.query).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'") + '\\')">🔁 もう1回</button></td>' +
            '</tr>'
          ).join("");
      return '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<h3 style="font-size:0.86rem;margin:0 0 6px">🕘 再生履歴（直近 ' + hist.length + '曲）</h3>' +
        '<table><thead><tr><th>時刻</th><th>トラック</th><th>時間</th><th>操作</th></tr></thead><tbody>' + histRows + '</tbody></table>' +
      '</div>';
    })() +
    (() => {
      const topList = mg.topTracks || [];
      const favList = mg.favorites || [];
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
                '<button type="button" style="padding:2px 7px;font-size:0.76rem" onclick="vcMixerToggleFavorite(\\'' + gidEsc + '\\',{key:\\'' + safeKey + '\\'})">' + (t.favorite ? '⭐' : '☆') + '</button>' +
                '<button type="button" style="padding:2px 8px;font-size:0.75rem" onclick="vcMixerMusicPlayQuery(\\'' + gidEsc + '\\',\\'' + safeQ + '\\')">▶️ 流す</button>' +
              '</td>' +
            '</tr>';
          }).join("");
      return '<div class="grid-2" style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<div><h3 style="font-size:0.86rem;margin:0 0 6px">🏆 よく聴かれる曲 Top 10</h3><table><thead><tr><th>#</th><th>曲</th><th>回数</th><th>操作</th></tr></thead><tbody>' + renderStatRows(topList, "まだ再生回数データはありません") + '</tbody></table></div>' +
        '<div><h3 style="font-size:0.86rem;margin:0 0 6px">⭐ お気に入り曲 (' + favList.length + '曲)</h3><table><thead><tr><th>#</th><th>曲</th><th>回数</th><th>操作</th></tr></thead><tbody>' + renderStatRows(favList, "☆ ボタンでお気に入りに登録できます") + '</tbody></table></div>' +
      '</div>';
    })() +
    '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
      '<h3 style="font-size:0.86rem;margin:0 0 6px">📥 外部プレイリスト一括取り込み（YouTube / Spotify / Apple Music・最大20曲）</h3>' +
      '<div class="row card-head-keep" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">' +
        '<input id="vcm-ytpl-url" placeholder="YouTube (list=...) / Spotify / Apple Music の公開プレイリスト・アルバム URL" style="flex:2;min-width:240px" />' +
        '<input id="vcm-ytpl-name" placeholder="保存名 (省略時は再生リスト名)" style="flex:1;min-width:160px" />' +
        '<button type="button" ' + (vcMusicImportingPl ? 'disabled ' : '') + 'onclick="vcMixerImportYtPlaylist(\\'' + gidEsc + '\\',\\'save\\')">💾 プレイリスト保存</button>' +
        '<button type="button" class="primary" ' + (vcMusicImportingPl ? 'disabled ' : '') + 'onclick="vcMixerImportYtPlaylist(\\'' + gidEsc + '\\',\\'queue\\')">▶️ キューへ一括投入</button>' +
      '</div>' +
    '</div>' +
    '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
      '<h3 style="font-size:0.86rem;margin:0 0 6px">💾 サーバー別プレイリスト（' + plList.length + '件）</h3>' +
      '<div class="row" style="margin-bottom:6px;flex-wrap:wrap">' +
        '<input id="vcm-pl-name" placeholder="プレイリスト名 (例: 作業用 / 盛り上げ用)" style="min-width:200px;flex:1" />' +
        '<button type="button" onclick="vcMixerSavePlaylist(\\'' + gidEsc + '\\')">💾 プレイリスト保存</button>' +
      '</div>' +
      '<textarea id="vcm-pl-queries" rows="3" placeholder="1行に1曲（曲名・アーティスト名・音声URL）を入力&#10;例:&#10;YOASOBI アイドル&#10;米津玄師 Lemon" style="width:100%;font-size:0.8rem;margin-bottom:8px"></textarea>' +
      '<table><thead><tr><th>プレイリスト</th><th>収録曲</th><th>操作</th></tr></thead><tbody>' + plRowsHtml + '</tbody></table>' +
    '</div>' +
  '</div>';
}
`;
