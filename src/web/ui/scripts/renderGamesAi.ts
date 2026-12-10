export const DASHBOARD_SCRIPT_RENDER_GAMES_AI = `async function loadArenaMonth(month, scope) {
  const nextScope = scope || arenaScope || "all";
  const nextMonth = month || arenaMonth;
  arenaScope = nextScope;
  arenaMonth = nextMonth;
  try {
    const qs = "month=" + encodeURIComponent(nextMonth) +
      "&scope=" + encodeURIComponent(nextScope) +
      (globalGuildFilter ? "&guildId=" + encodeURIComponent(globalGuildFilter) : "");
    arenaCustomData = await api("/api/games/arena?" + qs);
    render();
  } catch (err) {
    alert("アリーナボード取得エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function setArenaScope(scope) {
  arenaScope = scope === "monthly" ? "monthly" : "all";
  if (globalGuildFilter || arenaMonth !== new Date().toISOString().slice(0, 7)) {
    void loadArenaMonth(arenaMonth, arenaScope);
  } else {
    arenaCustomData = null;
    render();
  }
}

async function removeOgiriHofDirect(scopeId, createdAt, userId) {
  if (!(await showConfirmDialog("この大喜利 殿堂入り回答を削除しますか？", { title: "🗑️ 殿堂入り回答の削除", okLabel: "削除する" }))) return;
  await api(
    "/api/games/ogiri-hof/" +
      encodeURIComponent(scopeId) +
      "/" +
      encodeURIComponent(String(createdAt)) +
      (userId ? "/" + encodeURIComponent(userId) : ""),
    { method: "DELETE" },
  );
  await refreshAll();
}

function renderGames() {
  const rawGames = state.games;
  const g = globalGuildFilter
    ? {
        ...rawGames,
        gachaCollections: (rawGames.gachaCollections || []).filter((x) => isInGlobalGuild(x.guildId)),
        ogiriHallOfFame: (rawGames.ogiriHallOfFame || []).filter((x) => isInGlobalGuild(x.scopeId)),
        coinEconomy: rawGames.coinEconomy
          ? {
              ...rawGames.coinEconomy,
              byGuild: (rawGames.coinEconomy.byGuild || []).filter((x) => isInGlobalGuild(x.guildId)),
            }
          : rawGames.coinEconomy,
      }
    : rawGames;
  const lbRows = g.leaderboard.length === 0
    ? '<tr><td colspan="4" class="muted">ゲーム戦績はまだありません</td></tr>'
    : g.leaderboard.map((p, i) => '<tr><td>#' + (i + 1) + ' ' + esc(p.name) + '</td><td>' + p.ogiriPlays + '回 (平均 ' + p.ogiriAvg + ')</td><td>' + p.rankingPlays + '回 (最高 ' + p.rankingBest + ')</td><td>' + p.synchroPlays + '回 (一致 ' + p.synchroMatches + ')</td></tr>').join("");
  const gachaRows = g.gachaCollections.length === 0
    ? '<tr><td colspan="6" class="muted">ガチャ記録はまだありません</td></tr>'
    : g.gachaCollections.map((c, i) => '<tr>' +
        '<td>#' + (i + 1) + '</td>' +
        '<td><strong>' + renderUserLink(c.userId, c.userName) + '</strong><div class="muted">' + esc(c.guildName) + '</div></td>' +
        '<td style="min-width:150px"><div>' + c.uniqueCount + ' / ' + c.totalItems + ' <strong>(' + c.completionPercent + '%)</strong></div><div class="bar-bg"><div class="bar-fill ' + (c.completionPercent >= 80 ? 'ok' : '') + '" style="width:' + Math.min(100, c.completionPercent) + '%"></div></div></td>' +
        '<td>UR ' + c.urCount + '種</td>' +
        '<td>' + esc(c.equippedTitle || "-") + '</td>' +
        '<td class="muted">' + c.titles.length + '個</td>' +
      '</tr>').join("");
  const eco = g.coinEconomy || {
    totalCirculatingCoins: 0,
    totalEarnedCoins: 0,
    totalHolders: 0,
    avgCoinsPerHolder: 0,
    totalGachaPulls: 0,
    rarityBreakdown: [],
    byGuild: [],
  };
  const maxEcoCoins = Math.max(1, ...(eco.byGuild || []).map((x) => x.circulatingCoins));
  const ecoGuildRows = (eco.byGuild || []).length === 0
    ? '<tr><td colspan="6" class="muted">コイン流通データはまだありません</td></tr>'
    : eco.byGuild.map((x) => {
        const wPct = Math.max(4, Math.round((x.circulatingCoins / maxEcoCoins) * 100));
        return '<tr>' +
          '<td><strong>' + esc(x.guildName) + '</strong></td>' +
          '<td style="min-width:150px"><div>' + x.circulatingCoins.toLocaleString() + ' C</div><div class="bar-bg"><div class="bar-fill ok" style="width:' + wPct + '%"></div></div></td>' +
          '<td class="muted">' + x.holders + '人 (平均 ' + x.avgCoins.toLocaleString() + ' C)</td>' +
          '<td>' + esc(x.topHolderName) + ' <span class="muted">(' + x.topHolderCoins.toLocaleString() + ' C)</span></td>' +
          '<td>' + x.avgGachaPercent + '%</td>' +
          '<td class="muted">' + x.gachaPulls.toLocaleString() + '回</td>' +
        '</tr>';
      }).join("");
  const rarityChips = (eco.rarityBreakdown || []).length === 0
    ? '<span class="muted">ガチャ排出データなし</span>'
    : eco.rarityBreakdown.map((r) => '<span class="badge ' + (r.rarity === 'UR' ? 'open' : r.rarity === 'SSR' ? 'warn' : 'ok') + '">' + esc(r.rarity) + ': ' + r.count.toLocaleString() + ' (' + r.sharePercent + '%)</span>').join(" ");
  const fortRows = g.todayFortunes.length === 0
    ? '<tr><td colspan="4" class="muted">今日 (' + esc(g.todayKey) + ') のおみくじ結果はありません</td></tr>'
    : g.todayFortunes.map((f) => '<tr><td>' + renderUserLink(f.userId, f.userId) + '</td><td><span class="badge ok">' + esc(f.rank) + '</span></td><td>' + esc(f.summary) + '</td><td class="muted">' + esc(f.luckyItem) + ' / ' + esc(f.luckyColor) + '</td></tr>').join("");
  const allHof = g.ogiriHallOfFame || [];
  const hq = ogiriHofQuery.trim().toLowerCase();
  const filteredHof = !hq
    ? allHof
    : allHof.filter((e) =>
        (e.topic + " " + e.answer + " " + e.author + " " + e.tsukkomi + " " + e.guildName)
          .toLowerCase()
          .includes(hq),
      );
  const hofCards = filteredHof.length === 0
    ? '<div class="muted">' + (allHof.length === 0 ? '大喜利の殿堂入り回答はまだありません（/ogiri で高スコアが出ると自動で記録されます）' : '該当する殿堂入り回答はありません') + '</div>'
    : '<div class="grid-2">' + filteredHof.map((e) =>
        '<div style="background:var(--card2);border:1px solid var(--border);border-radius:10px;padding:12px">' +
          '<div class="row" style="justify-content:space-between;margin-bottom:6px">' +
            '<div class="row">' +
              '<span class="badge ok">💯 ' + e.score + '点</span>' +
              '<strong>' + esc(e.author) + '</strong>' +
              '<span class="muted">' + esc(e.guildName) + '</span>' +
            '</div>' +
            '<button type="button" class="danger" style="padding:2px 8px;font-size:0.74rem" onclick="removeOgiriHofDirect(\\'' + esc(e.scopeId) + '\\',' + Number(e.createdAt) + ',\\'' + esc(e.userId || "") + '\\')">削除</button>' +
          '</div>' +
          '<div class="muted" style="font-size:0.8rem;margin-bottom:6px">🎯 お題: ' + esc(e.topic) + '</div>' +
          (e.photoUrl ? '<div style="margin-bottom:6px"><a href="' + esc(e.photoUrl) + '" target="_blank" rel="noopener">🖼️ 写真お題を開く</a></div>' : '') +
          '<div style="font-size:0.96rem;font-weight:700;padding:8px 10px;border-left:3px solid var(--accent);background:var(--card);border-radius:6px;margin-bottom:6px">「' + esc(e.answer) + '」</div>' +
          '<div style="font-size:0.84rem;margin-bottom:6px">💬 <strong>' + esc(e.judgeLabel || "審査員") + '</strong>: ' + esc(e.tsukkomi) + '</div>' +
          '<div class="muted" style="font-size:0.74rem">' + new Date(e.createdAt).toLocaleString("ja-JP") + '</div>' +
        '</div>'
      ).join("") + '</div>';

  const defaultArena = arenaScope === "monthly" ? g.arenaMonthly : g.arenaAll;
  const arena =
    arenaCustomData &&
    arenaCustomData.scope === arenaScope &&
    arenaCustomData.month === arenaMonth
      ? arenaCustomData
      : defaultArena || {
          month: arenaMonth,
          scope: arenaScope,
          categories: { intro: [], anison: [], bet: [], thanks: [], quiz: [], ogiri: [] },
          overall: [],
          summary: {
            totalIntroCorrect: 0,
            totalAnisonCorrect: 0,
            totalBetResolved: 0,
            totalThanks: 0,
            totalQuizRequests: 0,
            totalOgiriPlays: 0,
          },
        };
  const arenaMedals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];
  const renderArenaCatCard = (title, list, accent) => {
    const rows = !list || list.length === 0
      ? '<div class="muted" style="font-size:0.8rem">記録なし</div>'
      : list.slice(0, 5).map((r, i) =>
          '<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;padding:3px 0;border-bottom:1px dashed rgba(128,128,128,0.18)">' +
            '<span>' + (arenaMedals[i] || "•") + ' ' + renderUserLink(r.userId, r.userName) + '</span>' +
            '<strong style="color:' + accent + '">' + esc(r.subText) + '</strong>' +
          '</div>',
        ).join("");
    return '<div style="background:var(--card2);border:1px solid var(--border);border-top:3px solid ' + accent + ';border-radius:8px;padding:10px">' +
      '<div style="font-weight:700;font-size:0.86rem;margin-bottom:6px">' + title + '</div>' +
      rows +
    '</div>';
  };
  const maxArenaScore = Math.max(1, ...(arena.overall || []).map((x) => x.arenaScore || 0));
  const arenaOverallRows = (arena.overall || []).length === 0
    ? '<tr><td colspan="9" class="muted">対象期間のゲーム＆コミュニティ戦績はまだありません</td></tr>'
    : arena.overall.map((r, i) => {
        const wPct = Math.max(4, Math.round((r.arenaScore / maxArenaScore) * 100));
        return '<tr>' +
          '<td><strong>' + (arenaMedals[i] || ("#" + (i + 1))) + '</strong></td>' +
          '<td><strong>' + renderUserLink(r.userId, r.userName) + '</strong></td>' +
          '<td style="min-width:130px"><div><strong>' + r.arenaScore.toLocaleString() + ' pt</strong></div><div class="bar-bg"><div class="bar-fill ok" style="width:' + wPct + '%"></div></div></td>' +
          '<td>' + r.introCorrect + '</td>' +
          '<td>' + r.anisonCorrect + '</td>' +
          '<td>' + r.betWins + '</td>' +
          '<td>' + r.thanksReceived + '</td>' +
          '<td>' + r.quizScore + '</td>' +
          '<td>' + r.ogiriWins + '勝/' + r.ogiriPlays + '回</td>' +
        '</tr>';
      }).join("");
  const arenaBoardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
        '<h2>🏆 ゲーム＆コミュニティ通算アリーナボード（' + (arenaScope === "monthly" ? esc(arena.month) + " 月間" : "通算") + '）</h2>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="' + (arenaScope === "all" ? "active" : "") + '" onclick="setArenaScope(\\'all\\')">🏆 通算</button>' +
          '<button type="button" class="' + (arenaScope === "monthly" ? "active" : "") + '" onclick="setArenaScope(\\'monthly\\')">📅 月間</button>' +
          '<input id="arena-month-input" type="month" value="' + esc(arenaMonth) + '" onchange="loadArenaMonth(this.value, \\'monthly\\')" />' +
        '</div>' +
      '</div>' +
      '<div class="grid" style="margin-bottom:12px">' +
        renderArenaCatCard("🎵 /intro イントロドン", arena.categories.intro, "#1db954") +
        renderArenaCatCard("🎧 /anison アニソン当て", arena.categories.anison, "#a855f7") +
        renderArenaCatCard("🎰 /bet 勝敗予想", arena.categories.bet, "#f59e0b") +
        renderArenaCatCard("🙏 /thanks ありがとう", arena.categories.thanks, "#ec4899") +
        renderArenaCatCard("❓ /quiz ＆ パーティ", arena.categories.quiz, "#3b82f6") +
        renderArenaCatCard("🎭 /ogiri 大喜利", arena.categories.ogiri, "#ef4444") +
      '</div>' +
      '<h3 style="font-size:0.9rem;margin:8px 0 6px">👑 総合アリーナスコア 横断比較 Top 15</h3>' +
      '<table><thead><tr><th>順位</th><th>メンバー</th><th>総合スコア</th><th>🎵 イントロ</th><th>🎧 アニソン</th><th>🎰 予想的中</th><th>🙏 ありがとう</th><th>❓ クイズ/PT</th><th>🎭 大喜利</th></tr></thead><tbody>' +
        arenaOverallRows +
      '</tbody></table>' +
    '</div>';

  return (
    arenaBoardHtml +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:10px">' +
        '<h2>🎭 大喜利 (/ogiri) 殿堂入りギャラリー (' + filteredHof.length + ' / ' + allHof.length + '件)</h2>' +
        '<input id="ogiri-hof-search" value="' + esc(ogiriHofQuery) + '" placeholder="お題・回答・投稿者・ツッコミで検索..." style="min-width:240px" oninput="ogiriHofQuery=this.value;render()" />' +
      '</div>' +
      hofCards +
    '</div>' +
    '<div class="card"><h2>🏆 パーティゲーム通算戦績 Top 15</h2><table><thead><tr><th>プレイヤー</th><th>大喜利</th><th>ランキング</th><th>シンクロ</th></tr></thead><tbody>' + lbRows + '</tbody></table></div>' +
    '<div class="card"><h2>🪙 コイン経済＆サーバー別流通量</h2>' +
      '<div class="grid">' +
        '<div class="card"><div class="muted">総流通コイン（残高計）</div><div class="kpi">' + eco.totalCirculatingCoins.toLocaleString() + ' C</div></div>' +
        '<div class="card"><div class="muted">累計発行コイン</div><div class="kpi">' + eco.totalEarnedCoins.toLocaleString() + ' C</div></div>' +
        '<div class="card"><div class="muted">保有者数 / 平均残高</div><div class="kpi">' + eco.totalHolders + '人</div><div class="muted">平均 ' + eco.avgCoinsPerHolder.toLocaleString() + ' C</div></div>' +
        '<div class="card"><div class="muted">ガチャ総排出数</div><div class="kpi">' + eco.totalGachaPulls.toLocaleString() + ' 回</div></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px"><span class="muted">レア別排出:</span>' + rarityChips + '</div>' +
      '<table><thead><tr><th>サーバー</th><th>流通コイン</th><th>保有者 / 平均</th><th>トップ保有者</th><th>平均図鑑率</th><th>排出数</th></tr></thead><tbody>' + ecoGuildRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🎰 ガチャ図鑑コンプリート率ランキング</h2><table><thead><tr><th>順位</th><th>ユーザー</th><th>コンプ率</th><th>UR</th><th>装備中称号</th><th>所持数</th></tr></thead><tbody>' + gachaRows + '</tbody></table></div>' +
    '<div class="card"><h2>⛩️ 本日の AI おみくじ (' + esc(g.todayKey) + ')</h2><table><thead><tr><th>ユーザーID</th><th>運勢</th><th>総評</th><th>ラッキー</th></tr></thead><tbody>' + fortRows + '</tbody></table></div>'
  );
}

function renderAiSettings() {
  const rawAi = state.ai;
  const a = globalGuildFilter
    ? {
        ...rawAi,
        channels: (rawAi.channels || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
        memories: (rawAi.memories || []).filter((x) => isChannelInGlobalGuild(x.channelId)),
      }
    : rawAi;
  const chRows = a.channels.length === 0
    ? '<tr><td colspan="6" class="muted">カスタム設定のあるチャンネルはありません</td></tr>'
    : a.channels.map((c) => '<tr><td>' + formatChannelDisplay(c.channelId) + '</td><td>' + esc(c.model || "既定") + '</td><td>' + esc(c.persona || "既定") + '</td><td>' + esc(c.thinkingLevel || "既定") + '</td><td>' + esc(c.translateBridge || "-") + '</td><td>' + esc(c.stickyTitle || "-") + '</td></tr>').join("");
  const memChannels = [...new Set(a.memories.map((m) => m.channelId))];
  const mq = memQuery.trim().toLowerCase();
  const filteredMems = a.memories.filter((m) =>
    (!memChannelFilter || m.channelId === memChannelFilter) &&
    (!mq || m.text.toLowerCase().includes(mq) || getChannelLabel(m.channelId).toLowerCase().includes(mq) || String(m.addedBy || "").toLowerCase().includes(mq))
  );
  const memChFilterOpts = ['<option value="">全チャンネル</option>']
    .concat(memChannels.map((ch) => '<option value="' + esc(ch) + '"' + (memChannelFilter === ch ? " selected" : "") + '>' + esc(getChannelLabel(ch)) + '</option>'))
    .join("");
  const memRows = filteredMems.length === 0
    ? '<tr><td colspan="4" class="muted">' + (a.memories.length === 0 ? "登録済みの記憶メモはありません" : "該当する記憶メモはありません") + '</td></tr>'
    : filteredMems.map((m) => {
        const key = m.channelId + ":" + m.id;
        const mainRow =
          '<tr>' +
            '<td>' + esc(getChannelLabel(m.channelId)) + '</td>' +
            '<td>' + esc(m.text) + '</td>' +
            '<td class="muted">' + esc(m.addedBy) + '</td>' +
            '<td><div class="row">' +
              '<button class="' + (editingMemKey === key ? "active" : "") + '" onclick="editingMemKey=editingMemKey===\\'' + esc(key) + '\\'?\\'\\':\\'' + esc(key) + '\\';copyingMemKey=\\'\\';render()">✏️ 編集</button>' +
              '<button class="' + (copyingMemKey === key ? "active" : "") + '" onclick="copyingMemKey=copyingMemKey===\\'' + esc(key) + '\\'?\\'\\':\\'' + esc(key) + '\\';editingMemKey=\\'\\';render()">📋 コピー</button>' +
              '<button class="danger" onclick="removeMemory(\\'' + esc(m.channelId) + '\\',\\'' + esc(m.id) + '\\')">削除</button>' +
            '</div></td>' +
          '</tr>';
        if (editingMemKey === key) {
          return mainRow +
            '<tr style="background:var(--card2)"><td colspan="4"><div class="row">' +
              '<textarea id="mem-edit-text" rows="2" style="flex:1;min-width:240px">' + esc(m.text) + '</textarea>' +
              '<button onclick="saveMemoryInlineEdit(\\'' + esc(m.channelId) + '\\',\\'' + esc(m.id) + '\\')">💾 保存</button>' +
              '<button onclick="editingMemKey=\\'\\';render()">閉じる</button>' +
            '</div></td></tr>';
        }
        if (copyingMemKey === key) {
          return mainRow +
            '<tr style="background:var(--card2)"><td colspan="4"><div class="row">' +
              '<span class="muted">コピー先チャンネル:</span>' +
              buildChannelPicker("mem-copy-ch", "コピー先チャンネルID") +
              '<button onclick="copyMemoryToChannel(\\'' + esc(m.channelId) + '\\',\\'' + esc(m.id) + '\\')">📋 コピー実行</button>' +
              '<button onclick="copyingMemKey=\\'\\';render()">閉じる</button>' +
            '</div></td></tr>';
        }
        return mainRow;
      }).join("");
  const histRows = (a.conversations || []).length === 0
    ? '<tr><td colspan="3" class="muted">保持中の会話履歴はありません</td></tr>'
    : a.conversations.map((h) => '<tr><td>' + formatChannelDisplay(h.channelId) + '</td><td>' + h.messageCount + ' 件</td><td><button class="danger" onclick="clearChannelHistory(\\'' + esc(h.channelId) + '\\')">履歴リセット</button></td></tr>').join("");
  const presetOpts = (a.personaPresets || [])
    .map((p) => '<option value="' + esc(p.key) + '">' + esc(p.label) + '</option>')
    .join("");
  const personaChPicker = buildChannelPicker("persona-ch", "チャンネルID").replace(
    'id="persona-ch"',
    'id="persona-ch" onchange="loadPersonaForChannel()"',
  );
  return (
    '<div class="card"><h2>⚙️ チャンネル別 AI・固定設定 (' + a.channels.length + '件)</h2>' +
      '<div class="row" style="margin-bottom:10px">' +
        buildChannelPicker("ai-ch", "チャンネルID") +
        '<input id="ai-model" placeholder="モデルID (空=既定)" style="min-width:190px" />' +
        '<select id="ai-thinking"><option value="high">思考: high (既定)</option><option value="medium">思考: medium</option><option value="low">思考: low</option></select>' +
        '<button onclick="saveChannelAiSettings()">💾 設定保存</button>' +
      '</div>' +
      '<table><thead><tr><th>チャンネル</th><th>モデル</th><th>キャラ</th><th>思考レベル</th><th>翻訳ブリッジ</th><th>固定案内</th></tr></thead><tbody>' + chRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>🎭 チャンネル別ペルソナ（キャラ設定）直接編集</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        personaChPicker +
        '<select id="persona-preset">' + presetOpts + '</select>' +
        '<button onclick="saveChannelPersona(\\'preset\\')">🎭 プリセット適用</button>' +
      '</div>' +
      '<div class="row">' +
        '<textarea id="persona-custom" rows="3" style="flex:1;min-width:260px" placeholder="カスタムシステムプロンプトを入力（例: 関西弁で簡潔に答えるシニアエンジニアとして振る舞って）"></textarea>' +
        '<button onclick="saveChannelPersona(\\'custom\\')">💾 カスタム保存</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>🔕 チャンネル別ミュート＆自動翻訳ブリッジ</h2><div class="row">' +
      buildChannelPicker("ctrl-ch", "チャンネルID") +
      '<button onclick="setChannelMuteDirect(true)">🔕 ミュートON</button>' +
      '<button onclick="setChannelMuteDirect(false)">🔔 ミュートOFF</button>' +
      '<select id="ctrl-bridge"><option value="off">翻訳ブリッジ: OFF</option><option value="ja-en">日 ⇔ 英</option><option value="ja-ko">日 ⇔ 韓</option><option value="ja-zh">日 ⇔ 中</option><option value="en-ko">英 ⇔ 韓</option></select>' +
      '<button onclick="setTranslateBridgeDirect()">🌐 翻訳切替</button>' +
    '</div></div>' +
    '<div class="card"><h2>📌 固定メッセージ (/sticky) ビルダー＆編集</h2>' +
      '<div class="row" style="margin-bottom:8px">' +
        buildChannelPicker("sticky-ch", "チャンネルID").replace('id="sticky-ch"', 'id="sticky-ch" onchange="loadStickyFormForChannel()"') +
        '<input id="sticky-title" placeholder="タイトル (任意)" oninput="updateStickyPreview()" />' +
        '<input id="sticky-cd" type="number" min="3" max="300" value="10" style="width:90px" title="再掲待ち秒数 (3〜300秒)" oninput="updateStickyPreview()" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<textarea id="sticky-content" rows="2" style="flex:1;min-width:260px" placeholder="チャンネル最下部に固定表示する案内文" oninput="updateStickyPreview()"></textarea>' +
        '<button onclick="saveStickyDirect(true, false)">💾 保存</button>' +
        '<button onclick="saveStickyDirect(true, true)">🚀 保存＆即時投稿</button>' +
        '<button class="danger" onclick="saveStickyDirect(false, false)">解除</button>' +
      '</div>' +
      '<div id="sticky-preview-box" class="embed-preview" style="border-left-color:#fbbc04">' +
        '<div class="embed-preview-title">📌 このチャンネルの案内</div>' +
        '<div class="embed-preview-desc">チャンネルを選択すると既存の固定メッセージを読み込み、入力内容がリアルタイムでプレビューされます。</div>' +
      '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🧠 記憶メモ管理 (' + filteredMems.length + ' / ' + a.memories.length + '件)</h2>' +
        '<div class="row">' +
          '<a href="' + withToken("/api/memories/export" + (memChannelFilter ? "?channelId=" + encodeURIComponent(memChannelFilter) : "")) + '"><button type="button">📥 JSON エクスポート</button></a>' +
          '<button type="button" onclick="document.getElementById(\\'mem-import-file\\').click()">📤 JSON インポート</button>' +
          '<input id="mem-import-file" type="file" accept=".json,application/json" style="display:none" onchange="importMemoriesFile(this)" />' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<input id="mem-search" value="' + esc(memQuery) + '" placeholder="🔍 チャンネル横断で記憶メモを検索..." style="flex:1;min-width:220px" oninput="memQuery=this.value;render()" />' +
        '<select onchange="memChannelFilter=this.value;render()">' + memChFilterOpts + '</select>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px">' + buildChannelPicker("mem-ch", "チャンネルID") + '<input id="mem-text" style="flex:1;min-width:220px" placeholder="追加する前提知識・メモ" /><button onclick="addMemory()">＋ 追加</button></div>' +
      '<table><thead><tr><th>チャンネル</th><th>内容</th><th>登録者</th><th>操作</th></tr></thead><tbody>' + memRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><h2>💬 チャンネル会話履歴 (' + (a.conversations || []).length + '件)</h2><table><thead><tr><th>チャンネルID</th><th>保持メッセージ数</th><th>操作</th></tr></thead><tbody>' + histRows + '</tbody></table></div>'
  );
}

function renderPlayground() {
  const a = state.ai || { personaPresets: [], defaultModel: "" };
  const chList = state.overview?.textChannels || [];
  const chOpts = ['<option value="">(チャンネル設定を引き継がない)</option>']
    .concat(chList.map((c) => '<option value="' + esc(c.id) + '"' + (playgroundDraft.channelId === c.id ? " selected" : "") + '>' + esc(c.guildName) + ' / #' + esc(c.name) + '</option>'))
    .join("");
  const presetOpts = ['<option value="">(チャンネル既定 / 標準)</option>']
    .concat((a.personaPresets || []).map((p) => '<option value="' + esc(p.key) + '"' + (playgroundDraft.presetKey === p.key ? " selected" : "") + '>' + esc(p.label) + '</option>'))
    .join("");
  const thinkOpts = [
    ["", "思考レベル: 自動 (チャンネル既定 / high)"],
    ["high", "思考レベル: high"],
    ["medium", "思考レベル: medium"],
    ["low", "思考レベル: low"],
  ].map(([v, label]) => '<option value="' + v + '"' + (playgroundDraft.thinkingLevel === v ? " selected" : "") + '>' + label + '</option>').join("");

  const renderSideResult = (label, r) => {
    if (!r) return '<div class="pg-output muted">未実行</div>';
    if (!r.ok) {
      return '<div class="row" style="margin-bottom:6px"><span class="badge open">' + label + ': ' + esc(r.requestedModel) + '</span></div>' +
        '<div class="pg-output log-err">❌ ' + esc(r.error || "エラー") + '</div>';
    }
    return '<div class="row" style="margin-bottom:6px">' +
        '<span class="badge ok">' + label + ': ' + esc(r.usedModel) + '</span>' +
        '<span class="badge warn">' + r.latencyMs + ' ms</span>' +
        '<span class="muted">' + String(r.text || "").length + ' 文字</span>' +
      '</div>' +
      '<div class="pg-output">' + esc(r.text) + '</div>';
  };

  let resultHtml = "";
  if (playgroundRunning) {
    resultHtml = '<div class="pg-output muted">⏳ Gemini に問い合わせ中...</div>';
  } else if (playgroundError) {
    resultHtml = '<div class="pg-output log-err">❌ エラー: ' + esc(playgroundError) + '</div>';
  } else if (playgroundMode === "compare") {
    if (playgroundCompareResult) {
      const cr = playgroundCompareResult;
      const diffBadge =
        cr.resultA?.ok && cr.resultB?.ok
          ? '<span class="badge ok">⚡ ' +
              (cr.resultA.latencyMs <= cr.resultB.latencyMs
                ? "モデル A が " + (cr.resultB.latencyMs - cr.resultA.latencyMs) + " ms 高速"
                : "モデル B が " + (cr.resultA.latencyMs - cr.resultB.latencyMs) + " ms 高速") +
            '</span>'
          : "";
      resultHtml =
        '<div class="row" style="margin-bottom:8px">' +
          '<span class="badge">思考: ' + esc(cr.appliedThinkingLevel || "-") + '</span>' +
          '<span class="badge">ペルソナ: ' + esc(cr.appliedPersonaLabel || "標準") + '</span>' +
          diffBadge +
        '</div>' +
        '<div class="grid-2">' +
          '<div>' + renderSideResult("🅰️ モデル A", cr.resultA) + '</div>' +
          '<div>' + renderSideResult("🅱️ モデル B", cr.resultB) + '</div>' +
        '</div>';
    } else {
      resultHtml = '<div class="pg-output muted">2 つのモデル（例: Flash vs Pro）を並列実行し、応答品質と速度を左右比較します。</div>';
    }
  } else if (playgroundResult) {
    resultHtml =
      '<div class="row" style="margin-bottom:8px">' +
        '<span class="badge ok">モデル: ' + esc(playgroundResult.usedModel) + '</span>' +
        '<span class="badge">思考: ' + esc(playgroundResult.appliedThinkingLevel || "-") + '</span>' +
        '<span class="badge">ペルソナ: ' + esc(playgroundResult.appliedPersonaLabel || "標準") + '</span>' +
        '<span class="badge warn">応答: ' + playgroundResult.latencyMs + ' ms</span>' +
      '</div>' +
      '<div class="pg-output">' + esc(playgroundResult.text) + '</div>';
  } else {
    resultHtml = '<div class="pg-output muted">ここに Gemini の応答結果が表示されます（Discord には投稿されません。使用量は「AIプレイグラウンド」として集計されます）。</div>';
  }

  const allTemplates = BUILTIN_PG_TEMPLATES.concat(customPgTemplates);
  const tplChips = allTemplates.map((t) =>
    '<div class="row" style="gap:4px;background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:4px 8px">' +
      '<button type="button" style="border:none;background:transparent;padding:2px 4px" onclick="applyPgTemplate(\\'' + esc(t.id) + '\\')">' + esc(t.name) + '</button>' +
      (t.builtin ? '' : '<button type="button" class="danger" style="padding:1px 6px;font-size:0.72rem" onclick="deletePgTemplate(\\'' + esc(t.id) + '\\')">×</button>') +
    '</div>'
  ).join("");

  const modelInputs = playgroundMode === "compare"
    ? '<input id="pg-model-a" style="min-width:170px" value="' + esc(playgroundDraft.modelA) + '" placeholder="モデル A (例: gemini-2.5-flash)" oninput="playgroundDraft.modelA=this.value" />' +
      '<span class="muted">vs</span>' +
      '<input id="pg-model-b" style="min-width:170px" value="' + esc(playgroundDraft.modelB) + '" placeholder="モデル B (例: gemini-2.5-pro)" oninput="playgroundDraft.modelB=this.value" />'
    : '<input id="pg-model" style="min-width:190px" value="' + esc(playgroundDraft.model) + '" placeholder="モデルID (空=' + esc(a.defaultModel || "既定") + ')" oninput="playgroundDraft.model=this.value" />';

  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>📚 プロンプトテンプレート集（ワンクリック呼出＆保存）</h2>' +
        '<div class="row"><input id="pg-tpl-name" placeholder="保存するテンプレート名" style="min-width:180px" /><button type="button" onclick="savePgTemplate()">💾 現在のプロンプトを保存</button></div>' +
      '</div>' +
      '<div class="row">' + tplChips + '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>🧪 AI プレイグラウンド（Gemini 直接テスト）</h2>' +
        '<div class="row">' +
          '<button class="' + (playgroundMode === "single" ? "active" : "") + '" onclick="playgroundMode=\\'single\\';render()">🧪 シングル実行</button>' +
          '<button class="' + (playgroundMode === "compare" ? "active" : "") + '" onclick="playgroundMode=\\'compare\\';render()">⚖️ A/B 左右比較 (Flash vs Pro)</button>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<select id="pg-ch" style="min-width:220px" onchange="playgroundDraft.channelId=this.value">' + chOpts + '</select>' +
        '<select id="pg-preset" onchange="playgroundDraft.presetKey=this.value">' + presetOpts + '</select>' +
        modelInputs +
        '<select id="pg-thinking" onchange="playgroundDraft.thinkingLevel=this.value">' + thinkOpts + '</select>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<textarea id="pg-sys" rows="2" style="width:100%" placeholder="カスタムシステムプロンプト（任意・入力するとプリセットより優先）" oninput="playgroundDraft.customInstruction=this.value">' + esc(playgroundDraft.customInstruction) + '</textarea>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px">' +
        '<textarea id="pg-prompt" rows="4" style="width:100%" placeholder="テストしたいプロンプトを入力..." oninput="playgroundDraft.prompt=this.value">' + esc(playgroundDraft.prompt) + '</textarea>' +
      '</div>' +
      '<div class="row">' +
        '<button onclick="runAiPlayground()"' + (playgroundRunning ? " disabled" : "") + '>' + (playgroundRunning ? "⏳ 実行中..." : playgroundMode === "compare" ? "⚖️ 左右比較を実行" : "▶ テスト実行") + '</button>' +
        '<button onclick="playgroundResult=null;playgroundCompareResult=null;playgroundError=\\'\\';render()">🗑️ 結果クリア</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>💬 応答プレビュー</h2>' + resultHtml + '</div>'
  );
}
`;
