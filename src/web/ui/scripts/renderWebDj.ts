export const DASHBOARD_SCRIPT_RENDER_WEB_DJ = `function renderVcMixerSection(vcMixerData, mg) {
  if (!mg) {
    return '<div class="card"><h2>🎙️ VC・オーディオ Web ミキサー＆リモコン</h2><div class="muted">管理対象のサーバーがまだありません。</div></div>';
  }
  const gidEsc = esc(mg.guildId);
  const isConnected = Boolean(mg.ttsSession);
  const amb = mg.ambient;
  const ambVol = amb ? amb.volumePct : 18;
  const pomo = mg.pomodoro;
  const sfxMap = {};
  (vcMixerData.sfxPresets || []).forEach((p) => { sfxMap[p.id] = p; });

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
        (isConnected ? '<button type="button" class="' + (mg.ttsSession.ttsEnabled ? 'active' : '') + '" onclick="vcMixerControl(\\'' + gidEsc + '\\',\\'toggle_tts\\')">' + (mg.ttsSession.ttsEnabled ? '🗣️ 自動読み上げ: ON' : '🔇 自動読み上げ: OFF') + '</button><button type="button" onclick="vcMixerControl(\\'' + gidEsc + '\\',\\'skip\\')">⏭️ 再生スキップ</button>' : '') +
      '</div>' +
    '</div>' +
    (!isConnected ? '<div class="muted" style="margin-bottom:10px">※ 効果音・環境音・読み上げの遠隔再生は、上の Web DJ ブースから Bot を VC に接続すると有効になります。</div>' : '') +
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
  '</div>' +
  renderVcMixerSection(vcMixerData, mg);
}
`;
