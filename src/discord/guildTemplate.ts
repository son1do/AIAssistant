import crypto from "node:crypto";
import {
  getAllAutomationRules,
  getAllGuildDisabledCommands,
  getDashboardChatSettingsSnapshot,
  getDashboardModerationSnapshot,
  getGuildKeywordTriggers,
  getGuildQuoteThreshold,
  getGuildRankConfig,
  setGuildAdminGuard,
  setGuildAutoModConfig,
  setGuildCommandsDisabledBulk,
  setGuildQuoteThreshold,
  setGuildRankConfig,
  upsertAutomationRule,
  upsertGuildKeywordTrigger,
} from "../state.js";
import type {
  GuildAutomationRule,
  GuildAutoModConfig,
  GuildKeywordTriggerEntry,
  GuildRankConfig,
} from "../state/types.js";

export type GuildTemplateSectionKey =
  | "adminGuard"
  | "disabledCommands"
  | "autoMod"
  | "quoteThreshold"
  | "rankConfig"
  | "keywordTriggers"
  | "automationRules";

export const ALL_GUILD_TEMPLATE_SECTIONS: GuildTemplateSectionKey[] = [
  "adminGuard",
  "disabledCommands",
  "autoMod",
  "quoteThreshold",
  "rankConfig",
  "keywordTriggers",
  "automationRules",
];

export interface GuildSettingsTemplate {
  version: 1;
  exportedAt: string;
  sourceGuildId: string;
  sourceGuildName?: string;
  sections: {
    adminGuard: boolean;
    disabledCommands: string[];
    autoMod: GuildAutoModConfig | null;
    quoteThreshold: number;
    rankConfig: GuildRankConfig | null;
    keywordTriggers: Array<
      Omit<GuildKeywordTriggerEntry, "id" | "guildId" | "createdAt" | "hitCount">
    >;
    automationRules: Array<
      Omit<GuildAutomationRule, "id" | "guildId" | "createdAt" | "triggerCount" | "lastTriggeredAt">
    >;
  };
}

export interface GuildTemplateImportResult {
  targetGuildId: string;
  appliedSections: GuildTemplateSectionKey[];
  counts: {
    disabledCommands: number;
    keywordTriggers: number;
    automationRules: number;
  };
  commandsChanged: boolean;
}

export function exportGuildSettingsTemplate(
  guildId: string,
  guildName?: string,
): GuildSettingsTemplate {
  const gid = guildId.trim();
  const chatSnap = getDashboardChatSettingsSnapshot();
  const modSnap = getDashboardModerationSnapshot();
  const disabledMap = getAllGuildDisabledCommands();
  const autoMod =
    (modSnap.autoMods as unknown as Record<string, GuildAutoModConfig>)[gid] ??
    null;
  const quoteThreshold = getGuildQuoteThreshold(gid);
  const rankConfig = getGuildRankConfig(gid) ?? null;
  const keywordTriggers = getGuildKeywordTriggers(gid).map(
    ({ id: _id, guildId: _gid, createdAt: _createdAt, hitCount: _hits, ...rest }) =>
      rest,
  );
  const automationRules = getAllAutomationRules()
    .filter((r) => r.guildId === gid)
    .map(
      ({
        id: _id,
        guildId: _guildId,
        createdAt: _createdAt,
        triggerCount: _triggerCount,
        lastTriggeredAt: _lastTriggeredAt,
        ...rest
      }) => rest,
    );

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    sourceGuildId: gid,
    ...(guildName ? { sourceGuildName: guildName } : {}),
    sections: {
      adminGuard: chatSnap.adminGuardGuildIds.includes(gid),
      disabledCommands: [...(disabledMap[gid] ?? [])],
      autoMod: autoMod ? { ...autoMod } : null,
      quoteThreshold,
      rankConfig: rankConfig ? { ...rankConfig } : null,
      keywordTriggers,
      automationRules,
    },
  };
}

