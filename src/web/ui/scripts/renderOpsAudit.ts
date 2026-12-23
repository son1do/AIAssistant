export const DASHBOARD_SCRIPT_RENDER_OPS_AUDIT = `async function addExternalWebhookDirect() {
  const nameEl = document.getElementById("ewh-name");
  const urlEl = document.getElementById("ewh-url");
  const fmtEl = document.getElementById("ewh-format");
  const secEl = document.getElementById("ewh-secret");
  const name = nameEl ? nameEl.value.trim() : "";
  const url = urlEl ? urlEl.value.trim() : "";
  const format = fmtEl ? fmtEl.value : "generic";
  const secret = secEl ? secEl.value.trim() : "";
  const events = ["anomaly", "budget", "monitor", "error", "breaker"].filter((k) => {
    const cb = document.getElementById("ewh-ev-" + k);
    return cb && cb.checked;
  });
  if (!name || !url) {
    showToast("Webhook 名と URL を入力してください", "err");
    return;
  }
  try {
    await api("/api/ops/external-webhooks", {
      method: "POST",
      body: JSON.stringify({ name, url, format, secret: secret || undefined, events }),
    });
    if (nameEl) nameEl.value = "";
    if (urlEl) urlEl.value = "";
    if (secEl) secEl.value = "";
    showToast("🌐 外部 Webhook「" + name + "」を登録しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("登録エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function toggleExternalWebhookDirect(id, enabled) {
  try {
    await api("/api/ops/external-webhooks/" + encodeURIComponent(id), {
      method: "PATCH",
      body: JSON.stringify({ enabled: Boolean(enabled) }),
    });
    showToast(enabled ? "✅ Webhook 転送を有効化しました" : "⏸️ Webhook 転送を停止しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("切替エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function testExternalWebhookDirect(id) {
  try {
    const res = await api("/api/ops/external-webhooks/" + encodeURIComponent(id) + "/test", {
      method: "POST",
      body: JSON.stringify({}),
    });
    showToast("🧪 テスト送信成功 (HTTP " + (res.status || 200) + ")", "ok");
    await refreshAll();
  } catch (err) {
    showToast("テスト送信失敗: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

async function removeExternalWebhookDirect(id, name) {
  if (!(await showConfirmDialog("外部 Webhook「" + name + "」を削除しますか？", { title: "🗑️ 外部 Webhook の削除", okLabel: "削除する" }))) return;
  try {
    await api("/api/ops/external-webhooks/" + encodeURIComponent(id), { method: "DELETE" });
    showToast("🗑️ 外部 Webhook を削除しました", "ok");
    await refreshAll();
  } catch (err) {
    showToast("削除エラー: " + (err instanceof Error ? err.message : String(err)), "err");
  }
}

function renderOps() {
  const o = state.ops;
  const p = o.presence;
  const bkRows = o.backups.length === 0
    ? '<tr><td colspan="4" class="muted">バックアップファイルはまだありません</td></tr>'
    : o.backups.map((b) => '<tr><td><code>' + esc(b.fileName) + '</code></td><td>' + b.sizeKb + ' KB</td><td class="muted">' + (b.mtimeMs ? new Date(b.mtimeMs).toLocaleString() : '-') + '</td><td class="row"><button type="button" onclick="previewBackupDiff(\\'' + esc(b.fileName) + '\\')">🔍 差分</button><a href="' + withToken("/api/ops/backup/download?file=" + encodeURIComponent(b.fileName)) + '"><button type="button">📥 DL</button></a><button class="danger" onclick="restoreBackup(\\'' + esc(b.fileName) + '\\')">⏪ 復元</button></td></tr>').join("");
  const bkMaxGen = o.backupMaxGenerations ?? 7;
  const bkDiffHtml = !backupDiffPreview
    ? ""
    : (() => {
        const d = backupDiffPreview;
        const changedRows = (d.sections || []).filter((s) => s.delta !== 0 || s.currentKb !== s.backupKb);
        const rowsHtml = changedRows.length === 0
          ? '<tr><td colspan="4" class="muted">現在の state.json と件数・容量の差分はありません</td></tr>'
          : changedRows.slice(0, 25).map((s) => {
              const badge = s.delta > 0
                ? '<span class="badge ok">+' + s.delta + '件</span>'
                : s.delta < 0
                  ? '<span class="badge open">' + s.delta + '件</span>'
                  : '<span class="badge warn">容量変化</span>';
              return '<tr>' +
                '<td><strong>' + esc(s.label) + '</strong> <span class="muted">(<code>' + esc(s.key) + '</code>)</span></td>' +
                '<td>' + s.currentCount.toLocaleString() + ' → <strong>' + s.backupCount.toLocaleString() + '</strong> 件</td>' +
                '<td>' + badge + '</td>' +
                '<td class="muted">' + s.currentKb + ' KB → ' + s.backupKb + ' KB</td>' +
              '</tr>';
            }).join("");
        return '<div style="margin-top:12px;padding:12px;border:1px solid var(--accent);border-radius:8px;background:var(--bg)">' +
          '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
            '<div><strong>🔍 復元前差分プレビュー: <code>' + esc(d.fileName) + '</code></strong> <span class="muted">(サイズ: ' + d.currentTotalKb + ' KB → ' + d.backupTotalKb + ' KB / 変化あり ' + d.changedCount + ' / 変化なし ' + d.unchangedCount + ' セクション)</span></div>' +
            '<div class="row">' +
              '<button type="button" class="danger" onclick="restoreBackup(\\'' + esc(d.fileName) + '\\')">⏪ この内容で復元を実行</button>' +
              '<button type="button" onclick="backupDiffPreview=null;render()">閉じる</button>' +
            '</div>' +
          '</div>' +
          '<table><thead><tr><th>機能データ</th><th>現在 → 復元後</th><th>差分</th><th>容量変化</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
        '</div>';
      })();
  const st = o.storage || {
    totalKb: o.stateSizeKb,
    backupsTotalKb: 0,
    sectionCount: 0,
    warningLevel: "ok",
    sections: [],
  };
  const stBadge =
    st.warningLevel === "high"
      ? '<span class="badge open">🔴 肥大化警告 (5MB+)</span>'
      : st.warningLevel === "warn"
        ? '<span class="badge warn">🟡 容量注意 (1MB+)</span>'
        : '<span class="badge ok">🟢 正常</span>';
  const maxSecBytes = Math.max(1, ...(st.sections || []).map((s) => s.bytes));
  const stRows = (st.sections || []).length === 0
    ? '<tr><td colspan="4" class="muted">state.json に保存されているセクションデータはまだありません</td></tr>'
    : st.sections.slice(0, 20).map((s) => {
        const wPct = Math.max(3, Math.round((s.bytes / maxSecBytes) * 100));
        return '<tr>' +
          '<td><strong>' + esc(s.label) + '</strong> <span class="muted">(<code>' + esc(s.key) + '</code>)</span></td>' +
          '<td class="muted">' + s.entryCount.toLocaleString() + ' 件</td>' +
          '<td style="min-width:160px"><div><strong>' + s.sizeKb + ' KB</strong> <span class="muted">(' + s.sharePercent + '%)</span></div><div class="bar-bg"><div class="bar-fill ' + (s.isHeavy ? 'warn' : 'ok') + '" style="width:' + wPct + '%"></div></div></td>' +
          '<td>' + (s.isHeavy ? '<span class="badge warn">⚠️ 大容量</span>' : '<span class="muted">-</span>') + '</td>' +
        '</tr>';
      }).join("");

  const net = o.networkAccess || {};
  const tsUrls = net.tailscaleUrls || [];
  const isBindAll = net.host === "0.0.0.0" || net.host === "::";
  const tsHttpsUrl = net.tailscaleHttpsUrl || "";
  const tsModeBadge = net.tailscaleFunnelActive
    ? '<span class="badge ok">🌐 Funnel 公開中（外部アクセス可）</span>'
    : net.tailscaleServeActive
      ? '<span class="badge ok">🔒 Serve 公開中（Tailnet 限定）</span>'
      : '<span class="badge">⚪ HTTPS 未公開</span>';
  const tsCardHtml =
    '<div class="card"><h2>🌐 外部アクセス（Tailscale）</h2>' +
      '<div class="row" style="margin-bottom:8px;gap:8px">' +
        '<span class="badge ' + (tsUrls.length > 0 || tsHttpsUrl ? "ok" : "warn") + '">Tailscale: ' + (tsUrls.length > 0 || tsHttpsUrl ? "検出済み" : "未検出") + '</span>' +
        tsModeBadge +
        '<span class="badge ' + (isBindAll ? "ok" : "") + '">Listen: ' + esc((net.host || "127.0.0.1") + ":" + (net.port || 3456)) + '</span>' +
        '<span class="badge ' + (net.tokenEnabled ? "ok" : "warn") + '">トークン認証: ' + (net.tokenEnabled ? "ON (Cookie対応)" : "OFF（外部利用時は設定推奨）") + '</span>' +
      '</div>' +
      (tsHttpsUrl
        ? '<div class="row" style="margin-bottom:8px;padding:8px 10px;border-radius:8px;background:var(--bg);border:1px solid var(--border);flex-wrap:wrap">' +
            '<strong style="font-size:0.84rem">🔒 HTTPS URL:</strong>' +
            '<code data-copy="' + esc(tsHttpsUrl) + '">' + esc(tsHttpsUrl) + '</code>' +
            '<a href="' + esc(tsHttpsUrl) + '" target="_blank" rel="noopener noreferrer"><button type="button">↗️ 開く</button></a>' +
          '</div>'
        : '') +
      (tsUrls.length > 0
        ? '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
            '<span class="muted" style="font-size:0.8rem">Tailscale IP:</span>' +
            tsUrls.map((u) => '<code data-copy="' + esc(u) + '">' + esc(u) + '</code>').join(" ") +
            (!isBindAll ? '<span class="muted">※ DASHBOARD_HOST=0.0.0.0 または下の tailscale serve/funnel で外部端末から開けます</span>' : '') +
          '</div>'
        : !tsHttpsUrl
          ? '<div class="muted" style="margin-bottom:8px">このサーバーで Tailscale IP (100.64.0.0/10) が見つかりませんでした。サーバーとスマホ/PC に Tailscale を導入すると外出先から安全にアクセスできます。</div>'
          : '') +
      '<div class="muted" style="font-size:0.78rem">Tailnet 限定 HTTPS: <code data-copy="' + esc(net.tailscaleServeCmd || "tailscale serve --bg http://127.0.0.1:3456") + '">' + esc(net.tailscaleServeCmd || "tailscale serve --bg http://127.0.0.1:3456") + '</code> / 外部公開 (Funnel): <code data-copy="' + esc(net.tailscaleFunnelCmd || "tailscale funnel --bg http://127.0.0.1:3456") + '">' + esc(net.tailscaleFunnelCmd || "tailscale funnel --bg http://127.0.0.1:3456") + '</code></div>' +
    '</div>';

  const ephSec = Number(o.ephemeralAutoDeleteSec || 0);
  const ephCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2 style="margin:0">⏱️ Ephemeral 応答 自動削除タイマー (/admin ephemeral)</h2>' +
        '<span class="badge ' + (ephSec > 0 ? "ok" : "") + '">' + (ephSec > 0 ? "🟢 ON (" + ephSec + " 秒後)" : "⚪ OFF (無効)") + '</span>' +
      '</div>' +
      '<div class="muted" style="margin-bottom:8px">「これはあなただけに表示されています」応答を一律で自動削除する秒数をプリセットまたは任意値で設定できます。</div>' +
      '<div class="row" style="flex-wrap:wrap">' +
        '<button type="button" class="' + (ephSec === 0 ? "active" : "") + '" onclick="saveEphemeralAutoDelete(0)">🛑 OFF</button>' +
        '<button type="button" class="' + (ephSec === 15 ? "active" : "") + '" onclick="saveEphemeralAutoDelete(15)">15秒</button>' +
        '<button type="button" class="' + (ephSec === 30 ? "active" : "") + '" onclick="saveEphemeralAutoDelete(30)">30秒</button>' +
        '<button type="button" class="' + (ephSec === 60 ? "active" : "") + '" onclick="saveEphemeralAutoDelete(60)">60秒</button>' +
        '<input id="eph-custom-sec" type="number" min="5" max="600" value="' + (ephSec || 30) + '" style="width:82px" title="任意の秒数 (5〜600)" />' +
        '<button type="button" onclick="saveEphemeralAutoDelete(document.getElementById(\\'eph-custom-sec\\')?.value)">💾 任意秒数を保存</button>' +
      '</div>' +
    '</div>';

  const opSub = opsSubTab || "backup";
  const showOpBackup = opSub === "backup" || opSub === "all";
  const showOpAccess = opSub === "access" || opSub === "all";
  const showOpBot = opSub === "bot" || opSub === "all";
  const opSubtabsHtml =
    '<div id="ops-subtabs" class="subtabs" role="tablist" aria-label="バックアップ・操作セクション切替">' +
      '<button type="button" role="tab" aria-selected="' + (opSub === "backup") + '" class="subtab-btn' + (opSub === "backup" ? " active" : "") + '" onclick="setOpsSubTab(\\'backup\\')">💾 バックアップ・DB・更新</button>' +
      '<button type="button" role="tab" aria-selected="' + (opSub === "access") + '" class="subtab-btn' + (opSub === "access" ? " active" : "") + '" onclick="setOpsSubTab(\\'access\\')">🔐 アクセス・通知・監視</button>' +
      '<button type="button" role="tab" aria-selected="' + (opSub === "bot") + '" class="subtab-btn' + (opSub === "bot" ? " active" : "") + '" onclick="setOpsSubTab(\\'bot\\')">🎛️ Bot 操作・告知</button>' +
      '<button type="button" role="tab" aria-selected="' + (opSub === "all") + '" class="subtab-btn' + (opSub === "all" ? " active" : "") + '" onclick="setOpsSubTab(\\'all\\')">📋 すべて表示</button>' +
    '</div>';

  const mnt = (state.reliability || {}).maintenance || { runningAction: null, history: [] };
  const mntRows = !(mnt.history || []).length
    ? '<tr><td colspan="4" class="muted">まだメンテナンス実行履歴はありません</td></tr>'
    : mnt.history.slice(0, 8).map((r) =>
        '<tr>' +
          '<td><strong>' + esc(r.label || r.action) + '</strong><div class="muted" style="font-size:0.72rem">' + new Date(r.startedAt).toLocaleString() + '</div></td>' +
          '<td><span class="badge ' + (r.ok ? 'ok' : 'open') + '">' + (r.ok ? '✅ 成功' : '🔴 失敗') + '</span></td>' +
          '<td class="muted">' + r.durationMs + ' ms</td>' +
          '<td><div>' + esc(r.summary || '') + '</div>' + (r.output ? '<details style="margin-top:4px"><summary class="muted" style="cursor:pointer;font-size:0.74rem">詳細ログ</summary><pre style="margin:4px 0 0;max-height:140px;overflow:auto;font-size:0.72rem;white-space:pre-wrap">' + esc(r.output) + '</pre></details>' : '') + '</td>' +
        '</tr>'
      ).join("");
  const remoteMaintenanceCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🛠️ サブ PC 遠隔メンテナンスパネル</h2><div class="muted" style="font-size:0.8rem">ダッシュボードからワンクリックで一時ファイル掃除・yt-dlp 最新化・Git 更新＆ビルド・Bot 再起動を実行できます。</div></div>' +
        (mnt.runningAction ? '<span class="badge warn">⏳ 実行中: ' + esc(mnt.runningAction) + '</span>' : '<span class="badge ok">🟢 待機中</span>') +
      '</div>' +
      '<div class="row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">' +
        '<button type="button" onclick="runMaintenanceActionDirect(\\'cleanup_temp\\')">🧹 一時ファイル＆メモリ掃除</button>' +
        '<button type="button" onclick="runMaintenanceActionDirect(\\'update_ytdlp\\')">⬆️ yt-dlp 最新化</button>' +
        '<button type="button" onclick="runMaintenanceActionDirect(\\'git_pull_build\\')">🔄 Git Pull & ビルド更新</button>' +
        '<button type="button" class="danger" onclick="disconnectAllVcDirect()">👋 VC 強制切断（全サーバー）</button>' +
        '<button type="button" class="danger" onclick="runMaintenanceActionDirect(\\'restart_bot\\')">🔁 Bot 再起動</button>' +
      '</div>' +
      '<table><thead><tr><th>操作</th><th>結果</th><th>所要時間</th><th>概要 / ログ</th></tr></thead><tbody>' + mntRows + '</tbody></table>' +
    '</div>';

  const gs = (state.reliability || {}).gameServers || { servers: [] };
  const gsList = gs.servers || [];
  const gsRows = gsList.length === 0
    ? '<tr><td colspan="5" class="muted">登録済みのゲームサーバーはまだありません（マイクラ・パルワールド等）</td></tr>'
    : gsList.map((s) => {
        const live = s.liveStatus;
        const badge = live?.online
          ? '<span class="badge ok">🟢 オンライン</span>'
          : s.managedRunning
            ? '<span class="badge warn">🟡 起動中 (PID ' + (s.pid || '-') + ')</span>'
            : '<span class="badge">⚪ オフライン</span>';
        const players = live && live.playersOnline != null
          ? '<strong>' + live.playersOnline + ' / ' + (live.playersMax ?? '?') + ' 人</strong>' + (live.version ? '<div class="muted" style="font-size:0.72rem">' + esc(live.version) + '</div>' : '')
          : '<span class="muted">-</span>';
        const logsHtml = (s.recentLogs || []).length
          ? '<details style="margin-top:4px"><summary class="muted" style="cursor:pointer;font-size:0.74rem">コンソールログ (' + s.recentLogs.length + '行)</summary><pre style="margin:4px 0 0;max-height:120px;overflow:auto;font-size:0.72rem;white-space:pre-wrap">' + esc(s.recentLogs.join("\\n")) + '</pre></details>'
          : '';
        return '<tr>' +
          '<td><strong>' + esc(s.name) + '</strong> <span class="badge">' + esc(s.kind) + '</span><div class="muted" style="font-size:0.72rem"><code>' + esc(s.host + ':' + s.port) + '</code>' + (s.rconPort ? ' ・ RCON:' + s.rconPort : '') + '</div>' + logsHtml + '</td>' +
          '<td>' + badge + '</td>' +
          '<td>' + players + '</td>' +
          '<td><div class="row" style="gap:4px"><input id="gs-rcon-' + esc(s.id) + '" placeholder="RCON (例: list)" style="width:130px;font-size:0.76rem" /><button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="sendGameServerRconDirect(\\'' + esc(s.id) + '\\')">送信</button></div></td>' +
          '<td><div class="row" style="gap:4px;flex-wrap:wrap">' +
            '<button type="button" class="primary" style="padding:3px 8px;font-size:0.75rem" onclick="controlGameServerDirect(\\'' + esc(s.id) + '\\',\\'start\\')">▶ 起動</button>' +
            '<button type="button" class="danger" style="padding:3px 8px;font-size:0.75rem" onclick="controlGameServerDirect(\\'' + esc(s.id) + '\\',\\'stop\\')">⏹ 停止</button>' +
            '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="controlGameServerDirect(\\'' + esc(s.id) + '\\',\\'status\\')">🔄 更新</button>' +
            '<button type="button" class="danger" style="padding:3px 8px;font-size:0.75rem" onclick="removeGameServerDirect(\\'' + esc(s.id) + '\\',\\'' + esc(s.name) + '\\')">削除</button>' +
          '</div></td>' +
        '</tr>';
      }).join("");
  const gameServerCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🎮 ゲームサーバー管理＆プレイヤー数監視 (' + gsList.length + '件)</h2><div class="muted" style="font-size:0.8rem">サブ PC 上のマイクラ／ゲームサーバーを起動・停止・RCON コマンド送信・オンライン人数監視できます（Discord <code>/gameserver</code> 対応）。</div></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:6px;gap:6px;flex-wrap:wrap">' +
        '<input id="gs-name" placeholder="サーバー名 (例: マイクラ本鯖)" style="min-width:140px;flex:1" />' +
        '<select id="gs-kind"><option value="minecraft">Minecraft (SLP人数取得)</option><option value="generic">その他ゲームサーバー (TCP/RCON)</option></select>' +
        '<input id="gs-dir" placeholder="作業フォルダ (例: C:\\\\mc-server)" style="min-width:180px;flex:1" />' +
        '<input id="gs-cmd" placeholder="起動コマンド (例: java -Xmx4G -jar server.jar nogui)" style="min-width:220px;flex:2" />' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px;gap:6px;flex-wrap:wrap">' +
        '<input id="gs-host" value="127.0.0.1" placeholder="ホスト" style="width:120px" />' +
        '<input id="gs-port" type="number" value="25565" placeholder="ポート" style="width:90px" />' +
        '<input id="gs-rcon-port" type="number" placeholder="RCONポート (任意: 25575)" style="width:165px" />' +
        '<input id="gs-rcon-pass" type="password" placeholder="RCONパスワード (任意)" style="width:165px" />' +
        '<button type="button" class="primary" onclick="addGameServerDirect()">＋ サーバーを登録</button>' +
      '</div>' +
      '<table><thead><tr><th>サーバー</th><th>状態</th><th>オンライン人数</th><th>RCON / コンソール</th><th>操作</th></tr></thead><tbody>' + gsRows + '</tbody></table>' +
    '</div>';

  const mm = (state.reliability || {}).maintenanceMode || {
    enabled: false,
    message: "🚧 現在 Bot のメンテナンスを実施しています。完了までしばらくお待ちください。",
    allowAdmins: true,
    updatedAt: null,
  };
  const maintenanceModeCardHtml =
    '<div class="card" style="' + (mm.enabled ? 'border-color:#f59e0b;box-shadow:0 0 0 1px rgba(245,158,11,0.3)' : '') + '">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🚧 ワンクリック メンテナンスモード切替</h2><div class="muted" style="font-size:0.8rem">ON にすると全スラッシュコマンドへ定型案内を返し、解除時に通常稼働へ戻します。</div></div>' +
        '<div class="row" style="gap:6px">' +
          '<span class="badge ' + (mm.enabled ? 'warn' : 'ok') + '">' + (mm.enabled ? '🚧 メンテナンス中' : '🟢 通常稼働') + '</span>' +
          '<button type="button" class="' + (mm.enabled ? 'primary' : 'danger') + '" onclick="toggleMaintenanceModeDirect(' + (!mm.enabled) + ')">' + (mm.enabled ? '✅ メンテナンス解除' : '🚧 メンテナンス開始') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
        '<input id="mm-message" value="' + esc(mm.message || "") + '" style="flex:1;min-width:260px" placeholder="メンテナンス中に返す案内メッセージ" />' +
        '<label><input id="mm-allow-admins" type="checkbox" ' + (mm.allowAdmins !== false ? "checked" : "") + ' /> サーバー管理者は通常通り利用許可</label>' +
        '<button type="button" onclick="saveMaintenanceModeDirect()">💾 文面保存</button>' +
      '</div>' +
    '</div>';

  const mb = (state.reliability || {}).morningBriefing || {
    enabled: false,
    channelId: null,
    hourJst: 7,
    minuteJst: 30,
    cityName: "東京",
    includeCalendar: true,
    includePollenLaundry: true,
    lastSentAt: null,
  };
  const cityOpts = [
    ["tokyo", "東京"],
    ["osaka", "大阪"],
    ["nagoya", "名古屋"],
    ["sapporo", "札幌"],
    ["sendai", "仙台"],
    ["hiroshima", "広島"],
    ["fukuoka", "福岡"],
    ["naha", "那覇"],
  ].map(([k, label]) => '<option value="' + k + '"' + (mb.cityName === label ? ' selected' : '') + '>' + label + '</option>').join("");
  const morningBriefingCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">☀️ 毎朝ブリーフィング自動配信（天気・傘・洗濯・花粉・本日予定）</h2><div class="muted" style="font-size:0.8rem">毎朝指定時刻に天気・生活指数・統合カレンダーの本日予定を朝刊 Embed で配信します（Discord <code>/briefing</code> で即時確認可）。</div></div>' +
        '<div class="row" style="gap:6px"><button type="button" onclick="saveMorningBriefingDirect()">💾 設定保存</button><button type="button" class="primary" onclick="sendMorningBriefingNowDirect()">☀️ 今すぐテスト配信</button></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:6px;gap:8px;flex-wrap:wrap">' +
        '<label><input id="mb-enabled" type="checkbox" ' + (mb.enabled ? "checked" : "") + ' /> 自動配信有効</label>' +
        buildChannelPicker("mb-ch", "配信先チャンネル", mb.channelId || "") +
        '<select id="mb-city">' + cityOpts + '</select>' +
        '<input id="mb-hour" type="number" min="0" max="23" value="' + (mb.hourJst ?? 7) + '" style="width:60px" /><span class="muted">時</span>' +
        '<input id="mb-min" type="number" min="0" max="59" value="' + (mb.minuteJst ?? 30) + '" style="width:60px" /><span class="muted">分 (JST)</span>' +
        '<label><input id="mb-cal" type="checkbox" ' + (mb.includeCalendar !== false ? "checked" : "") + ' /> 本日予定</label>' +
        '<label><input id="mb-life" type="checkbox" ' + (mb.includePollenLaundry !== false ? "checked" : "") + ' /> 傘/洗濯/花粉</label>' +
      '</div>' +
      '<div class="muted" style="font-size:0.78rem">最終配信: ' + (mb.lastSentAt ? new Date(mb.lastSentAt).toLocaleString() : "未配信") + '</div>' +
    '</div>';

  const pwr = (state.reliability || {}).power || { pending: null, daily: { enabled: false, action: "sleep", hourJst: 3, minuteJst: 0 } };
  const pwrDaily = pwr.daily || { enabled: false, action: "sleep", hourJst: 3, minuteJst: 0 };
  const pwrLabels = { sleep: "🌙 スリープ", shutdown: "⏻ シャットダウン", reboot: "🔁 再起動" };
  const powerCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🔌 サブ PC スリープ＆定時シャットダウン予約</h2><div class="muted" style="font-size:0.8rem">指定分数後のタイマー予約・毎日定時の省電力スリープ／シャットダウンを管理できます（Discord <code>/power</code> 対応）。</div></div>' +
        (pwr.pending
          ? '<div class="row" style="gap:6px"><span class="badge warn">⏳ 予約中: ' + esc(pwrLabels[pwr.pending.action] || pwr.pending.action) + ' (' + new Date(pwr.pending.scheduledAt).toLocaleTimeString() + ')</span><button type="button" class="danger" onclick="cancelPowerScheduleDirect()">✖ 予約キャンセル</button></div>'
          : '<span class="badge ok">予約なし</span>') +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">' +
        '<strong>⏳ タイマー予約:</strong>' +
        '<select id="pwr-action"><option value="sleep">🌙 スリープ（省電力）</option><option value="shutdown">⏻ シャットダウン</option><option value="reboot">🔁 再起動</option></select>' +
        '<input id="pwr-mins" type="number" min="1" max="720" value="30" style="width:72px" /><span class="muted">分後に実行</span>' +
        '<button type="button" class="danger" onclick="schedulePowerActionDirect()">🔌 予約する</button>' +
      '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:8px">' +
        '<strong>🕒 毎日定時:</strong>' +
        '<label><input id="pwr-daily-enabled" type="checkbox" ' + (pwrDaily.enabled ? "checked" : "") + ' /> 有効</label>' +
        '<select id="pwr-daily-action">' +
          '<option value="sleep"' + (pwrDaily.action === "sleep" ? " selected" : "") + '>🌙 スリープ</option>' +
          '<option value="shutdown"' + (pwrDaily.action === "shutdown" ? " selected" : "") + '>⏻ シャットダウン</option>' +
          '<option value="reboot"' + (pwrDaily.action === "reboot" ? " selected" : "") + '>🔁 再起動</option>' +
        '</select>' +
        '<input id="pwr-daily-hour" type="number" min="0" max="23" value="' + (pwrDaily.hourJst ?? 3) + '" style="width:60px" /><span class="muted">時</span>' +
        '<input id="pwr-daily-min" type="number" min="0" max="59" value="' + (pwrDaily.minuteJst ?? 0) + '" style="width:60px" /><span class="muted">分 (JST)</span>' +
        '<button type="button" onclick="saveDailyPowerScheduleDirect()">💾 定時設定を保存</button>' +
      '</div>' +
    '</div>';

  const botOpsHtml =
    maintenanceModeCardHtml +
    remoteMaintenanceCardHtml +
    powerCardHtml +
    morningBriefingCardHtml +
    gameServerCardHtml +
    ephCardHtml +
    '<div class="card"><h2>🎮 Bot ステータス表示 (/admin presence)</h2>' +
      '<div class="muted" style="margin-bottom:8px">現在: ' + (p.mode === "manual" ? '🔒 手動固定 (' + esc(p.kind || "playing") + ': ' + esc(p.text || "") + ')' : '🔄 5分おき自動ローテーション') + '</div>' +
      '<div class="row">' +
        '<select id="presence-kind"><option value="playing"' + (p.kind === "playing" ? " selected" : "") + '>プレイ中</option><option value="watching"' + (p.kind === "watching" ? " selected" : "") + '>視聴中</option><option value="listening"' + (p.kind === "listening" ? " selected" : "") + '>再生中</option><option value="competing"' + (p.kind === "competing" ? " selected" : "") + '>参戦中</option><option value="custom"' + (p.kind === "custom" ? " selected" : "") + '>カスタム</option></select>' +
        '<input id="presence-text" style="flex:1;min-width:220px" value="' + esc(p.text || "") + '" placeholder="固定するステータスメッセージ" />' +
        '<button onclick="savePresence(\\'manual\\')">🔒 手動固定</button>' +
        '<button onclick="savePresence(\\'auto\\')">🔄 自動に戻す</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>📡 外部監視 手動チェック＆コマンド再登録</h2><div class="row">' +
      '<button onclick="triggerPoll(\\'watch\\')">📺 YouTube/Twitch</button>' +
      '<button onclick="triggerPoll(\\'github\\')">🐙 GitHub</button>' +
      '<button onclick="triggerPoll(\\'rss\\')">📰 RSS</button>' +
      '<button onclick="triggerPoll(\\'steam\\')">🎮 Steam</button>' +
      '<button onclick="resyncCommands()">🔄 スラッシュコマンド再登録</button>' +
    '</div></div>' +
    '<div class="card"><h2>📣 メッセージ投稿・予約スタジオ</h2>' +
      '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
        '<span class="muted">通常コメント（Markdown整形ツールバー付き）・Components V2 / Embed・予約投稿・事後編集は左メニューの専用タブへ移動しました。</span>' +
        '<button type="button" class="primary" onclick="showTab(\\'composer\\')">📣 メッセージ投稿・予約を開く</button>' +
      '</div>' +
    '</div>';
  const accessSessionHtml = (() => {
      const acc = state.access || { role: "admin", authEnabled: false, readOnlyTokens: [], sessions: [] };
      const roTokens = acc.readOnlyTokens || [];
      const activeSessions = acc.sessions || [];
      const roRows = roTokens.length === 0
        ? '<tr><td colspan="5" class="muted">発行済みの閲覧専用トークンはありません</td></tr>'
        : roTokens.map((t) =>
            '<tr>' +
              '<td><strong>' + esc(t.label) + '</strong></td>' +
              '<td><span class="muted" style="font-family:monospace" title="識別用の先頭10文字（トークン本体は発行時のみ表示）">' + esc(t.tokenPrefix) + '…</span></td>' +
              '<td>' + (t.active ? '<span class="badge ok">有効</span>' : '<span class="badge open">失効 / 期限切</span>') + '</td>' +
              '<td class="muted">' + (t.expiresAt ? new Date(t.expiresAt).toLocaleDateString("ja-JP") + " まで" : "無期限") + (t.lastUsedAt ? ' / 最終利用 ' + new Date(t.lastUsedAt).toLocaleTimeString("ja-JP") : '') + '</td>' +
              '<td>' + (t.active ? '<button type="button" class="danger" onclick="revokeReadOnlyTokenDirect(\\'' + esc(t.id) + '\\',\\'' + esc(t.label) + '\\')">失効</button>' : '<span class="muted">-</span>') + '</td>' +
            '</tr>'
          ).join("");
      const sessRows = activeSessions.length === 0
        ? '<tr><td colspan="5" class="muted">アクティブセッションはありません</td></tr>'
        : activeSessions.map((s) =>
            '<tr>' +
              '<td><span class="badge ' + (s.role === "admin" ? "ok" : "warn") + '">' + (s.role === "admin" ? "管理者" : "閲覧専用") + '</span> <strong>' + esc(s.label) + '</strong>' + (acc.sessionId === s.id ? ' <span class="badge">この端末</span>' : '') + '</td>' +
              '<td class="muted">' + esc(s.userAgent) + '</td>' +
              '<td><code>' + esc(s.ip) + '</code></td>' +
              '<td class="muted">' + new Date(s.lastSeenAt).toLocaleString() + '</td>' +
              '<td><button type="button" class="danger" onclick="revokeSessionDirect(\\'' + esc(s.id) + '\\',\\'' + esc(s.label) + '\\')">強制ログアウト</button></td>' +
            '</tr>'
          ).join("");
      const issuedBox = lastIssuedReadOnlyUrl
        ? '<div style="margin-bottom:8px;padding:8px 10px;border-radius:8px;background:rgba(52,211,153,0.12);border:1px solid var(--ok)">' +
            '<div class="row" style="margin-bottom:' + (lastIssuedReadOnlyPublicUrl ? "6px" : "0") + '">' +
              '<span style="font-size:0.8rem">✅ <strong>新規発行 URL（一度のみ表示）:</strong></span>' +
              '<code data-copy="' + esc(lastIssuedReadOnlyUrl) + '" style="flex:1;word-break:break-all">' + esc(lastIssuedReadOnlyUrl) + '</code>' +
              '<button type="button" onclick="copyTextWithToast(lastIssuedReadOnlyUrl)">📋 コピー</button>' +
            '</div>' +
            (lastIssuedReadOnlyPublicUrl
              ? '<div class="row">' +
                  '<span style="font-size:0.8rem">🌐 <strong>外部共有用 HTTPS URL:</strong></span>' +
                  '<code data-copy="' + esc(lastIssuedReadOnlyPublicUrl) + '" style="flex:1;word-break:break-all">' + esc(lastIssuedReadOnlyPublicUrl) + '</code>' +
                  '<button type="button" onclick="copyTextWithToast(lastIssuedReadOnlyPublicUrl)">📋 外部URLをコピー</button>' +
                '</div>'
              : '') +
          '</div>'
        : '';
      return '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2 style="margin:0">🔐 セッション管理＆閲覧専用トークン（現在: ' + (acc.role === "readonly" ? "👁️ 閲覧専用" : "🛡️ 管理者") + '）</h2>' +
          '<button type="button" class="danger" onclick="logoutDashboardSession()">🚪 この端末からログアウト</button>' +
        '</div>' +
        (acc.role === "admin"
          ? '<div class="row" style="margin-bottom:8px">' +
              '<input id="ro-token-label" style="flex:1;min-width:240px" placeholder="共有トークン名 (例: 運営メンバー閲覧用)" />' +
              '<input id="ro-token-days" type="number" min="0" max="365" style="width:165px" placeholder="有効日数 (空=無期限)" />' +
              '<button type="button" onclick="createReadOnlyTokenDirect()">＋ 閲覧専用トークン発行</button>' +
            '</div>' +
            issuedBox +
            '<div style="font-weight:700;font-size:0.84rem;margin:6px 0">🔑 発行済み閲覧専用トークン (' + roTokens.length + '件)</div>' +
            '<table><thead><tr><th>ラベル</th><th>先頭プレフィックス</th><th>状態</th><th>有効期限 / 利用</th><th>操作</th></tr></thead><tbody>' + roRows + '</tbody></table>' +
            '<div style="font-weight:700;font-size:0.84rem;margin:12px 0 6px">💻 アクティブセッション一覧 (' + activeSessions.length + '件)</div>' +
            '<table><thead><tr><th>権限 / ラベル</th><th>端末</th><th>IP</th><th>最終アクセス</th><th>操作</th></tr></thead><tbody>' + sessRows + '</tbody></table>'
          : '<div class="muted">閲覧専用モードではトークン・セッション管理は表示されません。</div>') +
      '</div>';
    })() +
    (() => {
      const pc = state.pushConfig || { preferences: { budget: true, error: true, monitor: true, breaker: true }, subscriptionCount: 0, subscriptions: [] };
      const prefs = pc.preferences || {};
      const subs = pc.subscriptions || [];
      const subRows = subs.length === 0
        ? '<tr><td colspan="4" class="muted">登録済みのプッシュ通知端末はありません</td></tr>'
        : subs.map((s) =>
            '<tr>' +
              '<td><code>' + esc(s.endpointHost) + '</code></td>' +
              '<td class="muted">' + esc(s.userAgent || "-") + '</td>' +
              '<td class="muted">' + new Date(s.createdAt).toLocaleString() + '</td>' +
              '<td><button type="button" class="danger" onclick="removeWebPushSubById(\\'' + esc(s.id) + '\\')">解除</button></td>' +
            '</tr>'
          ).join("");
      return '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2 style="margin:0">📲 PWA Web Push 通知（登録端末 ' + (pc.subscriptionCount || 0) + '台）</h2>' +
          '<div class="row">' +
            '<button type="button" onclick="enableWebPushThisDevice()">🔔 この端末で通知を有効化</button>' +
            '<button type="button" onclick="disableWebPushThisDevice()">🔕 この端末を解除</button>' +
            '<button type="button" onclick="sendWebPushTestDirect()">🧪 テスト通知送信</button>' +
          '</div>' +
        '</div>' +
        '<div class="muted" style="font-size:0.8rem;margin-bottom:8px">ダッシュボードを閉じていても、HTTPS / PWA 環境のスマホや PC へリアルタイムにプッシュ通知を届けます。</div>' +
        '<div class="settings-checks" style="margin-bottom:10px">' +
          '<label><input type="checkbox" ' + (prefs.budget ? "checked" : "") + ' onchange="updateWebPushPrefDirect(\\'budget\\',this.checked)" /> 💰 月間予算アラート</label>' +
          '<label><input type="checkbox" ' + (prefs.error ? "checked" : "") + ' onchange="updateWebPushPrefDirect(\\'error\\',this.checked)" /> 🚨 Bot エラーログ検知</label>' +
          '<label><input type="checkbox" ' + (prefs.monitor ? "checked" : "") + ' onchange="updateWebPushPrefDirect(\\'monitor\\',this.checked)" /> 📡 /monitor 新着検知</label>' +
          '<label><input type="checkbox" ' + (prefs.breaker ? "checked" : "") + ' onchange="updateWebPushPrefDirect(\\'breaker\\',this.checked)" /> ⚡ サーキットブレーカー発動</label>' +
        '</div>' +
        '<table><thead><tr><th>Push サービス</th><th>端末</th><th>登録日時</th><th>操作</th></tr></thead><tbody>' + subRows + '</tbody></table>' +
      '</div>';
    })() +
    (() => {
      const ewhList = o.externalWebhooks || [];
      const evLabels = { anomaly: "異常検知", budget: "予算", monitor: "/monitor", error: "エラー", breaker: "ブレーカー" };
      const fmtLabels = { generic: "JSON (Make/n8n/API)", slack: "Slack", discord: "Discord" };
      const ewhRows = ewhList.length === 0
        ? '<tr><td colspan="6" class="muted">登録済みの外部 Webhook はありません</td></tr>'
        : ewhList.map((w) => {
            const evBadges = (w.events || []).map((e) => '<span class="badge">' + esc(evLabels[e] || e) + '</span>').join(" ");
            const stat = w.lastSentAt
              ? '成功 ' + (w.sentCount || 0) + ' / 失敗 ' + (w.errorCount || 0) +
                (w.lastStatus ? ' <span class="muted">(HTTP ' + w.lastStatus + ')</span>' : '') +
                (w.lastError ? '<div style="color:#f87171;font-size:0.74rem">' + esc(w.lastError) + '</div>' : '')
              : '<span class="muted">未送信</span>';
            return '<tr>' +
              '<td><strong>' + esc(w.name) + '</strong>' + (w.secretConfigured ? ' <span class="badge ok">🔐 HMAC</span>' : '') + '</td>' +
              '<td>' + esc(fmtLabels[w.format] || w.format) + '</td>' +
              '<td><code>' + esc(w.maskedUrl) + '</code></td>' +
              '<td>' + evBadges + '</td>' +
              '<td style="font-size:0.8rem">' + stat + '</td>' +
              '<td><div class="row" style="gap:4px">' +
                '<button type="button" class="' + (w.enabled ? 'active' : '') + '" style="padding:3px 8px;font-size:0.76rem" onclick="toggleExternalWebhookDirect(\\'' + esc(w.id) + '\\',' + (!w.enabled) + ')">' + (w.enabled ? 'ON' : 'OFF') + '</button>' +
                '<button type="button" style="padding:3px 8px;font-size:0.76rem" onclick="testExternalWebhookDirect(\\'' + esc(w.id) + '\\')">🧪 テスト</button>' +
                '<button type="button" class="danger" style="padding:3px 8px;font-size:0.76rem" onclick="removeExternalWebhookDirect(\\'' + esc(w.id) + '\\',\\'' + esc(w.name) + '\\')">削除</button>' +
              '</div></td>' +
            '</tr>';
          }).join("");
      return '<div class="card">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
          '<div><h2 style="margin:0">🌐 外部 Webhook 転送ハブ (' + ewhList.length + '件)</h2><div class="muted" style="font-size:0.8rem">異常検知・月間予算アラート・/monitor 検知・エラーなどを Slack / Make / n8n / 自前 API へ自動 JSON 転送します。</div></div>' +
        '</div>' +
        '<div class="row" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">' +
          '<input id="ewh-name" placeholder="転送先名 (例: Slack運営通知 / n8n)" style="min-width:170px;flex:1" />' +
          '<input id="ewh-url" placeholder="https://hooks.slack.com/... または Webhook URL" style="min-width:240px;flex:2" />' +
          '<select id="ewh-format"><option value="generic">標準 JSON (Make / n8n / 自前 API)</option><option value="slack">Slack Incoming Webhook</option><option value="discord">Discord Webhook</option></select>' +
          '<input id="ewh-secret" type="password" placeholder="署名シークレット (任意・HMAC-SHA256)" style="min-width:190px" />' +
        '</div>' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap">' +
          '<div class="settings-checks">' +
            '<label><input id="ewh-ev-anomaly" type="checkbox" checked /> 🚨 異常検知</label>' +
            '<label><input id="ewh-ev-budget" type="checkbox" checked /> 💰 予算アラート</label>' +
            '<label><input id="ewh-ev-monitor" type="checkbox" checked /> 📡 /monitor 検知</label>' +
            '<label><input id="ewh-ev-error" type="checkbox" checked /> 🔥 エラーログ</label>' +
            '<label><input id="ewh-ev-breaker" type="checkbox" checked /> ⚡ ブレーカー</label>' +
          '</div>' +
          '<button type="button" class="primary" onclick="addExternalWebhookDirect()">＋ Webhook を追加</button>' +
        '</div>' +
        '<table><thead><tr><th>名前</th><th>形式</th><th>URL (マスク済)</th><th>購読イベント</th><th>送信実績</th><th>操作</th></tr></thead><tbody>' + ewhRows + '</tbody></table>' +
      '</div>';
    })();
  const storageBackupHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2>📦 state.json ストレージ容量内訳（肥大化診断）</h2>' +
        '<div class="row">' + stBadge + '<span class="muted">全 ' + st.sectionCount + ' セクション / 合計 ' + st.totalKb + ' KB / バックアップ計 ' + st.backupsTotalKb + ' KB</span></div>' +
      '</div>' +
      '<table><thead><tr><th>機能データ</th><th>件数</th><th>容量 / 占有率</th><th>診断</th></tr></thead><tbody>' + stRows + '</tbody></table>' +
    '</div>' +
    '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2>💾 ステート＆バックアップ管理 (state.json: ' + o.stateSizeKb + ' KB)</h2><div class="row"><a href="' + withToken("/api/ops/backup/download?file=state.json") + '"><button type="button">📥 state.json DL</button></a><button onclick="runManualBackup()">💾 今すぐ手動バックアップ</button></div></div>' +
      '<div class="row" style="margin-bottom:10px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg)">' +
        '<strong>🔄 自動ローテーション設定:</strong>' +
        '<span class="muted">日次バックアップ保存世代数</span>' +
        '<input id="bk-max-gen" type="number" min="1" max="90" value="' + bkMaxGen + '" style="width:74px" />' +
        '<span class="muted">世代 (1〜90)</span>' +
        '<button type="button" onclick="saveBackupRetentionDirect()">💾 世代数を保存＆古い分を整理</button>' +
      '</div>' +
      '<table><thead><tr><th>ファイル名</th><th>サイズ</th><th>更新日時</th><th>操作</th></tr></thead><tbody>' + bkRows + '</tbody></table>' +
      bkDiffHtml +
    '</div>';
  const rel = state.reliability || {};
  const anom = rel.anomaly || { recentErrors5m: 0, recentReconnects5m: 0, config: { enabled: true, channelId: null, notifyOwnerDm: true, notifyOnStartup: true, errorSpikeThreshold: 5, reconnectThreshold: 3 } };
  const ac = anom.config || {};
  const rbk = rel.remoteBackup || { frequency: "off", channelId: null, hourJst: 4, dayOfWeek: 1, dayOfMonth: 1, monthOfYear: 1 };
  const sq = rel.sqlite || { available: false, enabled: false, exists: false, sizeKb: 0, sliceCount: 0 };
  const upd = state.updates;
  const updBadge = !upd
    ? '<span class="badge">読み込み中...</span>'
    : upd.status === "up_to_date"
      ? '<span class="badge ok">✅ 最新です</span>'
      : upd.status === "update_available"
        ? '<span class="badge warn">⬆️ 更新あり (' + esc(upd.remoteShortSha || "") + ')</span>'
        : '<span class="badge">⚪ オフライン / 未確認</span>';
  const commitRows = !upd || !(upd.recentCommits || []).length
    ? '<tr><td colspan="3" class="muted">コミット履歴を取得できませんでした</td></tr>'
    : upd.recentCommits.slice(0, 8).map((c) =>
        '<tr><td><code>' + esc(c.shortSha) + '</code></td><td>' + esc(c.subject) + '</td><td class="muted" style="white-space:nowrap">' + esc(c.date) + '</td></tr>'
      ).join("");
  const hr = rel.hostResources || {};
  const hrc = hr.config || {
    enabled: true,
    channelId: null,
    notifyOwnerDm: true,
    cpuThresholdPct: 85,
    memoryThresholdPct: 85,
    diskFreeMinGb: 10,
    diskUsedThresholdPct: 90,
    cooldownMinutes: 30,
    diskPath: "",
  };
  const hostResourceAlertCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap">' +
        '<h2 style="margin:0">🖥️ 自宅サブ PC リソース異常アラート設定（CPU・メモリ・SSD）</h2>' +
        '<div class="row"><button type="button" onclick="saveHostResourceConfigDirect()">💾 設定保存</button><button type="button" onclick="testHostResourceAlertDirect()">🧪 テスト通知</button></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;flex-wrap:wrap">' +
        '<label><input id="hr-enabled" type="checkbox" ' + (hrc.enabled ? "checked" : "") + ' /> 自動アラート有効</label>' +
        '<label><input id="hr-dm" type="checkbox" ' + (hrc.notifyOwnerDm ? "checked" : "") + ' /> 管理者 DM</label>' +
        buildChannelPicker("hr-ch", "通知先チャンネル (未設定時は異常検知CH)", hrc.channelId || "") +
      '</div>' +
      '<div class="row" style="margin-bottom:6px;flex-wrap:wrap;gap:8px">' +
        '<span class="muted">CPU 高負荷:</span><input id="hr-cpu-th" type="number" min="50" max="99" value="' + (hrc.cpuThresholdPct ?? 85) + '" style="width:68px" /><span class="muted">%以上 (2分連続)</span>' +
        '<span class="muted">メモリ:</span><input id="hr-mem-th" type="number" min="50" max="99" value="' + (hrc.memoryThresholdPct ?? 85) + '" style="width:68px" /><span class="muted">%以上</span>' +
        '<span class="muted">SSD 最小空き:</span><input id="hr-disk-gb" type="number" min="1" max="500" value="' + (hrc.diskFreeMinGb ?? 10) + '" style="width:72px" /><span class="muted">GB以下</span>' +
        '<span class="muted">SSD 使用率:</span><input id="hr-disk-pct" type="number" min="50" max="99" value="' + (hrc.diskUsedThresholdPct ?? 90) + '" style="width:68px" /><span class="muted">%以上</span>' +
        '<span class="muted">再通知間隔:</span><input id="hr-cooldown" type="number" min="5" max="1440" value="' + (hrc.cooldownMinutes ?? 30) + '" style="width:72px" /><span class="muted">分</span>' +
      '</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
        '<span class="muted">監視ドライブ/パス:</span><input id="hr-disk-path" value="' + esc(hrc.diskPath || "") + '" placeholder="例: C:\\\\ または /" style="width:160px" />' +
        '<span class="muted" style="font-size:0.78rem">現在: CPU ' + (hr.current ? hr.current.cpuPct + '%' : '-') + ' / メモリ ' + (hr.current ? hr.current.memUsedPct + '% (' + hr.current.memUsedGb + '/' + hr.current.memTotalGb + ' GB)' : '-') + ' / SSD 空き ' + (hr.current ? hr.current.diskFreeGb + ' GB (' + hr.current.diskUsedPct + '%)' : '-') + '</span>' +
      '</div>' +
    '</div>' +
    (typeof buildHostResourceCardHtml === "function" ? buildHostResourceCardHtml(false) : "");
  const ar = rel.antiRaid || { configs: {}, recentEvents: [] };
  const arGuildIds = Object.keys(state.overview?.client?.guildNames || {});
  const arGuildId = (globalGuildFilter && arGuildIds.includes(globalGuildFilter) ? globalGuildFilter : arGuildIds[0]) || "";
  const arCfg = (ar.configs && arGuildId && ar.configs[arGuildId]) || {
    enabled: false,
    burstMaxMessages: 5,
    burstWindowSec: 8,
    maxMentions: 5,
    blockPhishingUrls: true,
    blockCrossChannelSpam: true,
    timeoutMinutes: 10,
    alertChannelId: null,
  };
  const arGuildOpts = arGuildIds.length
    ? arGuildIds.map((gid) => '<option value="' + esc(gid) + '"' + (gid === arGuildId ? ' selected' : '') + '>' + esc((state.overview?.client?.guildNames || {})[gid] || gid) + '</option>').join("")
    : '<option value="">サーバー未参加</option>';
  const arEventRows = !(ar.recentEvents || []).length
    ? '<tr><td colspan="4" class="muted">防衛発動ログはまだありません</td></tr>'
    : ar.recentEvents.slice(0, 8).map((ev) =>
        '<tr>' +
          '<td class="muted" style="white-space:nowrap">' + new Date(ev.ts).toLocaleString() + '</td>' +
          '<td><strong>' + esc(ev.userTag) + '</strong></td>' +
          '<td>' + esc(ev.reason) + '</td>' +
          '<td><span class="badge warn">' + esc(ev.action) + '</span></td>' +
        '</tr>'
      ).join("");
  const antiRaidCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🛡️ スパム／乗っ取り自動防衛（アンチレイド＆危険 URL 検知）</h2><div class="muted" style="font-size:0.8rem">短時間の大量連投・偽 Nitro/Steam フィッシング URL・乗っ取り型クロスチャンネル連投を自動検知して即削除＆一時タイムアウトします（管理者は除外）。</div></div>' +
        '<button type="button" class="primary" onclick="saveAntiRaidConfigDirect()">💾 防衛設定を保存</button>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
        '<select id="ar-guild" onchange="onAntiRaidGuildSelect()">' + arGuildOpts + '</select>' +
        '<label><input id="ar-enabled" type="checkbox" ' + (arCfg.enabled ? "checked" : "") + ' /> 自動防衛を有効化</label>' +
        '<label><input id="ar-phish" type="checkbox" ' + (arCfg.blockPhishingUrls !== false ? "checked" : "") + ' /> 偽Nitro/危険URL検知</label>' +
        '<label><input id="ar-cross" type="checkbox" ' + (arCfg.blockCrossChannelSpam !== false ? "checked" : "") + ' /> 乗っ取り型クロスCH連投検知</label>' +
        buildChannelPicker("ar-ch", "通知CH (任意)", arCfg.alertChannelId || "") +
      '</div>' +
      '<div class="row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">' +
        '<span class="muted">連投検知:</span><input id="ar-burst-cnt" type="number" min="3" max="20" value="' + (arCfg.burstMaxMessages ?? 5) + '" style="width:62px" /><span class="muted">件 /</span><input id="ar-burst-sec" type="number" min="3" max="60" value="' + (arCfg.burstWindowSec ?? 8) + '" style="width:62px" /><span class="muted">秒</span>' +
        '<span class="muted">最大メンション:</span><input id="ar-mentions" type="number" min="2" max="30" value="' + (arCfg.maxMentions ?? 5) + '" style="width:62px" />' +
        '<span class="muted">タイムアウト:</span><input id="ar-timeout" type="number" min="0" max="1440" value="' + (arCfg.timeoutMinutes ?? 10) + '" style="width:68px" /><span class="muted">分 (0=削除のみ)</span>' +
      '</div>' +
      '<table><thead><tr><th>時刻</th><th>対象</th><th>検知理由</th><th>対処</th></tr></thead><tbody>' + arEventRows + '</tbody></table>' +
    '</div>';
  const ah = rel.autoHeal || { running: false, config: { enabled: false, channelId: null, maxDailyAttempts: 3, cooldownMinutes: 30, maxDiffLines: 120 }, history: [] };
  const ahCfg = ah.config || {};
  const ahRows = !(ah.history || []).length
    ? '<tr><td colspan="5" class="muted">AI 自己修復の実行履歴はまだありません</td></tr>'
    : ah.history.slice(0, 8).map((r) => {
        const stBadge = r.status === "committed"
          ? '<span class="badge warn">🩹 承認待ち</span>'
          : r.status === "merged"
            ? '<span class="badge ok">✅ マージ済</span>'
            : r.status === "discarded"
              ? '<span class="badge">🗑️ 破棄済</span>'
              : '<span class="badge open">🔴 失敗</span>';
        const actions = r.status === "committed" && r.branchName
          ? '<div class="row" style="gap:4px"><button type="button" class="primary" style="padding:3px 8px;font-size:0.75rem" onclick="mergeAutoHealBranchDirect(\\'' + esc(r.branchName) + '\\')">✅ マージ</button><button type="button" class="danger" style="padding:3px 8px;font-size:0.75rem" onclick="discardAutoHealBranchDirect(\\'' + esc(r.branchName) + '\\')">破棄</button></div>'
          : '<span class="muted">-</span>';
        return '<tr>' +
          '<td class="muted" style="white-space:nowrap">' + new Date(r.ts).toLocaleString() + '</td>' +
          '<td><code>' + esc(r.targetFile) + '</code>' + (r.branchName ? '<div class="muted" style="font-size:0.72rem"><code>' + esc(r.branchName) + '</code>' + (r.commitSha ? ' (' + esc(r.commitSha) + ')' : '') + '</div>' : '') + '</td>' +
          '<td>' + stBadge + '</td>' +
          '<td><div>' + esc(r.reason || r.errorSummary || '') + '</div>' + (r.detail ? '<div style="color:#f87171;font-size:0.72rem">' + esc(r.detail.slice(0, 140)) + '</div>' : '') + '</td>' +
          '<td>' + actions + '</td>' +
        '</tr>';
      }).join("");
  const autoHealCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🩹 AI 自己修復＆自動コミット（承認制 autofix ブランチ）</h2><div class="muted" style="font-size:0.8rem">ランタイムエラー検知時に隔離ワークツリーで Gemini が修正→typecheck/build 通過時のみ <code>autofix/*</code> ブランチへ自動コミット＆通知します（.env や認証・権限コードは保護）。</div></div>' +
        '<div class="row" style="gap:6px">' +
          (ah.running ? '<span class="badge warn">⏳ 修復解析中...</span>' : '<span class="badge ' + (ahCfg.enabled ? 'ok' : '') + '">' + (ahCfg.enabled ? '🟢 有効' : '⚪ OFF') + '</span>') +
          '<button type="button" onclick="testAutoHealNotifyDirect()">🧪 通知テスト</button>' +
          '<button type="button" class="primary" onclick="saveAutoHealConfigDirect()">💾 設定保存</button>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">' +
        '<label><input id="ah-enabled" type="checkbox" ' + (ahCfg.enabled ? "checked" : "") + ' /> 自動修復ブランチ作成を有効化</label>' +
        '<label><input id="ah-dm" type="checkbox" ' + (ahCfg.notifyOwnerDm !== false ? "checked" : "") + ' /> 管理者 DM にも通知</label>' +
        buildChannelPicker("ah-ch", "通知先CH (未設定時は異常検知CH)", ahCfg.channelId || "") +
        '<span class="muted">1日上限:</span><input id="ah-max-day" type="number" min="1" max="10" value="' + (ahCfg.maxDailyAttempts ?? 3) + '" style="width:60px" /><span class="muted">回</span>' +
        '<span class="muted">クールダウン:</span><input id="ah-cool" type="number" min="10" max="1440" value="' + (ahCfg.cooldownMinutes ?? 30) + '" style="width:68px" /><span class="muted">分</span>' +
        '<span class="muted">最大差分:</span><input id="ah-max-diff" type="number" min="10" max="300" value="' + (ahCfg.maxDiffLines ?? 120) + '" style="width:68px" /><span class="muted">行</span>' +
      '</div>' +
      '<table><thead><tr><th>時刻</th><th>対象 / ブランチ</th><th>状態</th><th>修正内容</th><th>承認</th></tr></thead><tbody>' + ahRows + '</tbody></table>' +
    '</div>';
  const procSnap = state.processPorts || null;
  const procFilterOnlyHighlight = Boolean(window.__procOnlyHighlight);
  const procSearch = String(window.__procSearch || "").trim().toLowerCase();
  const procListRaw = procSnap?.processes || [];
  const procFiltered = procListRaw.filter((p) =>
    (!procFilterOnlyHighlight || p.highlight) &&
    (!procSearch || String(p.name || "").toLowerCase().includes(procSearch) || String(p.pid).includes(procSearch))
  );
  const portListRaw = procSnap?.ports || [];
  const portFiltered = portListRaw.filter((pt) =>
    !procSearch || String(pt.port).includes(procSearch) || String(pt.processName || "").toLowerCase().includes(procSearch) || String(pt.localAddress || "").toLowerCase().includes(procSearch)
  );
  const procRows = !procSnap
    ? '<tr><td colspan="4" class="muted">「🔄 最新を取得」を押すとサブ PC のプロセス一覧を読み込みます</td></tr>'
    : procFiltered.length === 0
      ? '<tr><td colspan="4" class="muted">一致するプロセスはありません</td></tr>'
      : procFiltered.slice(0, 25).map((p) =>
          '<tr>' +
            '<td><code>' + p.pid + '</code></td>' +
            '<td><strong>' + esc(p.name) + '</strong>' + (p.isCurrentBot ? ' <span class="badge ok">🤖 本Bot</span>' : p.highlight ? ' <span class="badge">⭐ 主要</span>' : '') + '</td>' +
            '<td><strong>' + p.memoryMb + ' MB</strong></td>' +
            '<td class="muted">' + p.cpuSec + ' s</td>' +
          '</tr>'
        ).join("");
  const portRows = !procSnap
    ? '<tr><td colspan="4" class="muted">「🔄 最新を取得」を押すとリッスン中ポート一覧を読み込みます</td></tr>'
    : portFiltered.length === 0
      ? '<tr><td colspan="4" class="muted">一致するリッスンポートはありません</td></tr>'
      : portFiltered.slice(0, 30).map((pt) =>
          '<tr>' +
            '<td><strong>:' + pt.port + '</strong></td>' +
            '<td class="muted"><code>' + esc(pt.localAddress) + '</code></td>' +
            '<td><code>' + pt.pid + '</code></td>' +
            '<td>' + esc(pt.processName) + '</td>' +
          '</tr>'
        ).join("");
  const processPortCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">⚙️ サーバー起動中プロセス＆ポート一覧ビューア</h2><div class="muted" style="font-size:0.8rem">サブ PC で動いている主要プロセス（Node / Java / ffmpeg 等）のメモリ・CPU と使用中 TCP ポートを確認できます。</div></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<label><input type="checkbox" ' + (procFilterOnlyHighlight ? 'checked' : '') + ' onchange="window.__procOnlyHighlight=this.checked;render()" /> 主要プロセスのみ</label>' +
          '<input value="' + esc(window.__procSearch || '') + '" oninput="window.__procSearch=this.value;render()" placeholder="プロセス名 / ポート番号で絞込" style="width:185px" />' +
          '<button type="button" class="primary" onclick="loadProcessPortsDirect(true)">🔄 最新を取得</button>' +
        '</div>' +
      '</div>' +
      (procSnap ? '<div class="muted" style="font-size:0.78rem;margin-bottom:8px">ホスト: <code>' + esc(procSnap.hostname) + '</code> ・ Bot PID: <code>' + procSnap.botPid + '</code> ・ 主要プロセス ' + (procSnap.summary?.highlightedCount || 0) + '件 ・ リッスンポート ' + (procSnap.summary?.listeningPortCount || 0) + '件 ・ 取得: ' + new Date(procSnap.collectedAt).toLocaleTimeString() + '</div>' : '') +
      '<div class="grid-2">' +
        '<div><div style="font-weight:700;font-size:0.84rem;margin-bottom:6px">🧠 起動中プロセス（メモリ上位）</div><table><thead><tr><th>PID</th><th>プロセス名</th><th>メモリ</th><th>累計CPU</th></tr></thead><tbody>' + procRows + '</tbody></table></div>' +
        '<div><div style="font-weight:700;font-size:0.84rem;margin-bottom:6px">🔌 使用中ポート（TCP LISTENING）</div><table><thead><tr><th>ポート</th><th>アドレス</th><th>PID</th><th>プロセス</th></tr></thead><tbody>' + portRows + '</tbody></table></div>' +
      '</div>' +
    '</div>';
  const cams = Array.isArray(rel.cameras) ? rel.cameras : [];
  const camRows = cams.length === 0
    ? '<tr><td colspan="4" class="muted">カメラ／画面ソースがまだ登録されていません（サブ PC デスクトップ画面や RTSP/HTTP カメラを登録できます）</td></tr>'
    : cams.map((c) =>
        '<tr>' +
          '<td><strong>' + esc(c.name) + '</strong></td>' +
          '<td><span class="badge">' + esc(c.kind) + '</span></td>' +
          '<td class="muted"><code>' + esc(c.maskedUrl) + '</code></td>' +
          '<td><div class="row" style="gap:4px;flex-wrap:wrap">' +
            '<button type="button" class="primary" style="padding:3px 8px;font-size:0.75rem" onclick="previewCameraSnapshotDirect(\\'' + esc(c.id) + '\\',\\'' + esc(c.name) + '\\')">📸 撮影表示</button>' +
            '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="sendCameraSnapshotDiscordDirect(\\'' + esc(c.id) + '\\')">📤 Discord送信</button>' +
            '<button type="button" class="danger" style="padding:3px 8px;font-size:0.75rem" onclick="removeCameraSourceDirect(\\'' + esc(c.id) + '\\',\\'' + esc(c.name) + '\\')">削除</button>' +
          '</div></td>' +
        '</tr>'
      ).join("");
  const cameraSnapshotCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">📷 自宅カメラ／サブ PC 画面スナップショット (' + cams.length + '件)</h2><div class="muted" style="font-size:0.8rem">ローカル RTSP カメラ・HTTP スナップショット・サブ PC デスクトップ画面をオンデマンドで 1 枚取得して確認・Discord 送信できます。</div></div>' +
        buildChannelPicker("cam-send-ch", "Discord 送信先 CH", "") +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">' +
        '<input id="cam-name" placeholder="ソース名 (例: サブPC画面 / 玄関カメラ)" style="min-width:160px;flex:1" />' +
        '<select id="cam-kind"><option value="desktop">🖥️ サブ PC デスクトップ画面</option><option value="rtsp">📹 RTSP カメラ (rtsp://...)</option><option value="http_image">🌐 HTTP スナップショット URL</option></select>' +
        '<input id="cam-url" placeholder="URL (デスクトップ画面の場合は空欄でOK)" style="min-width:220px;flex:2" />' +
        '<button type="button" class="primary" onclick="addCameraSourceDirect()">＋ 追加</button>' +
      '</div>' +
      '<table><thead><tr><th>ソース名</th><th>種別</th><th>接続先 (マスク済)</th><th>操作</th></tr></thead><tbody>' + camRows + '</tbody></table>' +
      '<div id="cam-preview-box" style="margin-top:10px;display:none">' +
        '<div id="cam-preview-title" class="muted" style="font-size:0.8rem;margin-bottom:4px"></div>' +
        '<img id="cam-preview-img" alt="スナップショット" style="max-width:100%;max-height:420px;border-radius:8px;border:1px solid var(--border)" />' +
      '</div>' +
    '</div>';
  const spd = rel.speedTest || { running: false, config: { enabled: true, intervalMinutes: 60, minDownloadMbps: 20, maxLatencyMs: 150, channelId: null }, latest: null, history: [] };
  const spdCfg = spd.config || {};
  const spdHist = Array.isArray(spd.history) ? spd.history : [];
  const spdLatest = spd.latest;
  const spdDlSvg = typeof buildSparklineSvg === "function"
    ? buildSparklineSvg(spdHist.map((p) => ({ v: p.downloadMbps, ts: p.ts })), "var(--ok)", " Mbps")
    : "";
  const spdLatSvg = typeof buildSparklineSvg === "function"
    ? buildSparklineSvg(spdHist.map((p) => ({ v: p.latencyMs, ts: p.ts })), "var(--warn)", " ms")
    : "";
  const speedTestCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🚀 定期スピードテスト＆回線品質ログ</h2><div class="muted" style="font-size:0.8rem">サブ PC の下り速度 (Mbps)・遅延 (ms)・ジッターを定期計測し、回線低下時に Discord へ自動通知します。</div></div>' +
        '<div class="row" style="gap:6px">' +
          (spdLatest ? '<span class="badge ' + (spdLatest.degraded ? 'open' : 'ok') + '">' + (spdLatest.degraded ? '📉 低下検知' : '🟢 良好') + ' ' + spdLatest.downloadMbps + ' Mbps / ' + spdLatest.latencyMs + ' ms</span>' : '<span class="badge">未計測</span>') +
          '<button type="button" onclick="saveSpeedTestConfigDirect()">💾 設定保存</button>' +
          '<button type="button" class="primary" onclick="runSpeedTestNowDirect()">⚡ 今すぐ計測</button>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
        '<label><input id="spd-enabled" type="checkbox" ' + (spdCfg.enabled !== false ? "checked" : "") + ' /> 自動計測有効</label>' +
        '<span class="muted">間隔:</span><input id="spd-interval" type="number" min="15" max="720" value="' + (spdCfg.intervalMinutes ?? 60) + '" style="width:68px" /><span class="muted">分</span>' +
        '<span class="muted">下限速度:</span><input id="spd-min-mbps" type="number" min="1" max="1000" value="' + (spdCfg.minDownloadMbps ?? 20) + '" style="width:68px" /><span class="muted">Mbps</span>' +
        '<span class="muted">上限遅延:</span><input id="spd-max-ms" type="number" min="10" max="2000" value="' + (spdCfg.maxLatencyMs ?? 150) + '" style="width:72px" /><span class="muted">ms</span>' +
        buildChannelPicker("spd-ch", "通知CH (任意)", spdCfg.channelId || "") +
      '</div>' +
      '<div class="grid">' +
        '<div><div class="muted">ダウンロード速度推移 (Mbps / 直近 ' + spdHist.length + '回)</div>' + spdDlSvg + '</div>' +
        '<div><div class="muted">レイテンシ推移 (ms)</div>' + spdLatSvg + '</div>' +
      '</div>' +
    '</div>';
  const netMon = rel.networkMonitors || { targets: [] };
  const netTargets = netMon.targets || [];
  const netRows = netTargets.length === 0
    ? '<tr><td colspan="6" class="muted">監視対象がまだ登録されていません（ルーター / NAS / ゲームサーバー / Web URL など）</td></tr>'
    : netTargets.map((t) => {
        const badge = t.status === "up"
          ? '<span class="badge ok">🟢 UP</span>'
          : t.status === "down"
            ? '<span class="badge open">🔴 DOWN</span>'
            : '<span class="badge">⚪ 未チェック</span>';
        const bars = (t.history || []).slice(-20).map((s) =>
          '<span title="' + new Date(s.ts).toLocaleTimeString() + ' ' + (s.ok ? s.latencyMs + 'ms' : (s.error || 'DOWN')) + '" style="display:inline-block;width:6px;height:14px;border-radius:2px;margin-right:2px;background:' + (s.ok ? 'var(--ok)' : '#ef4444') + '"></span>'
        ).join("");
        return '<tr>' +
          '<td><strong>' + esc(t.name) + '</strong><div class="muted" style="font-size:0.74rem"><code>' + esc(t.target) + '</code></div></td>' +
          '<td><span class="badge">' + esc(String(t.type || "").toUpperCase()) + '</span></td>' +
          '<td>' + badge + (t.lastError ? '<div style="color:#f87171;font-size:0.72rem">' + esc(t.lastError) + '</div>' : '') + '</td>' +
          '<td>' + (t.uptimePct != null ? '<strong>' + t.uptimePct + '%</strong>' : '-') + '<div style="margin-top:3px">' + (bars || '<span class="muted">-</span>') + '</div></td>' +
          '<td class="muted">' + (t.lastLatencyMs != null ? t.lastLatencyMs + ' ms' : '-') + '</td>' +
          '<td><div class="row" style="gap:4px">' +
            '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="checkNetMonitorDirect(\\'' + esc(t.id) + '\\')">🔄 検査</button>' +
            '<button type="button" class="' + (t.enabled ? 'active' : '') + '" style="padding:3px 8px;font-size:0.75rem" onclick="toggleNetMonitorDirect(\\'' + esc(t.id) + '\\',' + (!t.enabled) + ')">' + (t.enabled ? 'ON' : 'OFF') + '</button>' +
            '<button type="button" class="danger" style="padding:3px 8px;font-size:0.75rem" onclick="removeNetMonitorDirect(\\'' + esc(t.id) + '\\',\\'' + esc(t.name) + '\\')">削除</button>' +
          '</div></td>' +
        '</tr>';
      }).join("");
  const netMonitorCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">🌐 自宅ネットワーク・死活監視 (' + netTargets.length + '件)</h2><div class="muted" style="font-size:0.8rem">ルーター・NAS・ゲームサーバー・Tailscale サービス等を 2 分ごとに Ping / HTTP / TCP チェックし、ダウン・復旧時に Discord へ自動通知します。</div></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">' +
        '<input id="netmon-name" placeholder="名前 (例: 自宅NAS / マイクラ)" style="min-width:150px;flex:1" />' +
        '<select id="netmon-type"><option value="http">HTTP / HTTPS</option><option value="tcp">TCP ポート (host:port)</option><option value="ping">Ping (IP/ホスト)</option></select>' +
        '<input id="netmon-target" placeholder="https://... または 192.168.1.10:25565 または 192.168.1.1" style="min-width:240px;flex:2" />' +
        buildChannelPicker("netmon-ch", "通知CH (任意)", "") +
        '<button type="button" class="primary" onclick="addNetMonitorDirect()">＋ 監視を追加</button>' +
      '</div>' +
      '<table><thead><tr><th>監視対象</th><th>種別</th><th>状態</th><th>稼働率 / 直近推移</th><th>応答</th><th>操作</th></tr></thead><tbody>' + netRows + '</tbody></table>' +
    '</div>';
  const anomalyCardHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
        '<h2 style="margin:0">🚨 異常検知・管理者通知（直近5分: エラー ' + (anom.recentErrors5m || 0) + '件 / 再接続 ' + (anom.recentReconnects5m || 0) + '回）</h2>' +
        '<div class="row"><button type="button" onclick="saveAnomalyAlertConfigDirect()">💾 設定保存</button><button type="button" onclick="testAnomalyAlertDirect()">🧪 テスト通知</button></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:8px">' +
        '<label><input id="anom-enabled" type="checkbox" ' + (ac.enabled ? "checked" : "") + ' /> 有効</label>' +
        '<label><input id="anom-dm" type="checkbox" ' + (ac.notifyOwnerDm ? "checked" : "") + ' /> 管理者 DM</label>' +
        '<label><input id="anom-startup" type="checkbox" ' + (ac.notifyOnStartup ? "checked" : "") + ' /> 再起動時に通知</label>' +
        buildChannelPicker("anom-ch", "通知先チャンネル (任意)", ac.channelId || "") +
      '</div>' +
      '<div class="row">' +
        '<span class="muted">エラー急増しきい値 (5分間):</span><input id="anom-err-th" type="number" min="2" max="50" value="' + (ac.errorSpikeThreshold ?? 5) + '" style="width:68px" />' +
        '<span class="muted">再接続ループしきい値 (5分間):</span><input id="anom-rec-th" type="number" min="2" max="20" value="' + (ac.reconnectThreshold ?? 3) + '" style="width:68px" />' +
      '</div>' +
    '</div>';
  const rbkFreq = rbk.frequency || "off";
  const rbkMonth = Number(rbk.monthOfYear ?? 1);
  const rbkSecondMonth = ((rbkMonth - 1 + 6) % 12) + 1;
  const rbkDay = Number(rbk.dayOfMonth ?? 1);
  const rbkScheduleHint =
    rbkFreq === "semiannual"
      ? "実行月: " + rbkMonth + "月・" + rbkSecondMonth + "月の" + rbkDay + "日"
      : rbkFreq === "yearly"
        ? "実行日: 毎年 " + rbkMonth + "月" + rbkDay + "日"
        : rbkFreq === "monthly"
          ? "実行日: 毎月 " + rbkDay + "日"
          : "";
  const bh = rel.backupHealth || null;
  const bhSummaryHtml = !bh
    ? '<span class="badge">🧪 未検証</span>'
    : bh.ok
      ? '<span class="badge ok">✅ リストア検証OK (' + bh.stateSectionCount + 'セクション / ' + bh.sizeKb + ' KB / ' + new Date(bh.checkedAt).toLocaleString() + ')</span>'
      : '<span class="badge open">🔴 検証エラー (' + esc((bh.errors || []).join(" / ")) + ')</span>';
  const remoteAndDbHtml =
    '<div class="card">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap">' +
        '<h2 style="margin:0">📤 定期バックアップの外部送信（Discord 非公開チャンネル保管）</h2>' +
        '<div class="row"><button type="button" onclick="saveRemoteBackupConfigDirect()">💾 設定保存</button><button type="button" onclick="verifyBackupHealthDirect()">🧪 リストア検証</button><button type="button" onclick="sendRemoteBackupNowDirect()">📦 今すぐ ZIP 送信</button></div>' +
      '</div>' +
      '<div class="row" style="margin-bottom:6px;flex-wrap:wrap">' +
        '<select id="rbk-freq" onchange="updateRemoteBackupScheduleFields()">' +
          '<option value="off"' + (rbkFreq === "off" ? " selected" : "") + '>OFF</option>' +
          '<option value="daily"' + (rbkFreq === "daily" ? " selected" : "") + '>毎日</option>' +
          '<option value="weekly"' + (rbkFreq === "weekly" ? " selected" : "") + '>毎週</option>' +
          '<option value="monthly"' + (rbkFreq === "monthly" ? " selected" : "") + '>毎月（月1回）</option>' +
          '<option value="semiannual"' + (rbkFreq === "semiannual" ? " selected" : "") + '>半年に1回</option>' +
          '<option value="yearly"' + (rbkFreq === "yearly" ? " selected" : "") + '>年1回</option>' +
        '</select>' +
        buildChannelPicker("rbk-ch", "保管先非公開チャンネル", rbk.channelId || "") +
        '<input id="rbk-hour" type="number" min="0" max="23" value="' + (rbk.hourJst ?? 4) + '" style="width:68px" title="送信時刻 (JST)" /><span class="muted">時 (JST)</span>' +
        '<span id="rbk-dow-wrap" style="display:' + (rbkFreq === "weekly" ? "inline-flex" : "none") + ';align-items:center;gap:4px">' +
          '<select id="rbk-dow" title="週次の場合の曜日">' +
            ["日", "月", "火", "水", "木", "金", "土"].map((d, i) => '<option value="' + i + '"' + ((rbk.dayOfWeek ?? 1) === i ? " selected" : "") + '>' + d + '曜</option>').join("") +
          '</select>' +
        '</span>' +
        '<span id="rbk-month-wrap" style="display:' + (rbkFreq === "semiannual" || rbkFreq === "yearly" ? "inline-flex" : "none") + ';align-items:center;gap:4px">' +
          '<select id="rbk-month" onchange="updateRemoteBackupScheduleFields()" title="基準月（半年の場合は6ヶ月後にも実行）">' +
            Array.from({ length: 12 }, (_, i) => i + 1).map((m) => '<option value="' + m + '"' + (rbkMonth === m ? " selected" : "") + '>' + m + '月</option>').join("") +
          '</select>' +
        '</span>' +
        '<span id="rbk-day-wrap" style="display:' + (rbkFreq === "monthly" || rbkFreq === "semiannual" || rbkFreq === "yearly" ? "inline-flex" : "none") + ';align-items:center;gap:4px">' +
          '<select id="rbk-day" onchange="updateRemoteBackupScheduleFields()" title="実行日（1〜28日）">' +
            Array.from({ length: 28 }, (_, i) => i + 1).map((d) => '<option value="' + d + '"' + (rbkDay === d ? " selected" : "") + '>' + d + '日</option>').join("") +
          '</select>' +
        '</span>' +
      '</div>' +
      '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">' +
        '<div class="muted" style="font-size:0.78rem"><span id="rbk-schedule-hint">' + (rbkScheduleHint ? rbkScheduleHint + ' ・ ' : '') + '</span>最終送信: ' + (rbk.lastSentAt ? new Date(rbk.lastSentAt).toLocaleString() : "未送信") + '</div>' +
        '<div>' + bhSummaryHtml + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="grid-2">' +
      '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2 style="margin:0">🗄️ SQLite ストレージ管理 (node:sqlite WAL)</h2>' +
          '<button type="button" onclick="migrateStateToSqliteDirect()"' + (sq.available ? "" : " disabled") + '>🔄 state.json → SQLite 同期</button>' +
        '</div>' +
        '<div class="row" style="margin-bottom:6px">' +
          '<span class="badge ' + (sq.available ? "ok" : "open") + '">node:sqlite: ' + (sq.available ? "利用可能" : "非対応") + '</span>' +
          '<span class="badge ' + (sq.enabled ? "ok" : "") + '">バックエンド: ' + (sq.enabled ? "SQLite 有効" : "JSON (任意で .env に STATE_STORAGE_BACKEND=sqlite)") + '</span>' +
        '</div>' +
        '<div class="muted" style="font-size:0.8rem">' +
          (sq.exists ? 'DB ファイル: <code>state.db</code> (' + sq.sizeKb + ' KB / ' + sq.sliceCount + ' セクション)' + (sq.lastSavedAt ? ' ・ 最終同期: ' + new Date(sq.lastSavedAt).toLocaleString() : '') : 'まだ state.db は作成されていません（「同期」ボタンで即作成できます）。') +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:8px">' +
          '<h2 style="margin:0">🚀 更新チェック＆変更履歴ビューア</h2>' +
          '<div class="row">' + updBadge + '<button type="button" onclick="checkDashboardUpdatesDirect(true)">🔄 今すぐ確認</button></div>' +
        '</div>' +
        (upd
          ? '<div class="muted" style="font-size:0.8rem;margin-bottom:6px">ブランチ: <code>' + esc(upd.branch) + '</code> / ローカル: <code>' + esc(upd.localShortSha || "-") + '</code>' + (upd.remoteShortSha ? ' / GitHub最新: <code>' + esc(upd.remoteShortSha) + '</code>' : '') + (upd.remoteSubject ? ' — ' + esc(upd.remoteSubject) : '') + '</div>'
          : '') +
        '<table><thead><tr><th>SHA</th><th>コミット内容</th><th>日付</th></tr></thead><tbody>' + commitRows + '</tbody></table>' +
      '</div>' +
    '</div>';

  return (
    opSubtabsHtml +
    (showOpBackup ? storageBackupHtml + remoteAndDbHtml : "") +
    (showOpAccess ? tsCardHtml + accessSessionHtml + anomalyCardHtml + autoHealCardHtml + antiRaidCardHtml + hostResourceAlertCardHtml + processPortCardHtml + netMonitorCardHtml + speedTestCardHtml + cameraSnapshotCardHtml : "") +
    (showOpBot ? botOpsHtml : "")
  );
}

function renderComposerMdToolbar(targetId) {
  const btns = [
    ["h1", "H1"],
    ["h2", "H2"],
    ["h3", "H3"],
    ["bold", "B"],
    ["italic", "I"],
    ["underline", "U"],
    ["strike", "S"],
    ["spoiler", "||隠す||"],
    ["quote", "> 引用"],
    ["list", "• リスト"],
    ["code", "コード"],
    ["codeblock", "ブロック"],
    ["link", "🔗リンク"],
    ["ts", "🕒日時"],
    ["here", "@here"],
    ["everyone", "@everyone"],
  ];
  return '<div class="row" style="gap:4px;flex-wrap:wrap;margin-bottom:6px">' +
    btns.map(([k, lbl]) =>
      '<button type="button" style="padding:2px 7px;font-size:0.74rem" onclick="insertComposerMd(\\'' + targetId + '\\',\\'' + k + '\\')">' + lbl + '</button>',
    ).join("") +
  '</div>';
}

function renderComposer() {
  const rawSched = state.tasks?.scheduledAnnouncements || [];
  const schedList = globalGuildFilter ? rawSched.filter((x) => isChannelInGlobalGuild(x.channelId)) : rawSched;
  const schedRows = schedList.length === 0
    ? '<tr><td colspan="4" class="muted">予約中の投稿はありません（上のフォームで「予約日時」を指定すると登録できます）</td></tr>'
    : schedList.map((s) => {
        const attCount = Array.isArray(s.attachments) ? s.attachments.length : 0;
        const attBadge = attCount > 0 ? ' <span class="badge" style="font-size:0.7rem">📎 ×' + attCount + '</span>' : '';
        const extraChCount = Array.isArray(s.extraChannelIds) ? s.extraChannelIds.length : 0;
        const chLabel = esc(getChannelLabel(s.channelId)) + (extraChCount > 0 ? ' <span class="badge" style="font-size:0.7rem">+' + extraChCount + 'ch</span>' : '');
        const remindBadge = (s.remindBeforeMinutes || 0) > 0 ? ' <span class="badge" style="font-size:0.68rem">🔔 ' + s.remindBeforeMinutes + '分前</span>' : '';
        const mainRow =
          '<tr>' +
            '<td>' + esc(s.title ? "[" + s.title + "] " : "") + esc((s.content || (attCount > 0 ? "(ファイル添付)" : "")).slice(0, 90)) + attBadge + remindBadge + '</td>' +
            '<td class="muted" style="white-space:nowrap">' + new Date(s.sendAt).toLocaleString("ja-JP") + '</td>' +
            '<td class="muted">' + chLabel + '</td>' +
            '<td><div class="row">' +
              '<button type="button" class="' + (editingSchedId === s.id ? "active" : "") + '" onclick="editingSchedId=editingSchedId===\\'' + esc(s.id) + '\\'?\\'\\':\\'' + esc(s.id) + '\\';render()">✏️ 編集</button>' +
              '<button type="button" onclick="duplicateScheduledAnnouncement(\\'' + esc(s.id) + '\\')">📋 複製</button>' +
              '<button type="button" onclick="sendScheduledNow(\\'' + esc(s.id) + '\\')">🚀 今すぐ送信</button>' +
              '<button type="button" class="danger" onclick="removeTask(\\'scheduled\\',\\'' + esc(s.id) + '\\')">取消</button>' +
            '</div></td>' +
          '</tr>';
        if (editingSchedId === s.id) {
          const editRow =
            '<tr style="background:var(--card2)"><td colspan="4">' +
              '<div class="row" style="margin-bottom:6px">' +
                '<span class="muted">送信予定:</span>' +
                '<input id="sched-edit-at" type="datetime-local" value="' + esc(toLocalDateTimeInput(s.sendAt)) + '" />' +
                (s.hasEmbed ? '<span class="muted">カードタイトル:</span><input id="sched-edit-title" value="' + esc(s.embedTitle || "") + '" style="min-width:180px" />' : '') +
              '</div>' +
              '<div class="row" style="margin-bottom:6px">' +
                '<textarea id="sched-edit-content" rows="3" style="flex:1;min-width:240px" placeholder="通常本文">' + esc(s.rawContent || "") + '</textarea>' +
                (s.hasEmbed ? '<textarea id="sched-edit-desc" rows="3" style="flex:1;min-width:240px" placeholder="カード説明文">' + esc(s.embedDescription || "") + '</textarea>' : '') +
              '</div>' +
              '<div class="row">' +
                '<button type="button" class="primary" onclick="saveScheduledEdit(\\'' + esc(s.id) + '\\')">💾 変更を保存</button>' +
                '<button type="button" onclick="editingSchedId=\\'\\';render()">閉じる</button>' +
              '</div>' +
            '</td></tr>';
          return mainRow + editRow;
        }
        return mainRow;
      }).join("");

  const posted = (state.overview?.postedAnnouncements || []).filter((item) => !globalGuildFilter || isChannelInGlobalGuild(item.channelId));
  const postedRows = posted.length === 0
    ? '<tr><td colspan="4" class="muted">投稿済み履歴はまだありません</td></tr>'
    : posted.slice(0, 20).map((item) => {
        const kindLabel = item.embed ? (item.embed.mode === "v2" ? "V2" : "Embed") : "通常";
        return '<tr>' +
          '<td><span class="badge">' + kindLabel + '</span> <strong>' + esc(item.embed?.title || (item.content || "").slice(0, 48) || item.id) + '</strong></td>' +
          '<td class="muted">' + esc(getChannelLabel(item.channelId)) + '</td>' +
          '<td class="muted" style="white-space:nowrap">' + new Date(item.updatedAt || item.postedAt).toLocaleString("ja-JP") + (item.updatedAt ? ' (編集済)' : '') + '</td>' +
          '<td class="row"><button type="button" onclick="loadPostedAnnouncementForEdit(\\'' + esc(item.id) + '\\')">✏️ 編集</button><button type="button" onclick="duplicatePostedAnnouncement(\\'' + esc(item.id) + '\\')">📋 複製</button><button type="button" class="danger" onclick="removePostedAnnouncementDirect(\\'' + esc(item.id) + '\\')">履歴削除</button></td>' +
        '</tr>';
      }).join("");

  return (
    '<div id="ann-builder-card" class="card" onpaste="handleAnnouncementPaste(event)">' +
      '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">' +
        '<div><h2 style="margin:0">📣 メッセージ投稿・予約スタジオ</h2>' +
        '<div class="muted" style="font-size:0.78rem">Bot から Discord へ Markdown 整形済みのコメント・Components V2・Embed を即時送信または日時指定で予約投稿できます。</div></div>' +
        '<div class="row" style="gap:5px;flex-wrap:wrap">' +
          '<span class="muted" style="font-size:0.75rem">定型テンプレート:</span>' +
          '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="applyComposerTemplate(\\'notice\\')">📢 お知らせ</button>' +
          '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="applyComposerTemplate(\\'event\\')">🎉 イベント告知</button>' +
          '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="applyComposerTemplate(\\'maintenance\\')">🔧 メンテ案内</button>' +
          '<button type="button" style="padding:3px 8px;font-size:0.75rem" onclick="applyComposerTemplate(\\'rules\\')">📜 ガイド・ルール</button>' +
        '</div>' +
      '</div>' +
      (editingPostedAnnouncementId
        ? '<div class="row" style="justify-content:space-between;padding:8px 10px;border-radius:8px;background:rgba(96,165,250,0.14);border:1px solid var(--accent);margin-bottom:10px"><span>✏️ 投稿済みメッセージ (<code>' + esc(editingPostedAnnouncementId) + '</code>) を編集中です</span><button type="button" onclick="cancelPostedAnnouncementEdit()">✕ 編集をキャンセル</button></div>'
        : '') +
      '<div class="row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap;align-items:center">' +
        buildChannelPicker("ann-ch", "送信先チャンネルを選択") +
        '<select id="ann-emb-mode" onchange="updateEmbedPreview()" title="投稿形式">' +
          '<option value="plain">💬 通常コメント（Markdown）</option>' +
          '<option value="v2">🎨 Components V2 カード</option>' +
          '<option value="embed">📝 従来 Embed</option>' +
        '</select>' +
        '<input id="ann-send-at" type="datetime-local" title="予約送信日時（空なら即時送信）" oninput="updateEmbedPreview()" />' +
        '<select id="ann-remind-min" title="送信直前リマインド（オーナーDM＋取消ボタン）">' +
          '<option value="0">🔔 直前リマインドなし</option>' +
          '<option value="10">🔔 10分前にDM確認</option>' +
          '<option value="30">🔔 30分前にDM確認</option>' +
          '<option value="60">🔔 60分前にDM確認</option>' +
        '</select>' +
        '<div class="row" style="gap:4px;flex-wrap:wrap">' +
          '<button type="button" style="padding:2px 7px;font-size:0.73rem" onclick="setComposerSendAtPreset(\\'30m\\')">+30分</button>' +
          '<button type="button" style="padding:2px 7px;font-size:0.73rem" onclick="setComposerSendAtPreset(\\'1h\\')">+1時間</button>' +
          '<button type="button" style="padding:2px 7px;font-size:0.73rem" onclick="setComposerSendAtPreset(\\'tonight21\\')">今夜21時</button>' +
          '<button type="button" style="padding:2px 7px;font-size:0.73rem" onclick="setComposerSendAtPreset(\\'tomorrow9\\')">明日9時</button>' +
          '<button type="button" style="padding:2px 7px;font-size:0.73rem" onclick="setComposerSendAtPreset(\\'clear\\')">即時</button>' +
        '</div>' +
      '</div>' +
      (!editingPostedAnnouncementId
        ? '<div class="row" style="margin-bottom:10px;gap:6px;flex-wrap:wrap;align-items:center">' +
            '<span class="muted" style="font-size:0.76rem">📡 マルチ配信（追加チャンネル）:</span>' +
            buildChannelPicker("ann-extra-ch", "追加するチャンネルを選択") +
            '<button type="button" style="padding:3px 9px;font-size:0.76rem" onclick="addAnnouncementExtraChannel()">➕ 追加</button>' +
            '<div id="ann-extra-ch-list" class="row" style="gap:4px;flex-wrap:wrap">' +
              (annExtraChannelIds || []).map((cid) =>
                '<span class="badge" style="display:inline-flex;align-items:center;gap:4px">' + esc(getChannelLabel(cid)) +
                  ' <button type="button" style="padding:0 4px;font-size:0.68rem" onclick="removeAnnouncementExtraChannel(\\'' + esc(cid) + '\\')">×</button></span>',
              ).join("") +
            '</div>' +
          '</div>'
        : '') +
      '<div style="margin-bottom:10px">' +
        '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:4px;flex-wrap:wrap;gap:6px">' +
          '<strong style="font-size:0.82rem">💬 メッセージ本文（Markdown・改行対応）</strong>' +
          '<div class="row" style="gap:5px;align-items:center;flex-wrap:wrap">' +
            '<select id="ann-ai-tone" style="font-size:0.75rem;padding:2px 6px">' +
              '<option value="polite">丁寧なお知らせ</option>' +
              '<option value="exciting">🎉 ワクワク告知</option>' +
              '<option value="maintenance">🔧 メンテ案内</option>' +
              '<option value="summary3">📝 3行要約</option>' +
            '</select>' +
            '<button type="button" style="padding:2px 9px;font-size:0.75rem" onclick="rewriteAnnouncementWithAi()">✨ AIで整形</button>' +
            '<span id="ann-msg-count" class="muted" style="font-size:0.74rem">0 / 2000</span>' +
          '</div>' +
        '</div>' +
        renderComposerMdToolbar("ann-msg") +
        '<textarea id="ann-msg" rows="5" style="width:100%;box-sizing:border-box;font-family:inherit" placeholder="ここに Discord へ投稿するメッセージを入力...（上のボタンで Markdown 装飾や日時タグを挿入できます）" oninput="updateEmbedPreview()"></textarea>' +
      '</div>' +
      '<div id="ann-embed-fields" style="display:none;padding:10px;border-radius:10px;background:var(--card2);border:1px solid var(--border);margin-bottom:10px">' +
        '<div style="font-weight:700;font-size:0.82rem;margin-bottom:6px">🎨 カード（Components V2 / Embed）設定</div>' +
        '<div class="row" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">' +
          '<input id="ann-emb-title" style="flex:1;min-width:170px" placeholder="カードタイトル" oninput="updateEmbedPreview()" />' +
          '<input id="ann-emb-color" type="color" value="#5865f2" title="アクセントカラー" oninput="updateEmbedPreview()" />' +
          '<input id="ann-emb-footer" placeholder="フッター (任意)" oninput="updateEmbedPreview()" />' +
          '<input id="ann-emb-img" placeholder="画像URL (https://...)" oninput="updateEmbedPreview()" />' +
          '<input id="ann-emb-thumb" placeholder="サムネイルURL (任意)" oninput="updateEmbedPreview()" />' +
        '</div>' +
        '<div style="margin-bottom:4px;font-size:0.76rem" class="muted">カード説明文用 Markdown ツールバー:</div>' +
        renderComposerMdToolbar("ann-emb-desc") +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' +
          '<textarea id="ann-emb-desc" rows="4" style="flex:2;min-width:240px" placeholder="カード説明文（Markdown・改行対応）" oninput="updateEmbedPreview()"></textarea>' +
          '<textarea id="ann-emb-btns" rows="4" style="flex:1;min-width:200px" placeholder="リンクボタン (任意・1行1個)\\n例: 公式サイト | https://example.com" oninput="updateEmbedPreview()"></textarea>' +
        '</div>' +
      '</div>' +
      (!editingPostedAnnouncementId
        ? '<div style="margin-bottom:10px">' +
            '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:4px">' +
              '<strong style="font-size:0.82rem">📎 ファイル・画像添付（最大 4 件・各 25MB まで / 画像・動画・音声・PDF・テキスト・ZIP）</strong>' +
              '<span id="ann-img-count" class="muted" style="font-size:0.74rem">' + (annUploadedImages.length || 0) + ' / 4</span>' +
            '</div>' +
            '<div id="ann-img-drop" style="border:1.5px dashed var(--border);border-radius:10px;padding:12px;text-align:center;cursor:pointer;background:var(--card2);transition:border-color 0.15s" ' +
              'onclick="document.getElementById(\\'ann-img-file\\')?.click()" ' +
              'ondragover="event.preventDefault();this.style.borderColor=\\'var(--accent)\\'" ' +
              'ondragleave="this.style.borderColor=\\'var(--border)\\'" ' +
              'ondrop="handleAnnouncementDrop(event)">' +
              '<input id="ann-img-file" type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp4,application/pdf,.txt,.md,.csv,.json,.zip" multiple style="display:none" onchange="uploadAnnouncementImageFiles(this.files);this.value=\\'\\'" />' +
              '<div class="muted" style="font-size:0.8rem">📎 クリックしてファイル選択 / ここにドラッグ＆ドロップ / <code>Ctrl+V</code> でスクショ貼り付け</div>' +
            '</div>' +
            '<div id="ann-img-list" class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">' +
              (annUploadedImages || []).map((a) => renderAnnouncementAttachmentCard(a)).join("") +
            '</div>' +
          '</div>'
        : '') +
      '<div class="row" style="justify-content:flex-end;gap:8px;margin-bottom:10px">' +
        (!editingPostedAnnouncementId
          ? '<button type="button" style="padding:8px 14px" onclick="saveAnnouncementDraftDirect()">📝 下書き保存</button>'
          : '') +
        '<button type="button" class="primary" style="padding:8px 16px;font-weight:700" onclick="sendAnnouncement()">' + (editingPostedAnnouncementId ? '💾 Discord 上の投稿を更新' : '📤 送信 / 予約登録') + '</button>' +
      '</div>' +
      '<div style="font-weight:700;font-size:0.82rem;margin-bottom:6px">👁️ Discord 風ライブプレビュー</div>' +
      '<div id="ann-preview-box" class="embed-preview"><div class="muted">メッセージ本文やカード内容を入力すると、ここに Discord 風 Markdown ライブプレビューが表示されます</div></div>' +
    '</div>' +
    '<div class="card">' +
      '<h2>⏰ 予約投稿一覧（' + schedList.length + '件）</h2>' +
      '<table><thead><tr><th>内容</th><th>送信予定日時</th><th>チャンネル</th><th>操作</th></tr></thead><tbody>' + schedRows + '</tbody></table>' +
    '</div>' +
    (function () {
      const drafts = state.tasks?.announcementDrafts || [];
      const draftRows = drafts.length === 0
        ? '<tr><td colspan="4" class="muted">保存済みの下書きはありません（フォームの「📝 下書き保存」で日時未定のまま保存できます）</td></tr>'
        : drafts.map((d) =>
            '<tr>' +
              '<td><strong>' + esc(d.name) + '</strong>' + (d.embed ? ' <span class="badge">' + (d.embed.mode === "v2" ? "V2" : "Embed") + '</span>' : '') + '</td>' +
              '<td class="muted">' + (d.channelId ? esc(getChannelLabel(d.channelId)) : "-") + '</td>' +
              '<td class="muted" style="white-space:nowrap">' + new Date(d.updatedAt).toLocaleString("ja-JP") + '</td>' +
              '<td class="row"><button type="button" onclick="loadAnnouncementDraft(\\'' + esc(d.id) + '\\')">📂 読み込む</button><button type="button" class="danger" onclick="removeAnnouncementDraftDirect(\\'' + esc(d.id) + '\\')">削除</button></td>' +
            '</tr>',
          ).join("");
      return '<div class="card"><h2>📝 保存済みの下書き一覧（' + drafts.length + '件）</h2><table><thead><tr><th>下書き名</th><th>チャンネル</th><th>更新日時</th><th>操作</th></tr></thead><tbody>' + draftRows + '</tbody></table></div>';
    })() +
    '<div class="card">' +
      '<h2>📌 投稿済みメッセージ履歴（後から Discord 上の投稿を直接編集可能・' + posted.length + '件）</h2>' +
      '<table><thead><tr><th>形式 / 内容</th><th>チャンネル</th><th>投稿・更新日時</th><th>操作</th></tr></thead><tbody>' + postedRows + '</tbody></table>' +
    '</div>'
  );
}

function renderAuditLog() {
  const a = state.audit || { total: 0, items: [] };
  const items = a.items || [];
  const cats = [...new Set(items.map((x) => x.category).filter(Boolean))];
  const q = auditQuery.trim().toLowerCase();
  const filtered = items.filter((x) =>
    (!auditCatFilter || x.category === auditCatFilter) &&
    (!auditResultFilter || (auditResultFilter === "ok" ? x.ok : !x.ok)) &&
    (!q || x.label.toLowerCase().includes(q) || x.path.toLowerCase().includes(q) || x.category.toLowerCase().includes(q))
  );
  const catOpts = ['<option value="">全カテゴリ</option>']
    .concat(cats.map((c) => '<option value="' + esc(c) + '"' + (auditCatFilter === c ? " selected" : "") + '>' + esc(c) + '</option>'))
    .join("");
  const rows = filtered.length === 0
    ? '<tr><td colspan="5" class="muted">' + (items.length === 0 ? "まだ操作履歴はありません（設定変更・復元・送信・削除を行うと自動記録されます）" : "該当する操作履歴はありません") + '</td></tr>'
    : filtered.map((x) => '<tr>' +
        '<td class="muted" style="white-space:nowrap">' + esc(new Date(x.ts).toLocaleString()) + '</td>' +
        '<td><span class="badge">' + esc(x.category) + '</span></td>' +
        '<td>' + esc(x.label) + '</td>' +
        '<td class="muted"><code>' + esc(x.method) + ' ' + esc(x.path) + '</code></td>' +
        '<td><span class="badge ' + (x.ok ? "ok" : "open") + '">' + (x.ok ? "✅ " : "❌ ") + x.statusCode + '</span></td>' +
      '</tr>').join("");
  return (
    '<div class="card row" style="justify-content:space-between">' +
      '<div class="row">' +
        '<strong>カテゴリ:</strong><select onchange="auditCatFilter=this.value;render()">' + catOpts + '</select>' +
        '<strong>結果:</strong><select onchange="auditResultFilter=this.value;render()">' +
          '<option value=""' + (auditResultFilter === "" ? " selected" : "") + '>すべて</option>' +
          '<option value="ok"' + (auditResultFilter === "ok" ? " selected" : "") + '>成功のみ</option>' +
          '<option value="err"' + (auditResultFilter === "err" ? " selected" : "") + '>失敗のみ</option>' +
        '</select>' +
        '<input id="audit-search" value="' + esc(auditQuery) + '" placeholder="操作内容・パスで検索..." style="min-width:220px" oninput="auditQuery=this.value;render()" />' +
      '</div>' +
      '<div class="row">' +
        '<span class="muted">表示中: ' + filtered.length + ' / 全 ' + items.length + ' 件</span>' +
        '<button class="danger" onclick="clearAuditLogs()">🗑️ 履歴クリア</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h2>🕵️ ダッシュボード操作監査ログ</h2><table><thead><tr><th>日時</th><th>カテゴリ</th><th>操作内容</th><th>エンドポイント</th><th>結果</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
  );
}

function renderLoadingSkeleton() {
  return (
    '<div class="skeleton-grid">' +
      '<div class="skeleton-card"><div class="skeleton-line sm"></div><div class="skeleton-line lg"></div></div>' +
      '<div class="skeleton-card"><div class="skeleton-line sm"></div><div class="skeleton-line lg"></div></div>' +
      '<div class="skeleton-card"><div class="skeleton-line sm"></div><div class="skeleton-line lg"></div></div>' +
      '<div class="skeleton-card"><div class="skeleton-line sm"></div><div class="skeleton-line lg"></div></div>' +
    '</div>' +
    '<div class="skeleton-card"><div class="skeleton-line sm" style="width:28%"></div><div class="skeleton-line" style="width:92%"></div><div class="skeleton-line" style="width:76%"></div><div class="skeleton-line" style="width:84%"></div></div>' +
    '<div class="skeleton-card"><div class="skeleton-line sm" style="width:32%"></div><div class="skeleton-line" style="width:88%"></div><div class="skeleton-line" style="width:68%"></div></div>'
  );
}

let lastRenderedTab = "";
function render() {
  const el = document.getElementById("app");
  if (!state.overview) { el.innerHTML = renderLoadingSkeleton(); return; }
  const isSameTab = lastRenderedTab === activeTab;
  const prevScrollX = typeof window !== "undefined" ? window.scrollX : 0;
  const prevScrollY = typeof window !== "undefined" ? window.scrollY : 0;
  const prevLyricsScrollTop = document.getElementById("vcm-lyrics-scroll")?.scrollTop ?? null;
  lastRenderedTab = activeTab;
  const prevFocusId = document.activeElement?.id || "";
  const prevCaret = typeof document.activeElement?.selectionStart === "number" ? document.activeElement.selectionStart : null;
  const prevCaretEnd = typeof document.activeElement?.selectionEnd === "number" ? document.activeElement.selectionEnd : prevCaret;
  if (typeof captureComposerFormState === "function") captureComposerFormState();
  if (activeTab === "overview") el.innerHTML = renderGlobalGuildBanner() + renderOverview();
  else if (activeTab === "usage") el.innerHTML = renderGlobalGuildBanner() + renderUsage();
  else if (activeTab === "pets") el.innerHTML = renderGlobalGuildBanner() + renderPets();
  else if (activeTab === "community") el.innerHTML = renderGlobalGuildBanner() + renderCommunity();
  else if (activeTab === "members") el.innerHTML = renderGlobalGuildBanner() + renderMembers();
  else if (activeTab === "vcstats") el.innerHTML = renderGlobalGuildBanner() + renderVcStats();
  else if (activeTab === "games") el.innerHTML = renderGlobalGuildBanner() + renderGames();
  else if (activeTab === "gallery") el.innerHTML = renderGlobalGuildBanner() + renderGallery();
  else if (activeTab === "webdj") el.innerHTML = renderGlobalGuildBanner() + renderWebDj();
  else if (activeTab === "monitors") el.innerHTML = renderGlobalGuildBanner() + renderMonitors();
  else if (activeTab === "composer") el.innerHTML = renderGlobalGuildBanner() + renderComposer();
  else if (activeTab === "tasks") el.innerHTML = renderGlobalGuildBanner() + renderTasks();
  else if (activeTab === "smarthome") el.innerHTML = renderGlobalGuildBanner() + renderSmartHome();
  else if (activeTab === "ai") el.innerHTML = renderGlobalGuildBanner() + renderAiSettings();
  else if (activeTab === "playground") el.innerHTML = renderGlobalGuildBanner() + renderPlayground();
  else if (activeTab === "guildsettings") el.innerHTML = renderGlobalGuildBanner() + renderGuildSettings();
  else if (activeTab === "guildadmin") el.innerHTML = renderGlobalGuildBanner() + renderGuildAdmin();
  else if (activeTab === "commands") el.innerHTML = renderGlobalGuildBanner() + renderCommands();
  else if (activeTab === "ops") el.innerHTML = renderGlobalGuildBanner() + renderOps();
  else if (activeTab === "audit") el.innerHTML = renderGlobalGuildBanner() + renderAuditLog();
  else el.innerHTML = renderGlobalGuildBanner() + renderLogs();
  enhanceCardsAndToc();
  enhanceFormDrawers();
  enhanceTables();
  enhanceEmptyStates();
  enhanceCopyableCode();
  highlightChangedKpis();
  animateKpiCountups();
  applyReadOnlyUiGuard();
  updateMusicMiniPlayerBar();
  if (activeTab === "composer" && typeof restoreComposerFormState === "function") {
    restoreComposerFormState();
  }
  if (prevFocusId && (prevFocusId === "log-search" || prevFocusId === "livetail-search" || prevFocusId === "cmd-search" || prevFocusId === "mem-search" || prevFocusId === "audit-search" || prevFocusId.startsWith("ann-"))) {
    const restored = document.getElementById(prevFocusId);
    if (restored) {
      restored.focus();
      if (prevCaret !== null && typeof restored.setSelectionRange === "function") {
        restored.setSelectionRange(prevCaret, prevCaretEnd !== null ? prevCaretEnd : prevCaret);
      }
    }
  }
  if (activeTab === "logs" && logFollow) {
    const lb = document.getElementById("log-stream-box");
    if (lb) lb.scrollTop = lb.scrollHeight;
  }
  if (activeTab === "logs" && liveTailAutoScroll && !liveTailPaused) {
    const ltb = document.getElementById("livetail-stream-box");
    if (ltb) ltb.scrollTop = ltb.scrollHeight;
  }
  if (prevLyricsScrollTop !== null) {
    const lyrEl = document.getElementById("vcm-lyrics-scroll");
    if (lyrEl) lyrEl.scrollTop = prevLyricsScrollTop;
  }
  if (isSameTab && typeof window !== "undefined" && typeof window.scrollTo === "function") {
    if (Math.abs(window.scrollY - prevScrollY) > 2 || Math.abs(window.scrollX - prevScrollX) > 2) {
      window.scrollTo(prevScrollX, prevScrollY);
    }
  }
}

function updateMusicMiniPlayerBar() {
  const bar = document.getElementById("music-mini-bar");
  if (!bar) return;
  const guilds = state.guildadmin?.vcMixer?.guilds || [];
  const activeGuild =
    (globalGuildFilter
      ? guilds.find((g) => g.guildId === globalGuildFilter && g.music?.current)
      : null) || guilds.find((g) => g.music?.current);
  if (activeTab === "webdj" || !activeGuild || !activeGuild.music?.current) {
    bar.style.display = "none";
    bar.innerHTML = "";
    if (typeof document !== "undefined" && document.body) {
      document.body.style.paddingBottom = "";
    }
    return;
  }
  const m = activeGuild.music;
  const cur = m.current;
  const gidEsc = esc(activeGuild.guildId);
  const fmtS = (sec) => {
    const s = Math.max(0, Math.round(sec || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const dur = Math.max(1, m.activeDurationSec || cur.durationSec || 1);
  const elap = computeLiveMusicElapsedSec(m);
  const vol = m.volumePct ?? 40;
  const thumbHtml = cur.thumbnail
    ? '<img src="' + esc(cur.thumbnail) + '" referrerpolicy="no-referrer" alt="" style="width:42px;height:42px;object-fit:cover;border-radius:6px;flex-shrink:0" />'
    : '<div style="width:42px;height:42px;border-radius:6px;background:linear-gradient(135deg,#1db954,#3b82f6);display:flex;align-items:center;justify-content:center;font-size:1.15rem;flex-shrink:0">🎵</div>';
  bar.innerHTML =
    '<div style="max-width:1360px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1">' +
        thumbHtml +
        '<div style="min-width:0">' +
          '<div style="font-weight:700;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(cur.title) + '</div>' +
          '<div class="muted" style="font-size:0.75rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
            esc(cur.artist) + ' ・ <span id="mini-seek-cur" style="font-variant-numeric:tabular-nums">' + fmtS(elap) + '</span> / ' + fmtS(dur) +
            ' <span class="badge" style="margin-left:4px">' + esc(activeGuild.guildName || activeGuild.guildId) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="row" style="align-items:center;gap:6px;flex-wrap:wrap">' +
        '<button type="button" style="padding:4px 10px" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'pause\\')">' + (m.paused ? '▶️' : '⏸️') + '</button>' +
        '<button type="button" style="padding:4px 10px" onclick="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'skip\\')">⏭️</button>' +
        '<span class="muted" style="font-size:0.76rem">🔊 <strong id="mini-vol-lbl">' + vol + '%</strong></span>' +
        '<input type="range" min="1" max="100" step="1" value="' + vol + '" style="width:160px;max-width:35vw" oninput="const el=document.getElementById(\\'mini-vol-lbl\\');if(el)el.textContent=this.value+\\'%\\'" onchange="vcMixerMusicControl(\\'' + gidEsc + '\\',\\'volume\\',{volumePct:Number(this.value)})" />' +
        '<button type="button" style="padding:4px 10px;font-size:0.78rem" onclick="showTab(\\'webdj\\')">🎛️ DJブース</button>' +
      '</div>' +
    '</div>';
  bar.style.display = "block";
  if (typeof document !== "undefined" && document.body) {
    document.body.style.paddingBottom = "74px";
  }
}

render();
refreshAll();

// Server-Sent Events (SSE) で変更を検知したら自動更新
let sseConnected = false;
let pendingRefreshAfterEdit = false;

const EDIT_INPUT_IDS = new Set(["budget-input", "cmd-palette-input", "member-search-input", "ogiri-hof-search", "ov-gemini-reason", "us-gemini-reason", "mem-ch", "mem-text", "mem-search", "mem-edit-text", "mem-copy-ch", "presence-text", "ann-ch", "ann-msg", "ann-emb-mode", "ann-emb-title", "ann-emb-desc", "ann-emb-footer", "ann-emb-img", "ann-emb-thumb", "ann-emb-btns", "ann-send-at", "ro-token-label", "ro-token-days", "ewh-name", "ewh-url", "ewh-secret", "log-search", "livetail-search", "cmd-search", "audit-search", "mon-ch", "mon-val", "mon-title", "mon-price", "mon-currency", "mon-role", "wd-ch", "wd-name", "wd-role", "matrix-ch-input", "adj-user-id", "adj-user-name", "adj-coin", "adj-xp", "adj-level", "adj-memo", "rr-level", "rr-role", "ev-title", "ev-at", "ev-cap", "ev-desc", "ev-rem-msg", "bd-uid", "bd-name", "bd-m", "bd-d", "bd-note", "bdc-hour", "qc-threshold", "rc-hour", "tr-line", "cd-title", "cd-date", "cd-hour", "rem-msg", "rem-at", "dig-time", "dig-topic", "sched-edit-at", "sched-edit-content", "sched-edit-title", "sched-edit-desc", "rp-title", "rp-desc", "rp-label", "vp-title", "vp-desc", "tvc-lobby", "tvc-tpl", "tvc-limit", "ai-ch", "ai-model", "persona-ch", "persona-custom", "pg-ch", "pg-model", "pg-model-a", "pg-model-b", "pg-tpl-name", "pg-sys", "pg-prompt", "sticky-title", "sticky-content", "sticky-cd", "am-max", "am-win", "wel-join", "wel-leave", "trig-kw", "trig-react", "trig-reply", "trig-cd", "ifttt-name", "ifttt-trig-kw", "ifttt-trig-cnt", "ifttt-trig-emoji", "ifttt-trig-time", "ifttt-act-coins", "ifttt-act-msg", "ifttt-act-thread", "ifttt-act-emoji", "ifttt-cd", "vcm-tts-text", "vcm-dict-word", "vcm-dict-read", "vcm-dict-csv", "vcm-music-query", "vcm-aidj-mood", "vcm-pl-name", "vcm-pl-queries", "cmd-ctrl-search", "ucal-ev-title", "ucal-ev-time", "ucal-cd-title", "ucal-bd-name"]);

function isEditingInput(el) {
  if (!el) return false;
  if (el.classList && el.classList.contains("table-filter-input")) return true;
  if (!el.id) return false;
  return EDIT_INPUT_IDS.has(el.id) || el.id.startsWith("sug-note-");
}

function scheduleAutoRefresh() {
  const activeEl = document.activeElement;
  if (isEditingInput(activeEl)) {
    pendingRefreshAfterEdit = true;
    return;
  }
  refreshAll();
}

document.addEventListener("focusout", (ev) => {
  if (pendingRefreshAfterEdit && isEditingInput(ev.target)) {
    pendingRefreshAfterEdit = false;
    refreshAll();
  }
});

function connectEvents() {
  const badge = document.getElementById("live-badge");
  const es = new EventSource(withToken("/api/events"));
  es.onopen = () => {
    sseConnected = true;
    if (badge) {
      badge.className = "badge ok hdr-live-badge";
      badge.textContent = "🟢 自動更新 ON";
    }
  };
  es.addEventListener("update", () => {
    if (badge && badge.classList) {
      badge.classList.remove("live-pulse-flash");
      void badge.offsetWidth;
      badge.classList.add("live-pulse-flash");
    }
    scheduleAutoRefresh();
  });
  es.addEventListener("activity", (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data && typeof data.summary === "string") {
        liveTailEvents.push({
          id: data.id || Date.now(),
          ts: Number(data.ts || Date.now()),
          kind: data.kind || "system",
          guildName: data.guildName || "",
          channelName: data.channelName || "",
          userName: data.userName || "",
          summary: data.summary,
        });
        if (liveTailEvents.length > 250) {
          liveTailEvents = liveTailEvents.slice(-250);
        }
        if (activeTab === "logs" && !liveTailPaused) render();
      }
    } catch {}
  });
  es.addEventListener("log", (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if ((data.level === "ERROR" || data.level === "WARN") && data.line) {
        liveTailEvents.push({
          id: Date.now() + Math.random(),
          ts: Date.now(),
          kind: "error",
          guildName: data.level,
          channelName: "",
          userName: "",
          summary: String(data.line).slice(0, 260),
        });
        if (liveTailEvents.length > 250) {
          liveTailEvents = liveTailEvents.slice(-250);
        }
        if (activeTab === "logs" && !liveTailPaused) render();
      }
      if (data.level === "ERROR") {
        if (logSound) playErrorBeep();
        if (logNotify && "Notification" in window && Notification.permission === "granted") {
          new Notification("Discord Bot ERROR", { body: String(data.line || "").slice(0, 180) });
        }
      }
      if (!state.logs || logDate) return;
      if (data.level === "ERROR") state.logs.errorCount = (state.logs.errorCount || 0) + 1;
      else if (data.level === "WARN") state.logs.warnCount = (state.logs.warnCount || 0) + 1;
      updateSidebarBadges();
    updateHeaderBillingButton();
    updateAlertBell();
      const matchLevel =
        logLevel === "ALL" ||
        (logLevel === "ERROR" && data.level === "ERROR") ||
        (logLevel === "WARN" && (data.level === "WARN" || data.level === "ERROR"));
      if (logFollow && matchLevel && data.line) {
        state.logs.lines = (state.logs.lines || []).concat(data.line).slice(-logLines);
        if (activeTab === "logs") render();
      }
    } catch {}
  });
  es.onerror = () => {
    sseConnected = false;
    if (badge) {
      badge.className = "badge open hdr-live-badge";
      badge.textContent = "🟠 再接続中...";
    }
  };
}

connectEvents();
setInterval(() => {
  if (!sseConnected && document.visibilityState === "visible") {
    scheduleAutoRefresh();
  }
}, 15000);

function tickMusicSeekBars() {
  const guilds = state.guildadmin?.vcMixer?.guilds || [];
  if (guilds.length === 0) return;
  const fmtS = (sec) => {
    const s = Math.max(0, Math.round(sec || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const djGuild =
    (vcMixerGuildId ? guilds.find((g) => g.guildId === vcMixerGuildId) : null) ||
    guilds.find((g) => g.music?.current) ||
    guilds[0];
  if (djGuild && djGuild.music?.current && !djGuild.music.paused) {
    const m = djGuild.music;
    const dur = Math.max(1, Number(m.activeDurationSec || m.current.durationSec || 1));
    const elap = computeLiveMusicElapsedSec(m);
    if (!vcMusicSeeking) {
      const seekBar = document.getElementById("vcm-seek-bar");
      const seekCur = document.getElementById("vcm-seek-cur");
      if (seekBar) seekBar.value = String(elap);
      if (seekCur) seekCur.textContent = fmtS(elap);
    }
    if (elap >= dur && vcMusicEndedSyncTrackId !== m.current.id) {
      vcMusicEndedSyncTrackId = m.current.id;
      scheduleAutoRefresh();
    }
  }
  const miniGuild =
    (globalGuildFilter
      ? guilds.find((g) => g.guildId === globalGuildFilter && g.music?.current)
      : null) || guilds.find((g) => g.music?.current);
  if (miniGuild && miniGuild.music?.current && !miniGuild.music.paused) {
    const elap = computeLiveMusicElapsedSec(miniGuild.music);
    const miniCur = document.getElementById("mini-seek-cur");
    if (miniCur) miniCur.textContent = fmtS(elap);
  }
}

let vcSpecCacheKey = "";
let vcSpecCacheBytes = null;
function decodeSpectrumBytes(trackId, b64) {
  const key = trackId + ":" + b64.length;
  if (vcSpecCacheKey === key && vcSpecCacheBytes) return vcSpecCacheBytes;
  try {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    vcSpecCacheKey = key;
    vcSpecCacheBytes = arr;
    return arr;
  } catch {
    return null;
  }
}

function tickMusicSpectrumVisualizer() {
  const vizEl = document.getElementById("vcm-glass-viz");
  if (!vizEl) return;
  const guilds = (state.guildadmin?.vcMixer?.guilds || []).filter((g) => isInGlobalGuild(g.guildId));
  const djGuild =
    (vcMixerGuildId ? guilds.find((g) => g.guildId === vcMixerGuildId) : null) ||
    guilds.find((g) => g.music?.current) ||
    guilds[0];
  const m = djGuild && djGuild.music;
  if (!m || !m.current || m.paused) return;
  const dur = Math.max(1, Number(m.activeDurationSec || m.current.durationSec || 1));
  const fetchedAt =
    typeof guildAdminFetchedAt === "number" && guildAdminFetchedAt > 0
      ? guildAdminFetchedAt
      : Date.now();
  const exactSec = Math.min(dur, Math.max(0, Number(m.elapsedSec || 0) + (Date.now() - fetchedAt) / 1000));
  const bars = vizEl.children;
  const nBars = bars.length;
  const spec = m.current.spectrum;
  const bytes = spec && spec.data ? decodeSpectrumBytes(m.current.id, spec.data) : null;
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
}

setInterval(() => {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  tickMusicSeekBars();
}, 1000);

setInterval(() => {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  tickMusicSpectrumVisualizer();
}, 100);

const vcDjClientId = "adm-" + Math.random().toString(36).slice(2, 10);
let vcDjEventSource = null;
let vcDjEventGuildId = "";
const vcDjSeenReactionIds = new Set();
let vcDjReactionsHydratedGuildId = "";

function markVcDjReactionSeen(id) {
  if (!id) return true;
  if (vcDjSeenReactionIds.has(id)) return false;
  vcDjSeenReactionIds.add(id);
  if (vcDjSeenReactionIds.size > 120) {
    const first = vcDjSeenReactionIds.values().next().value;
    if (first) vcDjSeenReactionIds.delete(first);
  }
  return true;
}

function spawnVcDjFloatingEmoji(emoji) {
  const layer = document.getElementById("vcm-react-layer");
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

function flushVcDjRecentReactions(guildId, list) {
  if (!guildId || !Array.isArray(list)) return;
  const isInitial = vcDjReactionsHydratedGuildId !== guildId;
  vcDjReactionsHydratedGuildId = guildId;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || !item.id || !item.emoji) continue;
    if (!markVcDjReactionSeen(item.id)) continue;
    if (!isInitial) {
      spawnVcDjFloatingEmoji(item.emoji);
    }
  }
}

async function vcMixerSendReaction(guildId, emoji) {
  try {
    const res = await fetch(withToken("/api/guild-admin/vc-mixer/music/reaction"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, emoji, clientId: vcDjClientId }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.event?.id && markVcDjReactionSeen(data.event.id)) {
        spawnVcDjFloatingEmoji(data.event.emoji || emoji);
      }
      if (data?.listenerCount) {
        const el = document.getElementById("vcm-listener-count");
        if (el) el.textContent = String(Math.max(1, Number(data.listenerCount)));
      }
    }
  } catch {}
}

function syncVcDjLiveStream() {
  const guilds = state.guildadmin?.vcMixer?.guilds || [];
  const djGuild =
    (vcMixerGuildId ? guilds.find((g) => g.guildId === vcMixerGuildId) : null) ||
    guilds.find((g) => g.music?.current) ||
    guilds[0];
  const targetGuildId = activeTab === "webdj" && djGuild ? djGuild.guildId : "";
  if (targetGuildId && djGuild?.music?.recentReactions) {
    flushVcDjRecentReactions(targetGuildId, djGuild.music.recentReactions);
  }
  if (typeof EventSource === "undefined") return;
  const isConnected =
    vcDjEventSource && vcDjEventSource.readyState !== 2;
  if (targetGuildId === vcDjEventGuildId && (!targetGuildId || isConnected)) return;
  if (vcDjEventSource) {
    try { vcDjEventSource.close(); } catch {}
    vcDjEventSource = null;
  }
  vcDjEventGuildId = targetGuildId;
  if (!targetGuildId) return;
  try {
    const es = new EventSource(
      withToken(
        "/api/guild-admin/vc-mixer/music/events?guildId=" +
          encodeURIComponent(targetGuildId) +
          "&clientId=" +
          encodeURIComponent(vcDjClientId),
      ),
    );
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "reaction" && msg.emoji) {
          if (markVcDjReactionSeen(msg.id)) {
            spawnVcDjFloatingEmoji(msg.emoji);
          }
        } else if (msg.type === "listeners") {
          const el = document.getElementById("vcm-listener-count");
          if (el) el.textContent = String(Math.max(1, Number(msg.count || 1)));
        } else if (msg.type === "volume" && typeof msg.volumePct === "number") {
          const vol = Math.max(0, Math.min(100, Math.round(msg.volumePct)));
          const gList = state.guildadmin?.vcMixer?.guilds || [];
          const gTarget = gList.find((x) => x.guildId === targetGuildId);
          if (gTarget?.music) {
            if (gTarget.music.volumePct > 0 && vol === 0 && typeof vcMixerPrevVolumeByGuild !== "undefined") {
              vcMixerPrevVolumeByGuild[targetGuildId] = gTarget.music.volumePct;
            }
            gTarget.music.volumePct = vol;
          }
          const slider = document.getElementById("vcm-music-vol");
          if (slider) slider.value = String(vol);
          const lbl = document.getElementById("vcm-music-vol-lbl");
          if (lbl) lbl.textContent = vol + "%";
          const muteBtn = document.getElementById("vcm-music-mute-btn");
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
      if (es.readyState === 2 && vcDjEventSource === es) {
        vcDjEventSource = null;
      }
    };
    vcDjEventSource = es;
  } catch {}
}

setInterval(() => {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  syncVcDjLiveStream();
}, 1500);

// --- コマンドパレット (Ctrl+K クイックジャンプ) ---
let cpOpen = false;
let cpQuery = "";
let cpSelectedIndex = 0;
let cpFilteredItems = [];

const CP_TAB_MAP = {
  overview: { title: "🩺 概要・障害監視", keywords: "overview status env health breaker 権限 環境変数" },
  usage: { title: "📊 API使用量・健全性", keywords: "usage cost budget token heatmap コスト 予算 課金" },
  logs: { title: "🪵 ログビューア", keywords: "logs error warn tail ログ エラー" },
  audit: { title: "🕵️ 操作監査ログ", keywords: "audit history 監査 履歴" },
  pets: { title: "🐾 ペット＆殿堂入り", keywords: "pets gif hall ペット" },
  community: { title: "🏆 ランキング＆統計", keywords: "community coin xp level rank ランキング コイン 経験値" },
  members: { title: "🔎 メンバー検索・調整", keywords: "members profile user coin xp adjust メンバー 検索 プロフィール 手動調整 付与" },
  games: { title: "🎮 ゲーム・ガチャ・おみくじ", keywords: "games gacha fortune ogiri synchro ゲーム ガチャ" },
  gallery: { title: "🖼️ 画像ギャラリー", keywords: "gallery image photo screenshot food ramen album 画像 アルバム スクショ 飯テロ イラスト 検索" },
  webdj: { title: "🎵 Web DJ ブース", keywords: "webdj dj music player queue playlist ai dj eq vc mixer soundboard sfx ambient tts pomodoro jingle 音楽 再生 キュー プレイリスト イコライザー 効果音 環境音 読み上げ ポモドーロ" },
  vcstats: { title: "🎙️ 通話（VC）統計", keywords: "vc voice stats mvp 通話 統計 入退室 ペア" },
  monitors: { title: "📡 /monitor 一覧", keywords: "monitors youtube twitch github rss steam weather price quake 監視" },
  composer: { title: "📣 メッセージ投稿・予約", keywords: "composer post announce message markdown embed v2 schedule 予約 投稿 コメント マークダウン 整形" },
  tasks: { title: "⏰ タスク・ミュート", keywords: "tasks remind digest announce mute リマインダー ダイジェスト 予約 アナウンス" },
  smarthome: { title: "🏠 スマートホーム・WOL", keywords: "smarthome wol wake on lan switchbot home assistant webhook pc 電源 起動 家電" },
  ai: { title: "⚙️ AI設定・記憶メモ", keywords: "ai model persona thinking memory sticky bridge モデル キャラ 記憶 固定" },
  playground: { title: "🧪 AI プレイグラウンド", keywords: "playground prompt ab compare 試運転 比較" },
  guildsettings: { title: "🛡️ 基本設定・権限", keywords: "guildsettings settings matrix automod welcome ticket tempvc command export train 基本設定 権限 コマンド 複製 電車" },
  guildadmin: { title: "📣 サーバー管理・投稿", keywords: "guildadmin rolepanel verify birthday schedule event countdown calendar 誕生日 日程 認証 チケット カレンダー" },
  commands: { title: "📚 コマンド一覧・ランキング", keywords: "commands analytics ranking コマンド 利用回数 未使用" },
  ops: { title: "🧰 バックアップ・操作", keywords: "ops backup restore presence announce バックアップ 復元 ステータス" },
};

function buildCommandPaletteItems() {
  const items = [];
  if (!cpQuery.trim() && Array.isArray(recentTabs) && recentTabs.length > 0) {
    for (const tabKey of recentTabs) {
      const meta = CP_TAB_MAP[tabKey];
      if (!meta || tabKey === activeTab) continue;
      items.push({
        cat: "最近開いたタブ",
        title: "🕘 " + meta.title,
        keywords: "recent " + meta.keywords,
        run: () => showTab(tabKey),
      });
    }
  }
  for (const [tabKey, meta] of Object.entries(CP_TAB_MAP)) {
    items.push({
      cat: "タブ",
      title: meta.title,
      keywords: meta.keywords,
      run: () => showTab(tabKey),
    });
  }
  items.push(
    { cat: "クイック操作", title: "💳 Gemini API 課金機能の ON/OFF 切替", keywords: "gemini billing stop 課金 停止 再開", run: () => toggleGeminiBillingQuick() },
    { cat: "クイック操作", title: "🔄 ダッシュボードを今すぐ再読込", keywords: "refresh reload 更新", run: () => { refreshAll(); showToast("データを更新しました", "ok"); } },
    { cat: "クイック操作", title: "🔔 アラートセンターを開く", keywords: "alert bell notification アラート 通知 警告", run: () => toggleAlertCenter() },
    { cat: "クイック操作", title: "⚙️ ダッシュボード表示設定を開く", keywords: "settings ui prefs 設定 外観 テーマ", run: () => openSettingsModal() },
    { cat: "クイック操作", title: "⌨️ キーボードショートカット一覧", keywords: "shortcuts help keybind ショートカット", run: () => openShortcutsModal() },
    { cat: "外観・テーマ", title: "🌓 ダーク／ライトテーマ切替", keywords: "theme dark light テーマ ダーク ライト", run: () => toggleTheme() },
    { cat: "外観・テーマ", title: "📐 表示密度を切替（標準 / コンパクト）", keywords: "density compact normal 密度 コンパクト", run: () => toggleDensity() },
    { cat: "外観・テーマ", title: "◀▶ サイドバー幅を切替（通常 / ミニ）", keywords: "sidebar mini collapse サイドバー", run: () => toggleSidebarMini() },
    { cat: "外観・テーマ", title: "🔵 アクセントカラー: Ocean (青)", keywords: "accent color ocean blue カラー 青", run: () => setAccentTheme("ocean") },
    { cat: "外観・テーマ", title: "🟢 アクセントカラー: Emerald (緑)", keywords: "accent color emerald green カラー 緑", run: () => setAccentTheme("emerald") },
    { cat: "外観・テーマ", title: "🟠 アクセントカラー: Sunset (橙)", keywords: "accent color sunset orange カラー 橙", run: () => setAccentTheme("sunset") },
    { cat: "外観・テーマ", title: "⚪ アクセントカラー: Mono (モノクロ)", keywords: "accent color mono gray カラー モノクロ", run: () => setAccentTheme("mono") },
    { cat: "機能ジャンプ", title: "🎛️ コマンド単位・カテゴリ別 ON/OFF 管理", keywords: "command toggle disable enable コマンド 無効 有効 カテゴリ", run: () => showTab("guildsettings") },
    { cat: "機能ジャンプ", title: "📅 統合イベントカレンダー（月間ビュー）", keywords: "calendar event birthday countdown schedule ifttt カレンダー 予定 誕生日", run: () => openGuildAdminSubTab("calendar") },
    { cat: "機能ジャンプ", title: "🎙️ VC・オーディオ Web ミキサー＆リモコン", keywords: "vc mixer soundboard sfx ambient tts pomodoro jingle 効果音 環境音 辞書 ポモドーロ", run: () => showTab("webdj") },
    { cat: "機能ジャンプ", title: "🎂 誕生日登録＆自動お祝い設定", keywords: "birthday 誕生日 毎年 1回きり", run: () => openGuildAdminSubTab("community") },
    { cat: "機能ジャンプ", title: "📆 日程調整投票 (/schedule) 集計ビューア", keywords: "schedule poll 日程 投票", run: () => openGuildAdminSubTab("events") },
    { cat: "機能ジャンプ", title: "⚖️ ルール同意・認証パネル (/verify) ビルダー", keywords: "verify panel 認証 ルール", run: () => openGuildAdminSubTab("events") },
    { cat: "機能ジャンプ", title: "🎭 ロールパネルビルダー", keywords: "rolepanel ロール パネル", run: () => openGuildAdminSubTab("events") },
    { cat: "機能ジャンプ", title: "📌 固定メッセージ (/sticky) ビルダー", keywords: "sticky 固定 メッセージ", run: () => showTab("ai") },
    { cat: "機能ジャンプ", title: "🔎 メンバー横断プロフィール検索", keywords: "member profile user メンバー 検索 プロフィール", run: () => showTab("members") },
    { cat: "機能ジャンプ", title: "📦 サーバー設定エクスポート／インポート", keywords: "guild export import clone 複製 引っ越し JSON", run: () => showTab("guildsettings") },
    { cat: "機能ジャンプ", title: "🏆 ゲーム＆コミュニティ通算アリーナボード", keywords: "arena intro anison bet thanks quiz ogiri アリーナ ランキング 横断", run: () => showTab("games") },
    { cat: "機能ジャンプ", title: "🎭 大喜利 (/ogiri) 殿堂入りギャラリー", keywords: "ogiri hof 大喜利 殿堂入り 名回答", run: () => showTab("games") },
    { cat: "機能ジャンプ", title: "⭐ 名言しきい値・意見箱・名言集", keywords: "quote suggest 名言 意見箱", run: () => openGuildAdminSubTab("community") },
    { cat: "機能ジャンプ", title: "📰 月間ハイライト新聞 (/recap) プレビュー＆発行", keywords: "recap 新聞 ハイライト", run: () => openGuildAdminSubTab("events") },
    { cat: "機能ジャンプ", title: "🚃 電車遅延アラート (/train) 設定", keywords: "train 電車 遅延", run: () => showTab("guildsettings") },
    { cat: "機能ジャンプ", title: "📦 state.json ストレージ容量内訳", keywords: "storage size state.json 容量 肥大化 バックアップ", run: () => showTab("ops") },
  );

  const knownGuilds = typeof getAllKnownGuilds === "function" ? getAllKnownGuilds() : (state.guildadmin?.guilds || []);
  if (globalGuildFilter) {
    items.push({
      cat: "サーバー絞り込み",
      title: "🌐 全サーバー表示に戻す（絞り込み解除）",
      keywords: "guild server all reset filter 全サーバー 解除",
      run: () => setGlobalGuildFilter(""),
    });
  }
  for (const g of knownGuilds) {
    items.push({
      cat: "サーバー絞り込み",
      title: "🏠 「" + g.guildName + "」に全体を絞り込む",
      keywords: "guild server filter " + g.guildName + " " + g.guildId,
      run: () => setGlobalGuildFilter(g.guildId),
    });
    items.push({
      cat: "サーバー",
      title: "🏆 " + g.guildName + " のランキング＆統計を開く",
      keywords: "guild server community " + g.guildName + " " + g.guildId,
      run: () => { selectedGuildId = g.guildId; showTab("community"); refreshAll(); },
    });
  }

  const cmds = state.commands || [];
  for (const c of cmds) {
    items.push({
      cat: "コマンド",
      title: "/" + c.name + " — " + (c.description || "").slice(0, 48),
      keywords: "command slash /" + c.name + " " + (c.description || ""),
      run: () => { cmdQuery = c.name; showTab("commands"); },
    });
  }
  return items;
}

function highlightCpText(text, query) {
  const safe = esc(text);
  const q = String(query || "").trim();
  if (!q) return safe;
  const idx = safe.toLowerCase().indexOf(esc(q).toLowerCase());
  if (idx < 0) return safe;
  const qLen = esc(q).length;
  return safe.slice(0, idx) + '<mark class="cp-mark">' + safe.slice(idx, idx + qLen) + '</mark>' + safe.slice(idx + qLen);
}

function renderCommandPalette() {
  const listEl = document.getElementById("cmd-palette-list");
  const cntEl = document.getElementById("cmd-palette-count");
  if (!listEl) return;
  const q = cpQuery.trim().toLowerCase();
  const all = buildCommandPaletteItems();
  cpFilteredItems = (q
    ? all.filter((it) => (it.title + " " + it.keywords + " " + it.cat).toLowerCase().includes(q))
    : all
  ).slice(0, 32);
  if (cpSelectedIndex >= cpFilteredItems.length) cpSelectedIndex = 0;
  if (cntEl) cntEl.textContent = cpFilteredItems.length + " 件ヒット";
  if (cpFilteredItems.length === 0) {
    listEl.innerHTML = '<div class="muted" style="padding:18px;text-align:center">一致する項目がありません</div>';
    return;
  }
  let lastCat = "";
  const rows = [];
  cpFilteredItems.forEach((it, idx) => {
    if (it.cat !== lastCat) {
      lastCat = it.cat;
      rows.push('<div class="cp-group-hdr">' + esc(it.cat) + '</div>');
    }
    rows.push(
      '<button type="button" class="cp-item' + (idx === cpSelectedIndex ? ' active' : '') + '" onclick="runCommandPaletteItem(' + idx + ')">' +
        '<span>' + highlightCpText(it.title, q) + '</span>' +
        '<span class="cp-cat">' + esc(it.cat) + '</span>' +
      '</button>'
    );
  });
  rows.push('<div class="cp-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> 選択 / <kbd>Enter</kbd> 実行 / <kbd>Esc</kbd> 閉じる</span><span>Spotlight</span></div>');
  listEl.innerHTML = rows.join("");
}

function openCommandPalette() {
  const bd = document.getElementById("cmd-palette-backdrop");
  const inp = document.getElementById("cmd-palette-input");
  if (!bd || !inp) return;
  cpOpen = true;
  cpQuery = "";
  cpSelectedIndex = 0;
  inp.value = "";
  bd.classList.add("open");
  renderCommandPalette();
  setTimeout(() => inp.focus(), 0);
}

function closeCommandPalette() {
  const bd = document.getElementById("cmd-palette-backdrop");
  cpOpen = false;
  if (bd) bd.classList.remove("open");
}

function onCommandPaletteInput(val) {
  cpQuery = val || "";
  cpSelectedIndex = 0;
  renderCommandPalette();
}

function runCommandPaletteItem(index) {
  const item = cpFilteredItems[index];
  closeCommandPalette();
  if (item && typeof item.run === "function") {
    item.run();
  }
}

document.addEventListener("keydown", (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && String(ev.key || "").toLowerCase() === "k") {
    ev.preventDefault();
    if (cpOpen) closeCommandPalette();
    else openCommandPalette();
    return;
  }
  if (ev.key === "Escape") {
    const dlgBd = document.getElementById("app-dialog-backdrop");
    if (dlgBd?.classList.contains("open")) {
      ev.preventDefault();
      resolveAppDialog(null);
      return;
    }
    const lgBd = document.getElementById("leave-guild-backdrop");
    if (lgBd?.classList.contains("open")) {
      ev.preventDefault();
      closeLeaveGuildModal();
      return;
    }
    const stBd = document.getElementById("settings-backdrop");
    if (stBd?.classList.contains("open")) {
      ev.preventDefault();
      closeSettingsModal();
      return;
    }
    const scBd = document.getElementById("shortcuts-backdrop");
    if (scBd?.classList.contains("open")) {
      ev.preventDefault();
      closeShortcutsModal();
      return;
    }
    const udBd = document.getElementById("user-detail-backdrop");
    if (udBd?.classList.contains("open")) {
      ev.preventDefault();
      closeUserDetailModal();
      return;
    }
  }
  const tagName = (ev.target && ev.target.tagName ? String(ev.target.tagName) : "").toUpperCase();
  const typing = tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT" || Boolean(ev.target?.isContentEditable);
  if (!cpOpen && !typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    if (ev.key === "?") {
      ev.preventDefault();
      const scBd = document.getElementById("shortcuts-backdrop");
      if (scBd?.classList.contains("open")) closeShortcutsModal();
      else openShortcutsModal();
      return;
    }
    if (ev.key === "r" || ev.key === "R") {
      ev.preventDefault();
      refreshAll();
      showToast("データを更新しました", "ok");
      return;
    }
    const quickTabs = ["overview", "usage", "logs", "audit", "pets", "community", "games", "monitors", "guildadmin"];
    if (/^[1-9]$/.test(String(ev.key || ""))) {
      const targetTab = quickTabs[Number(ev.key) - 1];
      if (targetTab) {
        ev.preventDefault();
        showTab(targetTab);
        return;
      }
    }
  }
  if (!cpOpen) return;
  if (ev.key === "Escape") {
    ev.preventDefault();
    closeCommandPalette();
  } else if (ev.key === "ArrowDown") {
    ev.preventDefault();
    if (cpFilteredItems.length > 0) {
      cpSelectedIndex = (cpSelectedIndex + 1) % cpFilteredItems.length;
      renderCommandPalette();
    }
  } else if (ev.key === "ArrowUp") {
    ev.preventDefault();
    if (cpFilteredItems.length > 0) {
      cpSelectedIndex = (cpSelectedIndex - 1 + cpFilteredItems.length) % cpFilteredItems.length;
      renderCommandPalette();
    }
  } else if (ev.key === "Enter") {
    ev.preventDefault();
    runCommandPaletteItem(cpSelectedIndex);
  }
});

// --- モバイルドロワー ---
function toggleDrawer() {
  const nav = document.getElementById("sidebar-nav");
  const bd = document.getElementById("drawer-backdrop");
  if (!nav || !bd) return;
  const open = !nav.classList.contains("drawer-open");
  nav.classList.toggle("drawer-open", open);
  bd.classList.toggle("open", open);
}

function closeDrawer() {
  document.getElementById("sidebar-nav")?.classList.remove("drawer-open");
  document.getElementById("drawer-backdrop")?.classList.remove("open");
}

// --- ヘッダー通知ベル (🔔 アラートセンター) ---
let acknowledgedAlertKeys = new Set();

function collectDashboardAlerts() {
  const alerts = [];
  const o = state.overview;
  const u = state.usage;
  const l = state.logs;
  const ops = state.ops;
  const ga = state.guildadmin;

  if (u && u.budgetJpy && typeof u.budgetPercent === "number") {
    if (u.budgetPercent >= 100) {
      alerts.push({
        key: "budget-100-" + u.monthKey,
        level: "critical",
        title: "🚨 月間予算 100% 超過 (" + u.budgetPercent + "%)",
        detail: "今月 ¥" + Number(u.costJpy || 0).toLocaleString() + " / 予算 ¥" + Number(u.budgetJpy).toLocaleString(),
        actionLabel: "使用量を確認",
        run: () => { closeAlertCenter(); showTab("usage"); },
      });
    } else if (u.budgetPercent >= 80) {
      alerts.push({
        key: "budget-80-" + u.monthKey,
        level: "warn",
        title: "⚠️ 月間予算 80% 超過 (" + u.budgetPercent + "%)",
        detail: "今月 ¥" + Number(u.costJpy || 0).toLocaleString() + " / 予算 ¥" + Number(u.budgetJpy).toLocaleString(),
        actionLabel: "使用量を確認",
        run: () => { closeAlertCenter(); showTab("usage"); },
      });
    }
  }

  if (u && u.tokenAlerts && Array.isArray(u.tokenAlerts.triggered)) {
    for (const ta of u.tokenAlerts.triggered) {
      const periodTxt = ta.period === "daily" ? "1日" : "月間";
      const scopeIcon = ta.scope === "guild" ? "🏠" : "👤";
      const isOver = ta.status === "exceeded";
      alerts.push({
        key: "token-alert-" + ta.id + "-" + ta.status,
        level: isOver ? "critical" : "warn",
        title: (isOver ? "🚨 " : "⚠️ ") + scopeIcon + " " + ta.targetName + " の" + periodTxt + "トークン上限 " + (isOver ? "超過" : "80%超") + " (" + ta.usagePercent + "%)",
        detail: Number(ta.currentTokens || 0).toLocaleString() + " / " + Number(ta.maxTokens || 0).toLocaleString() + " tokens",
        actionLabel: "使用量・上限を確認",
        run: () => { closeAlertCenter(); showTab("usage"); },
      });
    }
  }

  const billing = o?.geminiBilling || u?.geminiBilling;
  if (billing && billing.enabled === false) {
    alerts.push({
      key: "gemini-billing-off",
      level: "warn",
      title: "⏸️ Gemini API 課金機能が停止中",
      detail: billing.reason ? "理由: " + billing.reason : "課金防止モードで全 AI 機能が停止されています",
      actionLabel: "使用量・制御へ",
      run: () => { closeAlertCenter(); showTab("usage"); },
    });
  }

  for (const cb of o?.circuitBreakers || []) {
    if (cb.state === "open") {
      alerts.push({
        key: "cb-open-" + cb.key + "-" + cb.consecutiveFailures,
        level: "critical",
        title: "🔴 サーキットブレーカー OPEN: " + cb.key,
        detail: "連続失敗 " + cb.consecutiveFailures + "回 / スキップ " + cb.totalSkipped + "回" + (cb.lastErrorMessage ? " — " + cb.lastErrorMessage.slice(0, 80) : ""),
        actionLabel: "🔁 解除",
        run: () => { closeAlertCenter(); resetBreaker(cb.key); },
      });
    }
  }

  for (const sch of o?.schedulers || []) {
    if (sch.status === "error" || (sch.consecutiveErrors || 0) > 0) {
      alerts.push({
        key: "sch-err-" + sch.name + "-" + (sch.consecutiveErrors || 1),
        level: (sch.consecutiveErrors || 0) >= 3 ? "critical" : "warn",
        title: "⏱️ スケジューラー異常: " + sch.name + " (連続エラー " + (sch.consecutiveErrors || 1) + "回)",
        detail: sch.lastErrorMessage || "定期ジョブ実行中にエラーが発生しました",
        actionLabel: "稼働モニターへ",
        run: () => { closeAlertCenter(); showTab("overview"); },
      });
    }
  }

  const effectiveErrCount = l
    ? (l.errorSummary?.resetAt ? (l.errorSummary.totalErrors || 0) : (l.errorCount || l.errorSummary?.totalErrors || 0))
    : 0;
  if (effectiveErrCount > 0) {
    const cnt = effectiveErrCount;
    alerts.push({
      key: "log-errors-" + cnt,
      level: cnt >= 5 ? "critical" : "warn",
      title: "🔥 ERROR ログを " + cnt + " 件検知",
      detail: "ログビューアでエラー詳細と頻出サマリーを確認してください",
      actionLabel: "ログを見る",
      run: () => { closeAlertCenter(); showTab("logs"); },
    });
  }

  for (const p of o?.permissionChecks || []) {
    if (p.missing && p.missing.length > 0) {
      alerts.push({
        key: "perm-" + p.guildId + "-" + p.missing.join(","),
        level: "warn",
        title: "🔐 権限不足: " + p.guildName,
        detail: "不足権限: " + p.missing.join("・"),
        actionLabel: "概要を確認",
        run: () => { closeAlertCenter(); showTab("overview"); },
      });
    }
  }

  if (ops?.storage && (ops.storage.warningLevel === "high" || ops.storage.warningLevel === "warn")) {
    alerts.push({
      key: "storage-" + ops.storage.warningLevel,
      level: ops.storage.warningLevel === "high" ? "critical" : "warn",
      title: "📦 state.json 容量警告 (" + ops.storage.totalKb + " KB)",
      detail: "ストレージ内訳から肥大化している機能データを確認してください",
      actionLabel: "内訳を見る",
      run: () => { closeAlertCenter(); showTab("ops"); },
    });
  }

  const openSugs = (ga?.suggestions || []).filter((s) => s.status === "open").length;
  if (openSugs > 0) {
    alerts.push({
      key: "open-suggestions-" + openSugs,
      level: "info",
      title: "📮 未対応の意見箱が " + openSugs + " 件あります",
      detail: "サーバー管理タブからステータス更新・管理者コメント返信ができます",
      actionLabel: "意見箱を見る",
      run: () => { closeAlertCenter(); showTab("guildadmin"); },
    });
  }

  const order = { critical: 0, warn: 1, info: 2 };
  alerts.sort((a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9));
  return alerts;
}

let lastAlertList = [];

function updateAlertBell() {
  const badge = document.getElementById("alert-bell-badge");
  if (!badge) return;
  lastAlertList = collectDashboardAlerts();
  if (typeof notifyAlertByPrefs === "function") notifyAlertByPrefs(lastAlertList);
  const unread = lastAlertList.filter((a) => !acknowledgedAlertKeys.has(a.key));
  const important = unread.filter((a) => a.level !== "info");
  const count = important.length > 0 ? important.length : unread.length;
  if (count === 0) {
    badge.textContent = "0";
    badge.className = "bell-badge zero";
  } else {
    badge.textContent = String(count);
    const hasCritical = unread.some((a) => a.level === "critical");
    badge.className = hasCritical ? "bell-badge" : "bell-badge warn";
  }
  const modal = document.getElementById("alert-center-backdrop");
  if (modal && modal.classList.contains("open")) {
    renderAlertCenterList();
  }
}

function renderAlertCenterList() {
  const box = document.getElementById("alert-center-list");
  if (!box) return;
  lastAlertList = collectDashboardAlerts();
  if (typeof notifyAlertByPrefs === "function") notifyAlertByPrefs(lastAlertList);
  if (lastAlertList.length === 0) {
    box.innerHTML = '<div class="muted" style="padding:18px;text-align:center">🎉 現在、要対応のアラートはありません（すべて正常稼働中）</div>';
    return;
  }
  box.innerHTML = lastAlertList.map((a, idx) => {
    const ack = acknowledgedAlertKeys.has(a.key);
    return '<div class="alert-item ' + esc(a.level) + '" style="' + (ack ? 'opacity:0.6' : '') + '">' +
      '<div>' +
        '<div><strong>' + esc(a.title) + '</strong>' + (ack ? ' <span class="badge">確認済</span>' : '') + '</div>' +
        '<div class="muted" style="margin-top:3px">' + esc(a.detail) + '</div>' +
      '</div>' +
      '<button type="button" style="white-space:nowrap" onclick="runAlertCenterAction(' + idx + ')">' + esc(a.actionLabel) + '</button>' +
    '</div>';
  }).join("");
}

function runAlertCenterAction(index) {
  const item = lastAlertList[index];
  if (item) {
    acknowledgedAlertKeys.add(item.key);
    updateAlertBell();
    if (typeof item.run === "function") item.run();
  }
}

function acknowledgeAllAlerts() {
  for (const a of lastAlertList) acknowledgedAlertKeys.add(a.key);
  updateAlertBell();
  renderAlertCenterList();
}

function toggleAlertCenter() {
  const bd = document.getElementById("alert-center-backdrop");
  if (!bd) return;
  if (bd.classList.contains("open")) {
    closeAlertCenter();
  } else {
    renderAlertCenterList();
    bd.classList.add("open");
  }
}

function closeAlertCenter() {
  document.getElementById("alert-center-backdrop")?.classList.remove("open");
}`;
