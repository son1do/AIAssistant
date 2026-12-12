export const DASHBOARD_SCRIPT_RENDER_SMART_HOME = `
async function refreshSmartHome() {
  const qs = globalGuildFilter ? "?guildId=" + encodeURIComponent(globalGuildFilter) : "";
  try {
    state.smarthome = await api("/api/smarthome" + qs);
    if (activeTab === "smarthome") render();
  } catch (err) {
    showToast("スマートホーム取得エラー: " + (err instanceof Error ? err.message : String(err)), "error");
  }
}

async function saveWolDeviceForm() {
  const guildId = document.getElementById("sh-wol-guild")?.value?.trim() || globalGuildFilter || "";
  const name = document.getElementById("sh-wol-name")?.value?.trim() || "";
  const macAddress = document.getElementById("sh-wol-mac")?.value?.trim() || "";
  const broadcastIp = document.getElementById("sh-wol-ip")?.value?.trim() || "255.255.255.255";
  const port = Number(document.getElementById("sh-wol-port")?.value || "9");
  if (!name || !macAddress) {
    alert("PC 名と MAC アドレスを入力してください。");
    return;
  }
  try {
    await api("/api/smarthome/wol", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, name, macAddress, broadcastIp, port }),
    });
    showToast("⚡ WOL 対象 PC「" + name + "」を登録しました", "ok");
    await refreshSmartHome();
  } catch (err) {
    alert("PC 登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function triggerWolDevice(id, name) {
  try {
    const res = await api("/api/smarthome/wol/" + encodeURIComponent(id) + "/wake", {
      method: "POST",
    });
    showToast("⚡ 「" + name + "」へ WOL パケット送信完了 (" + (res?.broadcastIp || "") + ":" + (res?.port || 9) + ")", "ok");
    await refreshSmartHome();
  } catch (err) {
    alert("WOL 送信エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function deleteWolDevice(id, name) {
  const ok = await showConfirmDialog("PC「" + name + "」を WOL リストから削除しますか？", {
    title: "🗑️ WOL PC の削除",
    okLabel: "削除する",
  });
  if (!ok) return;
  try {
    await api("/api/smarthome/wol/" + encodeURIComponent(id), { method: "DELETE" });
    showToast("🗑️ 削除しました", "ok");
    await refreshSmartHome();
  } catch (err) {
    alert("削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function saveSmartHomeActionForm() {
  const guildId = document.getElementById("sh-act-guild")?.value?.trim() || globalGuildFilter || "";
  const emoji = document.getElementById("sh-act-emoji")?.value?.trim() || "🏠";
  const name = document.getElementById("sh-act-name")?.value?.trim() || "";
  const method = document.getElementById("sh-act-method")?.value || "POST";
  const url = document.getElementById("sh-act-url")?.value?.trim() || "";
  const headersJson = document.getElementById("sh-act-headers")?.value?.trim() || "";
  const bodyJson = document.getElementById("sh-act-body")?.value?.trim() || "";
  if (!name || !url) {
    alert("アクション名と Webhook URL を入力してください。");
    return;
  }
  try {
    await api("/api/smarthome/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guildId, emoji, name, method, url, headersJson, bodyJson }),
    });
    showToast("🏠 スマートホームアクション「" + name + "」を登録しました", "ok");
    await refreshSmartHome();
  } catch (err) {
    alert("アクション登録エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

async function runSmartHomeAction(id, name) {
  try {
    const res = await api("/api/smarthome/actions/" + encodeURIComponent(id) + "/run", {
      method: "POST",
    });
    showToast("✅ 「" + name + "」を実行しました (" + (res?.message || "OK") + ")", "ok");
    await refreshSmartHome();
  } catch (err) {
    alert("Webhook 実行エラー: " + (err instanceof Error ? err.message : String(err)));
    await refreshSmartHome();
  }
}

async function deleteSmartHomeAction(id, name) {
  const ok = await showConfirmDialog("アクション「" + name + "」を削除しますか？", {
    title: "🗑️ アクション削除",
    okLabel: "削除する",
  });
  if (!ok) return;
  try {
    await api("/api/smarthome/actions/" + encodeURIComponent(id), { method: "DELETE" });
    showToast("🗑️ 削除しました", "ok");
    await refreshSmartHome();
  } catch (err) {
    alert("削除エラー: " + (err instanceof Error ? err.message : String(err)));
  }
}

function renderSmartHome() {
  const sh = state.smarthome || { wolDevices: [], actions: [], guilds: [] };
  const devices = Array.isArray(sh.wolDevices) ? sh.wolDevices : [];
  const actions = Array.isArray(sh.actions) ? sh.actions : [];
  const guilds = Array.isArray(sh.guilds) ? sh.guilds : [];
  const guildOpts =
    '<option value="">🌐 全サーバー共通</option>' +
    guilds.map((g) => '<option value="' + esc(g.guildId) + '"' + (g.guildId === globalGuildFilter ? " selected" : "") + '>' + esc(g.guildName) + '</option>').join("");

  const wolRows = devices.length === 0
    ? '<tr><td colspan="5" class="muted">登録済みの PC はまだありません（下のフォームから MAC アドレスを登録するとワンクリック＆/smarthome wake で起動できます）</td></tr>'
    : devices.map((d) => {
        const safeId = esc(d.id).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
        const safeName = esc(d.name).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
        const lastStr = d.lastTriggeredAt ? new Date(d.lastTriggeredAt).toLocaleString("ja-JP") : "-";
        return '<tr>' +
          '<td><strong>⚡ ' + esc(d.name) + '</strong><div class="muted" style="font-size:0.74rem">' + esc(d.guildName || "共通") + '</div></td>' +
          '<td><code>' + esc(d.macAddress) + '</code></td>' +
          '<td class="muted"><code>' + esc(d.broadcastIp) + ':' + d.port + '</code></td>' +
          '<td class="muted" style="font-size:0.78rem">' + esc(lastStr) + '</td>' +
          '<td class="row" style="gap:6px">' +
            '<button type="button" class="primary" onclick="triggerWolDevice(\\'' + safeId + '\\',\\'' + safeName + '\\')">⚡ 電源 ON</button>' +
            '<button type="button" class="danger" onclick="deleteWolDevice(\\'' + safeId + '\\',\\'' + safeName + '\\')">削除</button>' +
          '</td>' +
        '</tr>';
      }).join("");

  const actionRows = actions.length === 0
    ? '<tr><td colspan="5" class="muted">登録済みのスマートホーム Webhook はまだありません（SwitchBot・Home Assistant・IFTTT 等の URL を登録できます）</td></tr>'
    : actions.map((a) => {
        const safeId = esc(a.id).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
        const safeName = esc(a.name).replace(/\\\\/g, "\\\\\\\\").replace(/\\'/g, "\\\\\\'");
        const lastStr = a.lastTriggeredAt ? new Date(a.lastTriggeredAt).toLocaleString("ja-JP") : "-";
        return '<tr>' +
          '<td><strong>' + esc(a.emoji || "🏠") + ' ' + esc(a.name) + '</strong><div class="muted" style="font-size:0.74rem">' + esc(a.guildName || "共通") + '</div></td>' +
          '<td><span class="badge">' + esc(a.method) + '</span> <code style="font-size:0.75rem">' + esc(a.url.slice(0, 48)) + (a.url.length > 48 ? "…" : "") + '</code></td>' +
          '<td class="muted" style="font-size:0.78rem">' + esc(a.lastStatus || "-") + '</td>' +
          '<td class="muted" style="font-size:0.78rem">' + esc(lastStr) + '</td>' +
          '<td class="row" style="gap:6px">' +
            '<button type="button" class="primary" onclick="runSmartHomeAction(\\'' + safeId + '\\',\\'' + safeName + '\\')">▶️ 実行</button>' +
            '<button type="button" class="danger" onclick="deleteSmartHomeAction(\\'' + safeId + '\\',\\'' + safeName + '\\')">削除</button>' +
          '</td>' +
        '</tr>';
      }).join("");

  return (
    '<div class="card">' +
      '<h2>⚡ 自宅 PC Wake-on-LAN（電源 ON リモコン）</h2>' +
      '<div class="muted" style="font-size:0.8rem;margin-bottom:10px">Bot が稼働している自宅 LAN 内の PC へ UDP マジックパケットを送信します。Discord の <code>/smarthome wake</code>（管理者専用）からも起動できます。</div>' +
      '<table><thead><tr><th>PC 名</th><th>MAC アドレス</th><th>送信先</th><th>最終起動</th><th>操作</th></tr></thead><tbody>' + wolRows + '</tbody></table>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<div style="font-size:0.84rem;font-weight:700;margin-bottom:6px">➕ WOL 対象 PC を追加</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
          '<select id="sh-wol-guild" style="min-width:150px">' + guildOpts + '</select>' +
          '<input id="sh-wol-name" placeholder="PC名 (例: メインPC)" style="min-width:150px" />' +
          '<input id="sh-wol-mac" placeholder="MAC (例: AA:BB:CC:DD:EE:FF)" style="min-width:190px;font-family:monospace" />' +
          '<input id="sh-wol-ip" value="255.255.255.255" placeholder="ブロードキャストIP (例: 192.168.11.255)" style="min-width:170px;font-family:monospace" />' +
          '<input id="sh-wol-port" type="number" min="1" max="65535" value="9" style="width:76px" title="UDP ポート (通常 9)" />' +
          '<button type="button" class="primary" onclick="saveWolDeviceForm()">💾 登録</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card">' +
      '<h2>🏠 スマートホーム Webhook 連携（SwitchBot / Home Assistant / IFTTT）</h2>' +
      '<div class="muted" style="font-size:0.8rem;margin-bottom:10px">照明・エアコン・シーン実行などの Webhook を登録し、ブラウザまたは Discord の <code>/smarthome run</code>（管理者専用）から 1 タップ実行できます。</div>' +
      '<table><thead><tr><th>アクション</th><th>エンドポイント</th><th>前回結果</th><th>最終実行</th><th>操作</th></tr></thead><tbody>' + actionRows + '</tbody></table>' +
      '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">' +
        '<div style="font-size:0.84rem;font-weight:700;margin-bottom:6px">➕ スマートホームアクションを追加</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
          '<select id="sh-act-guild" style="min-width:150px">' + guildOpts + '</select>' +
          '<input id="sh-act-emoji" value="💡" style="width:52px;text-align:center" title="アイコン絵文字" />' +
          '<input id="sh-act-name" placeholder="アクション名 (例: リビング照明 ON)" style="min-width:180px;flex:1" />' +
          '<select id="sh-act-method" style="width:86px"><option value="POST" selected>POST</option><option value="GET">GET</option></select>' +
        '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
          '<input id="sh-act-url" placeholder="Webhook URL (https://... または http://192.168.x.x/...)" style="flex:1;min-width:260px;font-family:monospace" />' +
          '<button type="button" class="primary" onclick="saveSmartHomeActionForm()">💾 登録</button>' +
        '</div>' +
        '<div class="grid-2" style="gap:8px">' +
          '<textarea id="sh-act-headers" rows="2" placeholder="任意ヘッダ JSON (例: {&quot;Authorization&quot;:&quot;Bearer TOKEN&quot;})" style="width:100%;font-family:monospace;font-size:0.78rem"></textarea>' +
          '<textarea id="sh-act-body" rows="2" placeholder="任意 JSON ボディ (例: {&quot;command&quot;:&quot;turnOn&quot;})" style="width:100%;font-family:monospace;font-size:0.78rem"></textarea>' +
        '</div>' +
      '</div>' +
    '</div>'
  );
}
`;
