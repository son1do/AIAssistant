/**
 * 管理画面 Web DJ ブース（`renderWebDj.ts`）とギルド別共有 Web DJ ブース（`djSharePage.ts`）で
 * 共通利用するプリセット定義・SVG アイコン・フォーマット関数のクライアント側スクリプト。
 */
export const WEB_DJ_SHARED_CLIENT_SCRIPT = `
const WEB_DJ_SHARED = {
  svg: {
    play: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.8c0-1.1 1.2-1.8 2.2-1.2l10.6 6.7c.9.6.9 1.9 0 2.4L9.7 19.4c-1 .6-2.2-.1-2.2-1.2V4.8z"/></svg>',
    pause: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.5" height="15" rx="1.5"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.5"/></svg>',
    prev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4.5" y="5" width="2.5" height="14" rx="1.2"/><path d="M18.5 5.6c0-1-1.1-1.6-2-1.1l-8.4 5.4c-.8.5-.8 1.7 0 2.2l8.4 5.4c.9.5 2-.1 2-1.1V5.6z"/></svg>',
    skip: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.5 5.6c0-1 1.1-1.6 2-1.1l8.4 5.4c.8.5.8 1.7 0 2.2l-8.4 5.4c-.9.5-2-.1-2-1.1V5.6z"/><rect x="17" y="5" width="2.5" height="14" rx="1.2"/></svg>',
    shuffle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
    loopTrack: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><text x="12" y="15" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">1</text></svg>',
    loopAll: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    fx: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/></svg>',
    eq: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><circle cx="4" cy="12" r="2"/><circle cx="12" cy="10" r="2"/><circle cx="20" cy="14" r="2"/></svg>',
    pitch: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    sleep: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    autoDuck: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"/><path d="M8 7v10"/><path d="M16 7v10"/><path d="M4 10v4"/><path d="M20 10v4"/></svg>',
    norm: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/><path d="M5 14l4-4 4 4 6-6"/></svg>',
    stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>',
  },
  effectNames: {
    normal: "標準",
    nightcore: "Nightcore",
    lofi: "Lo-Fi",
    bass: "重低音",
    vaporwave: "チル",
    hall: "ライブ会場",
    underwater: "水中",
    karaoke: "カラオケ",
    radio: "ラジオ",
  },
  effects: [
    ["normal", "🎵 標準"],
    ["nightcore", "⚡ Nightcore (1.2x)"],
    ["lofi", "🌙 Lo-Fi (0.85x)"],
    ["bass", "🔊 重低音 (Bass)"],
    ["vaporwave", "🌊 チル・リバーブ"],
    ["hall", "🏟️ ライブ会場"],
    ["underwater", "🌌 水中"],
    ["karaoke", "🔇 ボーカルカット"],
    ["radio", "📻 ラジオ / 喫茶店"],
  ],
  hallPresets: [
    ["🎸 ライブハウス", 35, 25, 50],
    ["🏟️ アリーナ (標準)", 60, 60, 60],
    ["🌌 ドーム", 90, 95, 85],
  ],
  eqFreqLabels: ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"],
  eqPresets: [
    ["🔄 フラット", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["🔊 重低音", [7, 8, 6, 2, 0, -1, 0, 1, 2, 2]],
    ["🎤 ボーカル重視", [-3, -2, -1, 1, 3, 5, 5, 3, 1, 0]],
    ["🎸 ロック", [5, 4, 2, -1, -2, 0, 2, 4, 5, 4]],
    ["🎧 ポップス", [2, 3, 2, 0, 1, 2, 3, 4, 3, 2]],
    ["🎹 クラシック", [3, 2, 1, 0, 0, 0, 1, 3, 4, 5]],
    ["🌙 深夜・耳優しめ", [-4, -3, -1, 1, 2, 1, 0, -2, -4, -5]],
    ["📻 会議BGM", [-6, -5, -3, -2, -1, -2, -3, -3, -4, -5]],
  ],
  eqQValues: [
    [0.7, "ワイド (0.7)"],
    [1.4, "標準 (1.4)"],
    [2.8, "シャープ (2.8)"],
    [4.0, "鋭角 (4.0)"],
  ],
  quickMoods: [
    ["☕ 朝カフェ", "朝のカフェに合う爽やかなアコースティック・ボサノバ・J-POP"],
    ["💻 集中作業", "集中作業が捗るインストゥルメンタル・Lo-Fi HipHop・チルビート"],
    ["🌙 深夜チル", "深夜に落ち着いて聴けるエモいチル・R&B・シティポップ"],
    ["🔥 テンション上げ", "一気にテンションが上がるアップテンポなアニソン・ロック・ダンス曲"],
  ],
  aiPresets: [
    "深夜の作業向け Lo-Fi",
    "盛り上がるアニソン",
    "雨の日のカフェジャズ",
    "作業用ボカロ名曲",
    "ドライブ邦ロック",
  ],
  fmtSec: (sec) => {
    const s = Math.max(0, Math.round(sec || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  },
};
`;
