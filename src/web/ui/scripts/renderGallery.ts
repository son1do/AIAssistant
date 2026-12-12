export const DASHBOARD_SCRIPT_RENDER_GALLERY = `
async function refreshGallery() {
  const inp = document.getElementById("gallery-search-input");
  if (inp) galleryQuery = inp.value;
  const params = new URLSearchParams();
  const gid = galleryGuildId || globalGuildFilter || "";
  if (gid) params.set("guildId", gid);
  if (galleryQuery.trim()) params.set("q", galleryQuery.trim());
  if (galleryCategory && galleryCategory !== "all") params.set("category", galleryCategory);
  if (galleryTag) params.set("tag", galleryTag);
  try {
    state.gallery = await api("/api/gallery" + (params.toString() ? "?" + params.toString() : ""));
    if (activeTab === "gallery") render();
  } catch (err) {
    showToast("画像ギャラリー取得エラー: " + (err instanceof Error ? err.message : String(err)), "error");
  }
}

function setGalleryQuickSearch(q) {
  galleryQuery = q;
  galleryTag = "";
  const inp = document.getElementById("gallery-search-input");
  if (inp) inp.value = q;
  refreshGallery();
}

function setGalleryCategory(cat) {
  galleryCategory = cat;
  refreshGallery();
}

function toggleGalleryTag(tag) {
  galleryTag = galleryTag === tag ? "" : tag;
  refreshGallery();
}

async function toggleGalleryAutoCollect(guildId, nextEnabled) {
  if (!guildId || guildId === "all") return;
  try {
    await api("/api/gallery/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, enabled: Boolean(nextEnabled) }),
    });
    showToast(nextEnabled ? "🖼️ 画像の自動収集＆AIタグ付けを ON にしました" : "⏸️ このサーバーの画像自動収集を OFF にしました", "ok");
    await refreshGallery();
  } catch (err) {
    alert("設定更新エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function deleteGalleryEntry(guildId, entryId) {
  const ok = await showConfirmDialog("この画像をギャラリー一覧から削除しますか？（Discord 本体のメッセージは削除されません）", {
    title: "🗑️ ギャラリーから削除",
    okLabel: "削除する",
  });
  if (!ok) return;
  try {
    await api("/api/gallery/" + encodeURIComponent(guildId) + "/" + encodeURIComponent(entryId), {
      method: "DELETE",
    });
    if (galleryPreviewId === entryId) galleryPreviewId = "";
    showToast("🗑️ ギャラリーから削除しました", "ok");
    await refreshGallery();
  } catch (err) {
    alert("削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function renderGallery() {
  const g = state.gallery || {
    selectedGuildId: "",
    enabled: true,
    guilds: [],
    totalCount: 0,
    matchedCount: 0,
    appliedDateLabel: null,
    categoryCounts: {},
    topTags: [],
    entries: [],
  };
  const guilds = g.guilds || [];
  const curGid = galleryGuildId || g.selectedGuildId || "";
  const guildOpts =
    '<option value="all"' + (curGid === "all" ? " selected" : "") + '>🌐 全サーバー</option>' +
    guilds.map((x) =>
      '<option value="' + esc(x.guildId) + '"' + (x.guildId === curGid ? " selected" : "") + '>' +
      esc(x.guildName) + ' (' + (x.count || 0) + '枚)</option>',
    ).join("");

  const catMeta = [
    ["all", "📦 すべて", g.totalCount || 0],
    ["food", "🍜 飯テロ", g.categoryCounts?.food || 0],
    ["screenshot", "🖥️ スクショ", g.categoryCounts?.screenshot || 0],
    ["illustration", "🎨 イラスト", g.categoryCounts?.illustration || 0],
    ["photo", "📷 写真", g.categoryCounts?.photo || 0],
    ["meme", "😂 ネタ", g.categoryCounts?.meme || 0],
    ["other", "📁 その他", g.categoryCounts?.other || 0],
  ];
  const catLabelMap = {
    food: "🍜 飯テロ",
    screenshot: "🖥️ スクショ",
    illustration: "🎨 イラスト",
    photo: "📷 写真",
    meme: "😂 ネタ",
    other: "📁 その他",
  };

  const catBtnsHtml = catMeta.map(([k, lbl, cnt]) =>
    '<button type="button" class="' + (galleryCategory === k ? "active" : "") + '" style="padding:4px 10px;font-size:0.78rem" onclick="setGalleryCategory(\\'' + k + '\\')">' +
      lbl + ' <span class="muted">(' + cnt + ')</span>' +
    '</button>',
  ).join("");

  const topTags = Array.isArray(g.topTags) ? g.topTags : [];
  const tagCloudHtml = topTags.length > 0
    ? '<div class="row" style="gap:5px;flex-wrap:wrap;margin-top:8px;align-items:center">' +
        '<span class="muted" style="font-size:0.74rem">🏷️ 人気タグ:</span>' +
        topTags.map((t) => {
          const safeTag = esc(t.tag).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
          return '<button type="button" class="' + (galleryTag === t.tag ? "active" : "") + '" style="padding:2px 8px;border-radius:999px;font-size:0.74rem" onclick="toggleGalleryTag(\\'' + safeTag + '\\')">#' + esc(t.tag) + ' <span class="muted">' + t.count + '</span></button>';
        }).join("") +
      '</div>'
    : '';

  const entries = Array.isArray(g.entries) ? g.entries : [];
  const previewEntry = galleryPreviewId ? entries.find((e) => e.id === galleryPreviewId) : null;
  const previewModalHtml = previewEntry
    ? '<div style="margin-bottom:12px;padding:12px;border-radius:12px;background:var(--card2);border:1px solid var(--accent)">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px">' +
          '<div><strong>' + esc(previewEntry.summary || previewEntry.fileName) + '</strong> <span class="badge">' + (catLabelMap[previewEntry.category] || previewEntry.category) + '</span> ' + (previewEntry.aiTagged ? '<span class="badge ok">✨ AIタグ</span>' : '') + '</div>' +
          '<div class="row" style="gap:6px">' +
            (previewEntry.messageUrl ? '<a href="' + esc(previewEntry.messageUrl) + '" target="_blank" rel="noopener noreferrer" style="padding:4px 10px;border-radius:7px;border:1px solid var(--border);background:var(--card);color:var(--text);text-decoration:none;font-size:0.78rem">💬 元メッセージを開く</a>' : '') +
            '<button type="button" onclick="galleryPreviewId=\\'\\';render()">✕ 閉じる</button>' +
          '</div>' +
        '</div>' +
        '<div style="text-align:center;background:rgba(0,0,0,0.28);border-radius:10px;padding:8px;margin-bottom:8px">' +
          '<img src="' + esc(previewEntry.imageUrl) + '" referrerpolicy="no-referrer" alt="" style="max-width:100%;max-height:520px;object-fit:contain;border-radius:6px" />' +
        '</div>' +
        '<div class="muted" style="font-size:0.78rem">' +
          '投稿者: <strong>' + esc(previewEntry.authorName) + '</strong> / #' + esc(previewEntry.channelName || previewEntry.channelId) +
          ' / ' + new Date(previewEntry.createdAt).toLocaleString("ja-JP") +
          (previewEntry.caption ? '<div style="margin-top:4px;color:var(--text)">「' + esc(previewEntry.caption) + '」</div>' : '') +
        '</div>' +
        '<div class="row" style="gap:5px;flex-wrap:wrap;margin-top:6px">' +
          (previewEntry.tags || []).map((t) => '<span class="badge">#' + esc(t) + '</span>').join("") +
        '</div>' +
      '</div>'
    : '';

  const gridHtml = entries.length === 0
    ? '<div class="muted" style="padding:28px 12px;text-align:center">条件に一致する画像はまだありません。Discord チャンネルに画像が貼られると、Gemini が自動でタグ付けしてここにアルバム登録します。</div>'
    : '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">' +
        entries.map((e) => {
          const dt = new Date(e.createdAt);
          const dateStr = dt.getFullYear() + "/" + (dt.getMonth() + 1) + "/" + dt.getDate();
          const safeId = esc(e.id).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
          const safeGid = esc(e.guildId).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
          return '<div style="display:flex;flex-direction:column;border-radius:12px;overflow:hidden;background:var(--card2);border:1px solid var(--border)">' +
            '<div style="position:relative;aspect-ratio:16/10;background:rgba(0,0,0,0.3);cursor:pointer;overflow:hidden" onclick="galleryPreviewId=\\'' + safeId + '\\';render()">' +
              '<img src="' + esc(e.imageUrl) + '" loading="lazy" referrerpolicy="no-referrer" alt="" style="width:100%;height:100%;object-fit:cover;display:block" />' +
              '<span style="position:absolute;top:6px;left:6px;padding:2px 7px;border-radius:999px;font-size:0.7rem;background:rgba(15,23,42,0.82);color:#f8fafc;backdrop-filter:blur(4px)">' + (catLabelMap[e.category] || e.category) + '</span>' +
            '</div>' +
            '<div style="padding:9px 10px;display:flex;flex-direction:column;gap:5px;flex:1">' +
              '<div style="font-size:0.82rem;font-weight:700;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(e.summary || e.caption || e.fileName) + '</div>' +
              '<div class="row" style="gap:4px;flex-wrap:wrap">' +
                (e.tags || []).slice(0, 5).map((t) => {
                  const safeT = esc(t).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
                  return '<button type="button" style="padding:1px 6px;font-size:0.68rem;border-radius:999px" onclick="toggleGalleryTag(\\'' + safeT + '\\')">#' + esc(t) + '</button>';
                }).join("") +
              '</div>' +
              '<div class="row" style="justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px;border-top:1px dashed rgba(128,128,128,0.2);font-size:0.72rem">' +
                '<span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:130px" title="' + esc(e.authorName) + ' / #' + esc(e.channelName || "") + '">' + esc(e.authorName) + ' ・ ' + dateStr + '</span>' +
                '<div class="row" style="gap:4px">' +
                  (e.messageUrl ? '<a href="' + esc(e.messageUrl) + '" target="_blank" rel="noopener noreferrer" title="Discord 元メッセージへ" style="text-decoration:none;font-size:0.78rem">💬</a>' : '') +
                  '<button type="button" class="danger" style="padding:1px 6px;font-size:0.7rem" title="ギャラリーから削除" onclick="deleteGalleryEntry(\\'' + safeGid + '\\',\\'' + safeId + '\\')">🗑️</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>';
        }).join("") +
      '</div>';

  return (
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
        '<div><h2 style="margin:0">🖼️ サーバー画像ギャラリー＆AI 自動タグ検索 (' + (g.matchedCount || 0) + ' / ' + (g.totalCount || 0) + '枚)</h2>' +
        '<div class="muted" style="font-size:0.78rem">貼られたスクショ・飯テロ・イラストを Gemini が自動タグ付け。自然言語の日付検索（例: <code>先月のスクショ</code>）にも対応しています。</div></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">' +
          '<select id="gallery-guild-select" onchange="galleryGuildId=this.value;refreshGallery()" style="min-width:170px">' + guildOpts + '</select>' +
          (curGid && curGid !== "all"
            ? '<button type="button" class="' + (g.enabled ? "active" : "") + '" onclick="toggleGalleryAutoCollect(\\'' + esc(curGid) + '\\',' + (!g.enabled) + ')">' + (g.enabled ? "🟢 自動収集: ON" : "⚪ 自動収集: OFF") + '</button>'
            : '') +
        '</div>' +
      '</div>' +
      '<div class="row card-head-keep" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
        '<input id="gallery-search-input" value="' + esc(galleryQuery) + '" placeholder="キーワード・タグ・自然言語で検索（例: ラーメン / 先月のスクショ / 今月のイラスト）..." style="flex:1;min-width:220px" onkeydown="if(event.key===\\'Enter\\'){refreshGallery()}" />' +
        '<button type="button" class="primary" onclick="refreshGallery()">🔍 検索</button>' +
        ((galleryQuery || galleryTag || galleryCategory !== "all")
          ? '<button type="button" onclick="galleryQuery=\\'\\';galleryTag=\\'\\';galleryCategory=\\'all\\';refreshGallery()">クリア</button>'
          : '') +
      '</div>' +
      '<div class="row" style="gap:5px;flex-wrap:wrap;margin-bottom:8px;align-items:center">' +
        '<span class="muted" style="font-size:0.74rem">クイック検索:</span>' +
        ["ラーメン", "先月のスクショ", "今月の飯テロ", "イラスト", "昨日の写真"].map((q) =>
          '<button type="button" style="padding:2px 8px;font-size:0.74rem" onclick="setGalleryQuickSearch(\\'' + q + '\\')">' + q + '</button>',
        ).join("") +
        (g.appliedDateLabel ? '<span class="badge ok">📅 期間フィルタ: ' + esc(g.appliedDateLabel) + '</span>' : '') +
        (galleryTag ? '<span class="badge ok">🏷️ #' + esc(galleryTag) + '</span>' : '') +
      '</div>' +
      '<div class="row" style="gap:5px;flex-wrap:wrap">' + catBtnsHtml + '</div>' +
      tagCloudHtml +
    '</div>' +
    '<div class="card">' +
      previewModalHtml +
      gridHtml +
    '</div>'
  );
}
`;