export function importGuildSettingsTemplate(
  targetGuildId: string,
  rawTemplate: unknown,
  selectedSections?: GuildTemplateSectionKey[],
): GuildTemplateImportResult {
  const gid = targetGuildId.trim();
  if (!gid) {
    throw new Error("インポート先サーバー ID が指定されていません");
  }
  if (!rawTemplate || typeof rawTemplate !== "object") {
    throw new Error("テンプレート JSON が不正です");
  }
  const tpl = rawTemplate as Partial<GuildSettingsTemplate>;
  if (tpl.version !== 1 || !tpl.sections || typeof tpl.sections !== "object") {
    throw new Error("対応していないテンプレート形式です (version: 1 が必要)");
  }

  const allowed = new Set<GuildTemplateSectionKey>(
    selectedSections && selectedSections.length > 0
      ? selectedSections
      : ALL_GUILD_TEMPLATE_SECTIONS,
  );
  const appliedSections: GuildTemplateSectionKey[] = [];
  let disabledCommandsCount = 0;
  let keywordTriggersCount = 0;
  let automationRulesCount = 0;
  let commandsChanged = false;

  const s = tpl.sections;

  if (allowed.has("adminGuard") && typeof s.adminGuard === "boolean") {
    setGuildAdminGuard(gid, s.adminGuard);
    appliedSections.push("adminGuard");
  }

  if (allowed.has("disabledCommands") && Array.isArray(s.disabledCommands)) {
    const existingDisabled = getAllGuildDisabledCommands()[gid] ?? [];
    if (existingDisabled.length > 0) {
      setGuildCommandsDisabledBulk(gid, existingDisabled, false);
    }
    const clean = s.disabledCommands
      .map((c) => String(c).trim().toLowerCase())
      .filter(Boolean);
    if (clean.length > 0) {
      setGuildCommandsDisabledBulk(gid, clean, true);
    }
    disabledCommandsCount = clean.length;
    commandsChanged = true;
    appliedSections.push("disabledCommands");
  }

  if (allowed.has("autoMod") && s.autoMod && typeof s.autoMod === "object") {
    setGuildAutoModConfig({ ...s.autoMod, guildId: gid });
    appliedSections.push("autoMod");
  }

  if (
    allowed.has("quoteThreshold") &&
    typeof s.quoteThreshold === "number" &&
    Number.isFinite(s.quoteThreshold)
  ) {
    setGuildQuoteThreshold(gid, s.quoteThreshold);
    appliedSections.push("quoteThreshold");
  }

  if (
    allowed.has("rankConfig") &&
    s.rankConfig &&
    typeof s.rankConfig === "object"
  ) {
    setGuildRankConfig({ ...s.rankConfig, guildId: gid });
    appliedSections.push("rankConfig");
  }

  if (allowed.has("keywordTriggers") && Array.isArray(s.keywordTriggers)) {
    for (const item of s.keywordTriggers) {
      if (!item || typeof item !== "object" || !item.keyword) continue;
      upsertGuildKeywordTrigger({
        ...item,
        id: `tpl-${crypto.randomBytes(4).toString("hex")}`,
        guildId: gid,
        hitCount: 0,
        createdAt: Date.now(),
      });
      keywordTriggersCount += 1;
    }
    appliedSections.push("keywordTriggers");
  }

  if (allowed.has("automationRules") && Array.isArray(s.automationRules)) {
    for (const item of s.automationRules) {
      if (!item || typeof item !== "object" || !item.name) continue;
      upsertAutomationRule({
        ...item,
        id: `tpl-${crypto.randomBytes(4).toString("hex")}`,
        guildId: gid,
        createdAt: Date.now(),
        triggerCount: 0,
      });
      automationRulesCount += 1;
    }
    appliedSections.push("automationRules");
  }

  return {
    targetGuildId: gid,
    appliedSections,
    counts: {
      disabledCommands: disabledCommandsCount,
      keywordTriggers: keywordTriggersCount,
      automationRules: automationRulesCount,
    },
    commandsChanged,
  };
}
