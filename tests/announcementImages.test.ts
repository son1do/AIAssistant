import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { parseAnnounceTimeInput } from "../src/commands/announce.js";
import {
  buildAnnouncementPayload,
  cleanupAnnouncementAttachments,
  resolveAnnouncementAttachmentPath,
  resolveAnnouncementTargetChannels,
  saveAnnouncementUploadedFile,
  saveAnnouncementUploadedImage,
} from "../src/discord/scheduledAnnouncements.js";

// 最小の有効 PNG (1x1 transparent)
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("scheduledAnnouncements: 画像保存・ペイロード生成(通常/Embed/V2)・パストラバーサル拒否・自動掃除", () => {
  const saved = saveAnnouncementUploadedImage({
    fileName: "告知 バナー!.png",
    mimeType: "image/png",
    dataBase64: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
  });

  try {
    assert.ok(saved.id.length >= 8);
    assert.equal(saved.mimeType, "image/png");
    assert.ok(saved.fileName.endsWith(".png"));
    assert.ok(saved.sizeBytes > 0);

    const abs = resolveAnnouncementAttachmentPath(saved.storedName);
    assert.ok(abs && fs.existsSync(abs));

    // パストラバーサル・不正ファイル名は拒否
    assert.equal(resolveAnnouncementAttachmentPath("../secret.png"), null);
    assert.equal(resolveAnnouncementAttachmentPath("evil.exe"), null);

    // 不正形式はエラー
    assert.throws(() =>
      saveAnnouncementUploadedImage({
        fileName: "bad.txt",
        mimeType: "text/plain",
        dataBase64: Buffer.from("hello world").toString("base64"),
      }),
    );

    // 通常モード（本文なし・画像のみでも送信可能）
    const plainPayload = buildAnnouncementPayload({ attachments: [saved] });
    assert.equal(plainPayload.files?.length, 1);
    assert.equal(plainPayload.content, undefined);

    // Embed モード（imageUrl 未指定なら 1 枚目を attachment:// で埋め込む）
    const embedPayload = buildAnnouncementPayload({
      embed: { mode: "embed", title: "告知" },
      attachments: [saved],
    });
    assert.equal(embedPayload.files?.length, 1);
    assert.equal(embedPayload.embeds?.length, 1);
    assert.ok(
      embedPayload.embeds?.[0]?.toJSON().image?.url?.startsWith("attachment://"),
    );

    // Components V2 モード（MediaGallery + files）
    const v2Payload = buildAnnouncementPayload({
      embed: { mode: "v2", title: "V2告知" },
      attachments: [saved],
    });
    assert.equal(v2Payload.files?.length, 1);
    assert.equal(v2Payload.components?.length, 1);
  } finally {
    cleanupAnnouncementAttachments([saved]);
  }

  const absAfter = resolveAnnouncementAttachmentPath(saved.storedName);
  assert.ok(absAfter && !fs.existsSync(absAfter));
});

test("scheduledAnnouncements: PDF・音声等の任意ファイル(25MB上限)を保存・添付でき、危険拡張子は拒否する", () => {
  const pdfSaved = saveAnnouncementUploadedFile({
    fileName: "告知資料.pdf",
    mimeType: "application/pdf",
    dataBase64: Buffer.from("%PDF-1.4 dummy content").toString("base64"),
  });
  try {
    assert.equal(pdfSaved.mimeType, "application/pdf");
    assert.ok(pdfSaved.storedName.endsWith(".pdf"));
    const payload = buildAnnouncementPayload({
      embed: { mode: "embed", title: "資料配布" },
      attachments: [pdfSaved],
    });
    assert.equal(payload.files?.length, 1);
    // 非画像ファイルは Embed の setImage に入れず files 添付のみ
    assert.equal(payload.embeds?.[0]?.toJSON().image, undefined);
  } finally {
    cleanupAnnouncementAttachments([pdfSaved]);
  }

  assert.throws(() =>
    saveAnnouncementUploadedFile({
      fileName: "malware.exe",
      mimeType: "application/octet-stream",
      dataBase64: Buffer.from("MZ").toString("base64"),
    }),
  );
});

test("scheduledAnnouncements: マルチ配信チャンネル解決は重複排除＆最大10件制限する", () => {
  const chs = resolveAnnouncementTargetChannels("ch-1", [
    "ch-1",
    "ch-2",
    "ch-3",
    "ch-2",
    "ch-4",
    "ch-5",
    "ch-6",
    "ch-7",
    "ch-8",
    "ch-9",
    "ch-10",
    "ch-11",
  ]);
  assert.equal(chs.length, 10);
  assert.deepEqual(chs.slice(0, 3), ["ch-1", "ch-2", "ch-3"]);
});

test("announce command: 相対時刻 (+30m/+2h/+1d) と JST 絶対時刻をパースできる", () => {
  const base = Date.parse("2026-12-23T06:00:00Z");
  assert.equal(parseAnnounceTimeInput("+30m", base), base + 30 * 60_000);
  assert.equal(parseAnnounceTimeInput("+2h", base), base + 2 * 3_600_000);
  assert.equal(parseAnnounceTimeInput("+1d", base), base + 86_400_000);
  assert.equal(
    parseAnnounceTimeInput("2026-12-25 21:00", base),
    Date.parse("2026-12-25T21:00:00+09:00"),
  );
  assert.equal(parseAnnounceTimeInput("invalid-date", base), null);
});
