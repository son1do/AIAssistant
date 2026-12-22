export const DASHBOARD_SCRIPT_RENDER_COMMUNITY = `function renderPets() {
  const rawPets = state.pets;
  const data = {
    ...rawPets,
    active: (rawPets.active || []).filter((p) => isInGlobalGuild(p.guildId)),
    hallOfFame: (rawPets.hallOfFame || []).filter((h) => isInGlobalGuild(h.guildId)),
  };
  const medals = ["🥇", "🥈", "🥉"];
  const activeHtml = data.active.length === 0
    ? '<div class="card muted">育成中のペットはいません</div>'
    : data.active.map((p) => {
        const gifUrl = withToken("/api/pets/" + encodeURIComponent(p.guildId) + "/gif?t=" + gifCacheBust);
        const caregivers = Array.isArray(p.caregivers) ? p.caregivers : [];
        const totalCare = Number(p.totalCareCount || 0);
        const top3Html = caregivers.length === 0
          ? '<span class="muted">まだお世話履歴がありません</span>'
          : caregivers.slice(0, 3).map((c, idx) =>
              '<span class="badge ' + (idx === 0 ? 'ok' : '') + '">' + (medals[idx] || '#' + (idx + 1)) + ' ' + renderUserLink(c.userId, c.name) + ' ' + c.count + '回 (' + c.sharePercent + '%)</span>'
            ).join(" ");
        const st = p.actionStats || {};
        const actionChips = [
          st.feed ? '🍖 餌 ' + st.feed : '',
          st.play ? '🎾 遊ぶ ' + st.play : '',
          st.clean ? '✨ 掃除 ' + st.clean : '',
          st.treat ? '🍰 おやつ ' + st.treat : '',
          st.heal ? '💊 看病 ' + st.heal : '',
          st.gift ? '🎁 ギフト ' + st.gift : '',
        ].filter(Boolean);
        const lastActionHtml = p.lastActionBy
          ? '<div class="muted" style="font-size:0.78rem;margin-top:6px">🕒 最後のお世話: <strong>' + esc(p.lastActionBy) + '</strong>' +
              (p.lastActionText ? ' — ' + esc(p.lastActionText) : '') +
              (p.lastActionAt ? ' (' + new Date(p.lastActionAt).toLocaleString("ja-JP") + ')' : '') +
            '</div>'
          : '';
        const stageIdx = Number(p.stage ?? 0);
        const xpPct = Number(p.xpProgressPercent ?? 0);
        const xpIn = Number(p.xpInLevel ?? 0);
        const xpNeed = Number(p.xpNeededForNext ?? 100);
        const evoSteps = [
          { idx: 0, label: "🥚 タマゴ", lv: "Lv.1" },
          { idx: 1, label: "🐣 幼年期", lv: "Lv.3" },
          { idx: 2, label: "🌱 成長期", lv: "Lv.7" },
          { idx: 3, label: "👑 最終進化", lv: "Lv.15" },
        ];
        const roadmapHtml =
          '<div class="pet-roadmap">' +
            evoSteps.map((s) => {
              const cls = stageIdx > s.idx ? "done" : stageIdx === s.idx ? "current" : "";
              return '<div class="pet-step ' + cls + '" data-tip="' + esc(s.label + " (" + s.lv + ")") + '">' +
                '<div>' + s.label + '</div><div style="font-size:0.65rem;opacity:.85">' + s.lv + (stageIdx > s.idx ? " ✓" : "") + '</div>' +
              '</div>';
            }).join("") +
          '</div>';
        return (
          '<div class="pet-card">' +
            '<img class="pet-gif" src="' + gifUrl + '" alt="' + esc(p.name) + '" />' +
            '<div>' +
              '<div class="row" style="justify-content:space-between"><strong>' + esc(p.name) + (p.shiny ? ' ✨色違い' : '') + ' — Lv.' + p.level + ' (' + esc(p.stageTitle) + ')</strong><span class="muted">' + esc(p.guildName || p.guildId) + '</span></div>' +
              '<div class="muted" style="margin:4px 0 8px">' + esc(p.speciesLabel) + ' / ' + esc(p.personality) + ' / 天気: ' + esc(p.weather) + ' / ' + (p.inAdventure ? '🎒 冒険中' : '🏠 在宅') + (p.isSick ? ' / 🤒 かぜ中' : '') + '</div>' +
              '<div class="row" style="justify-content:space-between;font-size:0.78rem"><span class="muted">⭐ 次レベル (Lv.' + (p.level + 1) + ') まで</span><span class="muted">' + xpIn.toLocaleString() + ' / ' + xpNeed.toLocaleString() + ' XP (' + xpPct + '%)' + (p.nextEvoLevel ? ' ・次進化 Lv.' + p.nextEvoLevel : ' ・最終形態達成✨') + '</span></div>' +
              '<div class="bar-bg"><div class="bar-fill" style="width:' + xpPct + '%"></div></div>' +
              roadmapHtml +
              '<div class="muted" style="margin-top:8px">🍖 おなか ' + p.hunger + '%</div><div class="bar-bg"><div class="bar-fill ' + (p.hunger < 30 ? 'err' : 'ok') + '" style="width:' + p.hunger + '%"></div></div>' +
              '<div class="muted">💖 ごきげん ' + p.happiness + '%</div><div class="bar-bg"><div class="bar-fill ' + (p.happiness < 30 ? 'warn' : '') + '" style="width:' + p.happiness + '%"></div></div>' +
              '<div class="muted">✨ せいけつ ' + p.cleanliness + '%</div><div class="bar-bg"><div class="bar-fill ok" style="width:' + p.cleanliness + '%"></div></div>' +
              '<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">' +
                '<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><span class="muted" style="font-size:0.78rem">🫶 お世話累計 ' + totalCare.toLocaleString() + '回 (' + caregivers.length + '人):</span>' + top3Html + '</div>' +
                (actionChips.length > 0 ? '<div class="muted" style="font-size:0.75rem;margin-top:4px">' + esc(actionChips.join(" / ")) + '</div>' : '') +
                lastActionHtml +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }).join("");

  // 全育成中ペット横断の飼育員ランキング＆貢献度集計
  const careAggMap = new Map();
  const careDetailRows = [];
  let grandTotalCare = 0;
  for (const p of data.active) {
    const gLabel = p.guildName || p.guildId;
    const list = Array.isArray(p.caregivers) ? p.caregivers : [];
    for (const c of list) {
      grandTotalCare += Number(c.count || 0);
      careDetailRows.push({
        userId: c.userId,
        name: c.name,
        petName: p.name,
        guildName: gLabel,
        count: Number(c.count || 0),
        sharePercent: Number(c.sharePercent || 0),
      });
      const prev = careAggMap.get(c.userId) || { userId: c.userId, name: c.name, count: 0, pets: [] };
      prev.count += Number(c.count || 0);
      if (!prev.pets.includes(p.name)) prev.pets.push(p.name);
      careAggMap.set(c.userId, prev);
    }
  }
  const aggList = [...careAggMap.values()].sort((a, b) => b.count - a.count);
  careDetailRows.sort((a, b) => b.count - a.count);
  const mvpCaregiver = aggList[0] || null;
  const careDonutHtml = typeof buildDonutChartSvg === "function"
    ? buildDonutChartSvg(
        aggList.map((c) => {
          const pct = grandTotalCare > 0 ? ((c.count / grandTotalCare) * 100).toFixed(1) : "0.0";
          return {
            label: c.name,
            value: c.count,
            tip: c.name + "\\nお世話回数: " + c.count.toLocaleString() + "回 (" + pct + "%)\\n担当ペット: " + c.pets.join(", "),
          };
        }),
        {
          unit: "回",
          centerValue: grandTotalCare.toLocaleString() + "回",
          centerLabel: "総お世話",
        },
      )
    : "";
  const caregiverTableRows = careDetailRows.length === 0
    ? '<tr><td colspan="5" class="muted">お世話履歴はまだありません</td></tr>'
    : careDetailRows.map((r, idx) => {
        const pct = Math.min(100, Math.max(0, Math.round(r.sharePercent)));
        const rankText = medals[idx] || ("#" + (idx + 1));
        return '<tr>' +
          '<td><strong>' + rankText + '</strong></td>' +
          '<td>' + renderUserLink(r.userId, r.name) + '</td>' +
          '<td><strong>' + esc(r.petName) + '</strong> <span class="muted">(' + esc(r.guildName) + ')</span></td>' +
          '<td><strong>' + r.count.toLocaleString() + ' 回</strong></td>' +
          '<td style="min-width:150px"><div class="row" style="justify-content:space-between;font-size:0.78rem"><span>' + r.sharePercent + '%</span></div><div class="bar-bg"><div class="bar-fill ' + (idx === 0 ? 'ok' : '') + '" style="width:' + pct + '%"></div></div></td>' +
        '</tr>';
      }).join("");
  const caregiverCardHtml =
    '<div class="card">' +
      '<h2>🫶 飼育員お世話ランキング＆貢献度 (' + aggList.length + '人 / 計 ' + grandTotalCare.toLocaleString() + '回)</h2>' +
      '<div class="grid" style="margin-bottom:10px">' +
        '<div class="card"><div class="muted">総お世話回数</div><div class="kpi" data-countup="' + grandTotalCare + '" data-suffix=" 回">' + grandTotalCare.toLocaleString() + ' 回</div></div>' +
        '<div class="card"><div class="muted">参加飼育員</div><div class="kpi" data-countup="' + aggList.length + '" data-suffix=" 人">' + aggList.length + ' 人</div></div>' +
        '<div class="card"><div class="muted">🥇 MVP 飼育員</div><div class="kpi" style="font-size:1.12rem">' + (mvpCaregiver ? renderUserLink(mvpCaregiver.userId, mvpCaregiver.name) : '-') + '</div><div class="muted">' + (mvpCaregiver ? mvpCaregiver.count.toLocaleString() + '回 (' + (grandTotalCare > 0 ? Math.round((mvpCaregiver.count / grandTotalCare) * 100) : 0) + '%)' : '記録なし') + '</div></div>' +
      '</div>' +
      (aggList.length > 0 ? '<div style="margin-bottom:10px">' + careDonutHtml + '</div>' : '') +
      '<table><thead><tr><th>順位</th><th>飼育員</th><th>ペット (サーバー)</th><th>お世話回数</th><th>サーバー内貢献度</th></tr></thead><tbody>' + caregiverTableRows + '</tbody></table>' +
    '</div>';

  const hofRows = data.hallOfFame.length === 0
    ? '<tr><td colspan="6" class="muted">殿堂入りペットはまだいません</td></tr>'
    : data.hallOfFame.map((h) => '<tr><td>第' + h.generation + '代 ' + esc(h.name) + (h.isShiny ? ' ✨' : '') + '</td><td>' + esc(h.guildName || h.guildId) + '</td><td>' + esc(h.speciesLabel) + '</td><td>Lv.' + h.finalLevel + '</td><td>' + (h.totalCare ? h.totalCare.toLocaleString() + '回' : '-') + (h.mvpCarerName ? '<div class="muted" style="font-size:0.74rem">🥇 ' + esc(h.mvpCarerName) + ' (' + (h.mvpCarerCount || 0) + '回)</div>' : '') + '</td><td class="muted">' + new Date(h.graduatedAt).toLocaleDateString() + '</td></tr>').join("");

  return (
    '<div class="card"><h2>🐾 育成中のペット (' + data.active.length + '匹)</h2>' + activeHtml + '</div>' +
    caregiverCardHtml +
    '<div class="card"><h2>🏛️ 殿堂入りギャラリー (' + data.hallOfFame.length + '匹)</h2><table><thead><tr><th>世代・名前</th><th>サーバー</th><th>種族</th><th>最終Lv</th><th>総お世話 / MVP</th><th>卒業日</th></tr></thead><tbody>' + hofRows + '</tbody></table></div>'
  );
}

async function refreshMemberSearch() {
  const inp = document.getElementById("member-search-input");
  if (inp) memberQuery = inp.value;
  const params = new URLSearchParams();
  if (memberQuery.trim()) params.set("q", memberQuery.trim());
  const activeGuildId = selectedGuildId || state.community?.selectedGuildId || "";
  if (activeGuildId) params.set("guildId", activeGuildId);
  state.members = await api(
    "/api/community/members" + (params.toString() ? "?" + params.toString() : ""),
  );
  if (activeTab === "members" || activeTab === "community") render();
}

function renderMemberSearchSection() {
  const m = state.members || { totalMembers: 0, matchedCount: 0, members: [] };
  const activeGuildId = selectedGuildId || state.community?.selectedGuildId || "";
  const rawList = m.members || [];
  const needClientFilter = Boolean(activeGuildId && m.guildId !== activeGuildId);
  const list = needClientFilter
    ? rawList.filter((u) => Array.isArray(u.guildIds) && u.guildIds.includes(activeGuildId))
    : rawList;
  const displayMatchedCount = needClientFilter ? list.length : m.matchedCount;
  const displayTotalCount = needClientFilter ? list.length : m.totalMembers;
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
          '<td><strong>' + renderUserLink(u.userId, u.name) + '</strong><div class="muted" style="font-size:0.75rem"><code>' + esc(u.userId) + '</code></div></td>' +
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
        '<h2>🔎 メンバー横断プロフィール検索 (' + displayMatchedCount + ' / ' + displayTotalCount + '人)</h2>' +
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

function applyGoldenTimeToSchedule(isoStr, label) {
  if (typeof copyText === "function") {
    try { copyText(isoStr.replace("T", " "), "おすすめ告知時刻 (" + label + ")"); } catch {}
  }
  showTab("tasks");
  setTimeout(() => {
    const dt = document.getElementById("sched-time") || document.getElementById("sa-time");
    if (dt) {
      dt.value = isoStr;
      dt.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    showToast("📅 おすすめ時刻 " + label + " を予約投稿へセットしました", "ok");
  }, 120);
}

function renderCommunity() {
  const c = state.community;
  if (c.guilds.length === 0) {
    return '<div class="card muted">サーバーのランキング・統計データはまだありません</div>';
  }
  const opts = c.guilds.map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === c.selectedGuildId ? ' selected' : '') + '>' + esc(g.guildName) + '</option>').join("");
  const coinRows = c.topCoins.length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : c.topCoins.map((u, i) => '<tr><td>#' + (i + 1) + ' ' + renderUserLink(u.userId, u.userName) + '</td><td>' + u.balance.toLocaleString() + ' C</td><td class="muted">累計 ' + u.totalEarned.toLocaleString() + ' C</td></tr>').join("");
  const xpRows = c.topXp.length === 0
    ? '<tr><td colspan="3" class="muted">データなし</td></tr>'
    : c.topXp.map((u, i) => '<tr><td>#' + (i + 1) + ' ' + renderUserLink(u.userId, u.userName) + '</td><td>Lv.' + u.level + '</td><td class="muted">' + u.xp.toLocaleString() + ' XP</td></tr>').join("");
  const maxMsg = Math.max(1, ...c.activity14d.map((d) => d.count));
  const bars = c.activity14d.map((d) => {
    const hPct = Math.round((d.count / maxMsg) * 100);
    return '<div class="mini-bar-col" title="' + esc(d.date) + ': ' + d.count + '件"><div class="mini-bar" style="height:' + Math.max(3, hPct) + '%"></div><div class="mini-bar-lbl">' + esc(d.date.slice(5)) + '</div></div>';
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

  const gt = c.goldenTime;
  const gtHtml = (() => {
    if (!gt || !Array.isArray(gt.matrix) || gt.matrix.length !== 7) return "";
    const dowOrder = [1, 2, 3, 4, 5, 6, 0]; // 月〜日
    const mode = goldenTimeMode || "combined";
    const getIntensity = (cell) => {
      if (mode === "messages") {
        return gt.maxMessages > 0 ? Math.round((cell.messages / gt.maxMessages) * 100) : 0;
      }
      if (mode === "vc") {
        return gt.maxVcMinutes > 0 ? Math.round((cell.vcMinutes / gt.maxVcMinutes) * 100) : 0;
      }
      return cell.score || 0;
    };
    const heatColor = (pct) => {
      if (pct <= 0) return "rgba(148,163,184,0.10)";
      if (pct < 25) return "rgba(34,197,94,0.28)";
      if (pct < 50) return "rgba(234,179,8,0.45)";
      if (pct < 75) return "rgba(249,115,22,0.68)";
      return "rgba(239,68,68,0.88)";
    };
    const hourHeaders = Array.from({ length: 24 }, (_, h) =>
      '<th style="text-align:center;font-size:0.68rem;padding:2px 1px;min-width:22px">' + h + '</th>'
    ).join("");
    const matrixRows = dowOrder.map((dow) => {
      const row = gt.matrix[dow];
      if (!row) return "";
      const isWeekend = dow === 0 || dow === 6;
      const cells = (row.hours || []).map((cell) => {
        const pct = getIntensity(cell);
        const valText = mode === "messages"
          ? (cell.messages > 0 ? String(cell.messages) : "")
          : mode === "vc"
            ? (cell.vcMinutes > 0 ? cell.vcMinutes + "m" : "")
            : (pct >= 40 ? String(pct) : "");
        const tip = row.dowLabel + "曜 " + cell.hour + "時台 (JST)｜統合スコア: " + cell.score + " / 発言: " + cell.messages + "件 / VC: " + cell.vcMinutes + "分";
        return '<td title="' + esc(tip) + '" style="text-align:center;font-size:0.66rem;padding:4px 1px;background:' + heatColor(pct) + ';border-radius:3px;color:' + (pct >= 50 ? '#fff' : 'inherit') + ';font-weight:' + (pct >= 75 ? '700' : '400') + '">' + esc(valText) + '</td>';
      }).join("");
      return '<tr><td style="font-weight:700;white-space:nowrap;padding:3px 6px;color:' + (isWeekend ? '#f59e0b' : 'inherit') + '">' + esc(row.dowLabel) + '</td>' + cells + '</tr>';
    }).join("");
    const gtMedals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
    const recCards = (gt.recommendations || []).length === 0
      ? '<div class="muted" style="font-size:0.82rem">まだ発言・VC データが十分にありません。活動が蓄積されると自動でおすすめ告知時刻を提案します。</div>'
      : '<div class="grid" style="margin-bottom:10px">' + gt.recommendations.slice(0, 3).map((r, i) =>
          '<div style="background:var(--card2);border:1px solid var(--border);border-left:3px solid ' + (i === 0 ? '#ef4444' : i === 1 ? '#f97316' : '#eab308') + ';border-radius:8px;padding:10px">' +
            '<div style="font-weight:700;font-size:0.9rem">' + (gtMedals[i] || "•") + ' ' + esc(r.dowLabel) + '曜 ' + r.hour + '時台 <span class="badge ok">スコア ' + r.score + '</span></div>' +
            '<div class="muted" style="font-size:0.78rem;margin:4px 0">💬 発言 ' + r.messages + '件 ／ 🎙️ VC ' + r.vcMinutes + '分</div>' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-top:6px">' +
              '<span style="font-size:0.76rem">次回候補: <strong>' + esc(r.nextLabel) + '</strong></span>' +
              '<button type="button" style="padding:3px 8px;font-size:0.74rem" onclick="applyGoldenTimeToSchedule(\\'' + esc(r.nextIso) + '\\',\\'' + esc(r.nextLabel) + '\\')">📅 予約に使う</button>' +
            '</div>' +
          '</div>'
        ).join("") + '</div>';
    return '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🔥 最適告知「ゴールデンタイム」ヒートマップ（曜日 × 0〜23時 JST）</h2><div class="muted" style="font-size:0.8rem">発言ログ（' + gt.daysAnalyzed + '日・計 ' + gt.totalMessages.toLocaleString() + '件）と VC 統計（計 ' + gt.totalVcMinutes.toLocaleString() + '分）を統合し、最も見られやすい告知・イベント時刻を提案します。</div></div>' +
        '<div class="row" style="gap:6px">' +
          '<button type="button" class="' + (mode === 'combined' ? 'active' : '') + '" onclick="goldenTimeMode=\\'combined\\';render()">🔥 統合</button>' +
          '<button type="button" class="' + (mode === 'messages' ? 'active' : '') + '" onclick="goldenTimeMode=\\'messages\\';render()">💬 発言</button>' +
          '<button type="button" class="' + (mode === 'vc' ? 'active' : '') + '" onclick="goldenTimeMode=\\'vc\\';render()">🎙️ VC</button>' +
        '</div>' +
      '</div>' +
      recCards +
      '<div style="overflow-x:auto"><table style="border-collapse:separate;border-spacing:2px;width:100%"><thead><tr><th style="width:28px">曜</th>' + hourHeaders + '</tr></thead><tbody>' + matrixRows + '</tbody></table></div>' +
      '<div class="row" style="justify-content:flex-end;gap:8px;margin-top:6px;font-size:0.72rem" class="muted">' +
        '<span class="muted">低</span>' +
        '<span style="display:inline-block;width:14px;height:10px;border-radius:2px;background:rgba(148,163,184,0.18)"></span>' +
        '<span style="display:inline-block;width:14px;height:10px;border-radius:2px;background:rgba(34,197,94,0.35)"></span>' +
        '<span style="display:inline-block;width:14px;height:10px;border-radius:2px;background:rgba(234,179,8,0.5)"></span>' +
        '<span style="display:inline-block;width:14px;height:10px;border-radius:2px;background:rgba(249,115,22,0.72)"></span>' +
        '<span style="display:inline-block;width:14px;height:10px;border-radius:2px;background:rgba(239,68,68,0.9)"></span>' +
        '<span class="muted">高（ゴールデンタイム）</span>' +
      '</div>' +
    '</div>';
  })();

  return (
    '<div class="card row"><strong>対象サーバー:</strong><select onchange="selectedGuildId=this.value;refreshAll()">' + opts + '</select><span class="muted">直近14日間 合計発言: ' + c.totalMessages14d.toLocaleString() + '件</span></div>' +
    '<div class="grid-2">' +
      '<div class="card"><h2>🪙 コイン富豪 Top 10</h2><table><thead><tr><th>ユーザー</th><th>所持コイン</th><th>累計獲得</th></tr></thead><tbody>' + coinRows + '</tbody></table></div>' +
      '<div class="card"><h2>⭐ XP レベル Top 10</h2><table><thead><tr><th>ユーザー</th><th>レベル</th><th>総XP</th></tr></thead><tbody>' + xpRows + '</tbody></table></div>' +
    '</div>' +
    '<div class="card"><h2>📈 直近 14 日間の日別発言アクティビティ</h2><div class="mini-bars">' + bars + '</div></div>' +
    gtHtml +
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
    '</div>'
  );
}

function renderMembers() {
  const c = state.community || { guilds: [], selectedGuildId: "", totalMessages14d: 0, knownUsers: [], adjustmentLogs: [] };
  const memberSearchHtml = renderMemberSearchSection();
  const guilds = c.guilds || [];
  const opts = guilds.map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === c.selectedGuildId ? ' selected' : '') + '>' + esc(g.guildName) + '</option>').join("");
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
          '<td>' + renderUserLink(l.userId, l.userName) + ' <span class="muted">(' + esc(l.userId) + ')</span></td>' +
          '<td><code>' + esc(changes.join(" / ")) + '</code></td>' +
          '<td>' + esc(l.memo) + '</td>' +
        '</tr>';
      }).join("");
  return (
    (guilds.length > 0
      ? '<div class="card row"><strong>対象サーバー:</strong><select onchange="selectedGuildId=this.value;refreshAll()">' + opts + '</select><span class="muted">直近14日間 合計発言: ' + (c.totalMessages14d || 0).toLocaleString() + '件</span></div>'
      : '') +
    memberSearchHtml +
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
    '<div class="card"><h2>📜 手動調整の監査履歴 (' + adjLogs.length + '件)</h2><table><thead><tr><th>時刻</th><th>サーバー</th><th>対象ユーザー</th><th>変更内容</th><th>監査メモ</th></tr></thead><tbody>' + adjRows + '</tbody></table></div>'
  );
}

function renderVcStats() {
  const c = state.community;
  if (!c) return '<div class="card muted">通話（VC）統計を読み込み中...</div>';
  const guilds = (c.guilds || []).filter((g) => isInGlobalGuild(g.guildId));
  const curGuildId = selectedGuildId || c.selectedGuildId || (guilds[0] ? guilds[0].guildId : "");
  const guildOpts = guilds
    .map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === curGuildId ? " selected" : "") + '>' + esc(g.guildName) + '</option>')
    .join("");
  const fmtVcDur = (sec) => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return h + "時間" + m + "分";
    if (m > 0) return m + "分";
    return s + "秒";
  };
  const vc = c.vcStats || {
    month: "",
    availableMonths: [],
    totalSeconds: 0,
    totalSessions: 0,
    topUsers: [],
    topPairs: [],
    peakHours: [],
    hourlySeconds: Array(24).fill(0),
  };
  const vcMedals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
  const vcMonthOpts = (vc.availableMonths || [vc.month].filter(Boolean))
    .map((m) => '<option value="' + esc(m) + '"' + (m === vc.month ? " selected" : "") + '>' + esc(m) + '</option>')
    .join("");
  const allVcUsers = Array.isArray(vc.topUsers) ? vc.topUsers : [];
  const visibleVcUsers = allVcUsers.slice(0, vcTopUsersLimit || 5);
  const vcMaxUserSec = Math.max(1, ...allVcUsers.map((u) => u.seconds || 0));
  const vcUserRemain = Math.max(0, allVcUsers.length - visibleVcUsers.length);
  const vcUsersPagerHtml = allVcUsers.length > 5
    ? '<div class="row" style="justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap">' +
        (vcUserRemain > 0
          ? '<button type="button" style="padding:2px 8px;font-size:0.76rem" onclick="vcTopUsersLimit=' + (visibleVcUsers.length + 10) + ';render()">▼ さらに表示（残り ' + vcUserRemain + '人）</button>' +
            '<button type="button" style="padding:2px 8px;font-size:0.76rem" onclick="vcTopUsersLimit=' + allVcUsers.length + ';render()">すべて表示 (' + allVcUsers.length + '人)</button>'
          : '') +
        (visibleVcUsers.length > 5
          ? '<button type="button" style="padding:2px 8px;font-size:0.76rem" onclick="vcTopUsersLimit=5;render()">▲ Top 5 に折りたたむ</button>'
          : '') +
      '</div>'
    : '';
  const vcUsersHtml = !allVcUsers.length
    ? '<div class="muted" style="font-size:0.84rem">まだこの月の通話記録はありません</div>'
    : '<div class="hbar-list">' + visibleVcUsers.map((u, i) => {
        const pct = Math.max(6, Math.round(((u.seconds || 0) / vcMaxUserSec) * 100));
        const tip = u.name + "\\n累計: " + fmtVcDur(u.seconds) + " (" + (u.sessions || 0) + "回)";
        return '<div class="hbar-row" data-tip="' + esc(tip) + '">' +
          '<div class="hbar-lbl">' + (vcMedals[i] || "#" + (i + 1)) + ' ' + renderUserLink(u.userId, u.name) + '</div>' +
          '<div class="hbar-track"><div class="bar-fill" style="width:' + pct + '%;height:100%"></div></div>' +
          '<div class="hbar-val" style="white-space:nowrap">' + esc(fmtVcDur(u.seconds)) + '</div>' +
        '</div>';
      }).join("") + '</div>' + vcUsersPagerHtml;
  const vcMaxPairSec = Math.max(1, ...(vc.topPairs || []).map((p) => p.seconds || 0));
  const vcPairsHtml = !(vc.topPairs || []).length
    ? '<div class="muted" style="font-size:0.84rem">まだ2人以上の同席記録はありません</div>'
    : '<div class="hbar-list">' + vc.topPairs.map((p, i) => {
        const pct = Math.max(6, Math.round(((p.seconds || 0) / vcMaxPairSec) * 100));
        const label = p.nameA + " × " + p.nameB;
        const tip = label + "\\n同席通話: " + fmtVcDur(p.seconds);
        return '<div class="hbar-row" data-tip="' + esc(tip) + '">' +
          '<div class="hbar-lbl">' + (vcMedals[i] || "#" + (i + 1)) + ' ' + esc(label) + '</div>' +
          '<div class="hbar-track"><div class="bar-fill ok" style="width:' + pct + '%;height:100%"></div></div>' +
          '<div class="hbar-val" style="white-space:nowrap">' + esc(fmtVcDur(p.seconds)) + '</div>' +
        '</div>';
      }).join("") + '</div>';
  const vcHourly = Array.isArray(vc.hourlySeconds) && vc.hourlySeconds.length === 24 ? vc.hourlySeconds : Array(24).fill(0);
  const vcMaxHourSec = Math.max(1, ...vcHourly);
  const vcHourBarsHtml = vcHourly.map((sec, hr) => {
    const h = sec > 0 ? Math.max(6, Math.round((sec / vcMaxHourSec) * 76)) : 3;
    const tip = hr + "時台\\n通話合計: " + fmtVcDur(sec);
    return '<div class="mini-bar-col" data-tip="' + esc(tip) + '" title="' + esc(hr + "時台: " + fmtVcDur(sec)) + '"><div class="mini-bar" style="height:' + h + 'px;opacity:' + (sec > 0 ? "1" : "0.22") + '"></div><div class="mini-bar-lbl">' + (hr % 3 === 0 ? hr : "&nbsp;") + '</div></div>';
  }).join("");
  const vcPeakLabel = (vc.peakHours || []).length > 0
    ? vc.peakHours[0].hour + "時台 (" + fmtVcDur(vc.peakHours[0].seconds) + ")"
    : "-";
  const vcAccessLogs = Array.isArray(vc.accessLogs) ? vc.accessLogs : [];
  const filteredVcLogs = vcAccessLogFilter === "all"
    ? vcAccessLogs
    : vcAccessLogs.filter((log) => log.action === vcAccessLogFilter);
  const visibleVcLogs = filteredVcLogs.slice(0, vcAccessLogLimit || 10);
  const vcAccessRowsHtml = visibleVcLogs.length === 0
    ? '<tr><td colspan="5" class="muted">' + (vcAccessLogs.length === 0 ? 'このサーバーの VC 入退室ログはまだありません（VC に参加・退出すると自動記録されます）' : '該当する操作のログはありません') + '</td></tr>'
    : visibleVcLogs.map((log) => {
        const actionBadge = log.action === "join"
          ? '<span class="badge ok">🟢 入室</span>'
          : log.action === "move"
            ? '<span class="badge warn">🔀 移動</span>'
            : '<span class="badge open">🔴 退出</span>';
        const chText = log.action === "move" && log.fromChannelName
          ? '#' + esc(log.fromChannelName) + ' → #' + esc(log.channelName || log.channelId)
          : '#' + esc(log.channelName || log.channelId);
        const durText = typeof log.durationSec === "number" && log.durationSec > 0
          ? fmtVcDur(log.durationSec)
          : "-";
        return '<tr>' +
          '<td class="muted" style="white-space:nowrap">' + new Date(Number(log.ts || 0)).toLocaleString("ja-JP") + '</td>' +
          '<td>' + actionBadge + '</td>' +
          '<td><strong>' + renderUserLink(log.userId, log.userName) + '</strong></td>' +
          '<td>' + chText + '</td>' +
          '<td class="muted" style="white-space:nowrap">' + esc(durText) + '</td>' +
        '</tr>';
      }).join("");
  const vcLogRemain = Math.max(0, filteredVcLogs.length - visibleVcLogs.length);
  const vcLogPagerHtml = filteredVcLogs.length > 10
    ? '<div class="row" style="justify-content:center;gap:8px;margin-top:8px">' +
        (vcLogRemain > 0
          ? '<button type="button" onclick="vcAccessLogLimit+=15;render()">▼ さらに表示（残り ' + vcLogRemain + '件）</button>' +
            '<button type="button" onclick="vcAccessLogLimit=' + filteredVcLogs.length + ';render()">すべて表示 (' + filteredVcLogs.length + '件)</button>'
          : '') +
        (visibleVcLogs.length > 10
          ? '<button type="button" onclick="vcAccessLogLimit=10;render()">▲ 10件に折りたたむ</button>'
          : '') +
      '</div>'
    : '';
  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
        '<h2 style="margin:0">🎙️ 通話（VC）統計＆月間 MVP レポート' +
          ((vc.activeMemberCount || 0) > 0 ? ' <span class="badge ok" style="margin-left:6px">🟢 現在 ' + vc.activeMemberCount + '名通話中</span>' : '') +
        '</h2>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          (guildOpts ? '<select onchange="selectedGuildId=this.value;vcTopUsersLimit=5;refreshAll()">' + guildOpts + '</select>' : '') +
          (vcMonthOpts ? '<select onchange="selectedVcMonth=this.value;vcTopUsersLimit=5;refreshAll()">' + vcMonthOpts + '</select>' : '') +
          (c.selectedGuildId ? '<button type="button" class="danger" onclick="resetGuildVcStatsDirect(\\'' + esc(c.selectedGuildId) + '\\')" title="選択中サーバーの通話統計と入退室ログをリセットします">🗑️ このサーバーの統計をリセット</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="grid" style="margin-bottom:12px">' +
        '<div class="card" style="margin:0;padding:10px"><div class="kpi-label">合計通話時間</div><div class="kpi" style="font-size:1.3rem">' + esc(fmtVcDur(vc.totalSeconds)) + '</div><div class="muted" style="font-size:0.76rem">対象月: ' + esc(vc.month || "-") + '</div></div>' +
        '<div class="card" style="margin:0;padding:10px"><div class="kpi-label">VC アクティブ回数</div><div class="kpi" style="font-size:1.3rem">' + (vc.totalSessions || 0).toLocaleString() + ' 回</div><div class="muted" style="font-size:0.76rem">VCに誰かが入室した回数</div></div>' +
        '<div class="card" style="margin:0;padding:10px"><div class="kpi-label">ピーク時間帯</div><div class="kpi" style="font-size:1.25rem;color:var(--accent)">' + esc(vcPeakLabel) + '</div><div class="muted" style="font-size:0.76rem">JST 0〜23時</div></div>' +
      '</div>' +
      '<div class="grid-2" style="margin-bottom:12px">' +
        '<div><div style="font-weight:700;font-size:0.86rem;margin-bottom:6px">🏆 通話時間ランキング' + (allVcUsers.length > 5 ? '（' + visibleVcUsers.length + ' / ' + allVcUsers.length + '人）' : ' Top 5') + '</div>' + vcUsersHtml + '</div>' +
        '<div><div style="font-weight:700;font-size:0.86rem;margin-bottom:6px">🤝 よく一緒に話す仲良しペア Top 5</div>' + vcPairsHtml + '</div>' +
      '</div>' +
      '<div>' +
        '<div style="font-weight:700;font-size:0.84rem;margin-bottom:6px">🕒 時間帯別（0〜23時 JST）通話アクティビティ</div>' +
        '<div class="mini-bars">' + vcHourBarsHtml + '</div>' +
      '</div>' +
      '<div style="margin-top:14px">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">' +
          '<div style="font-weight:700;font-size:0.86rem">🚪 VC 入退室ログ（' + visibleVcLogs.length + ' / ' + filteredVcLogs.length + '件）</div>' +
          '<div class="row" style="gap:4px;flex-wrap:wrap">' +
            [
              ["all", "すべて"],
              ["join", "🟢 入室"],
              ["leave", "🔴 退出"],
              ["move", "🔀 移動"],
            ].map(([k, lbl]) => '<button type="button" class="' + (vcAccessLogFilter === k ? 'active' : '') + '" style="padding:2px 8px;font-size:0.75rem" onclick="vcAccessLogFilter=\\'' + k + '\\';vcAccessLogLimit=10;render()">' + lbl + '</button>').join("") +
          '</div>' +
        '</div>' +
        '<table><thead><tr><th>日時</th><th>操作</th><th>メンバー</th><th>チャンネル</th><th>滞在時間</th></tr></thead><tbody>' + vcAccessRowsHtml + '</tbody></table>' +
        vcLogPagerHtml +
      '</div>' +
    '</div>'
  );
}
`;
