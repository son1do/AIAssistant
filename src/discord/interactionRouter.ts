import type {
  ButtonInteraction,
  ModalSubmitInteraction,
  StringSelectMenuInteraction,
} from "discord.js";
import {
  HELP_SELECT_CUSTOM_ID,
  handleHelpSelectMenu,
} from "../commands/help.js";
import {
  AMBIENT_BUTTON_PREFIX,
  handleAmbientButton,
} from "./ambientManager.js";
import {
  handleMusicButton,
  MUSIC_BUTTON_PREFIX,
} from "./musicManager.js";
import {
  handlePomodoroButton,
  POMODORO_BUTTON_PREFIX,
} from "./pomodoroManager.js";
import {
  handleAnisonButton,
  handleAnisonModal,
  handleAnisonSelectMenu,
} from "./anisonGame.js";
import {
  BET_BUTTON_PREFIX,
  BET_MODAL_PREFIX,
  BET_SELECT_PREFIX,
  handleBetButtonInteraction,
  handleBetModalSubmit,
  handleBetSelectInteraction,
} from "./betManager.js";
import { handleBluffButton, handleBluffModal } from "./bluffGame.js";
import { handleCodenamesButton } from "./codenamesGame.js";
import { GACHA_BUTTON_PREFIX, handleGachaButton } from "./coinManager.js";
import { handleDebateButton } from "./debateGame.js";
import { handleEventButton } from "./eventManager.js";
import { handleInsiderButton } from "./insiderGame.js";
import {
  handleIntroButton,
  handleIntroModal,
  handleIntroSelectMenu,
} from "./introGame.js";
import { handleItoButton, handleItoModal } from "./itoGame.js";
import { handleJustOneButton, handleJustOneModal } from "./justoneGame.js";
import { handleNazoButton } from "./nazoGame.js";
import { handleOgiriButton, handleOgiriModal } from "./ogiriGame.js";
import {
  PET_BUTTON_PREFIX,
  PET_SELECT_PREFIX,
  handlePetButton,
  handlePetSelectMenu,
} from "./petManager.js";
import {
  handleMemorySuggestButton,
  MEMSUG_BUTTON_PREFIX,
} from "./memorySuggest.js";
import {
  handleOnboardingButton,
  handleOnboardingModal,
  handleOnboardingSelect,
  ONBOARD_BUTTON_PREFIX,
  ONBOARD_MODAL_PREFIX,
  ONBOARD_SELECT_PREFIX,
} from "./onboardingManager.js";
import {
  QA_BUTTON_PREFIX,
  QA_MODAL_PREFIX,
  handleQaButton,
  handleQaModal,
} from "./qaManager.js";
import {
  LAUNCHER_MODAL_ASK,
  handleQuickLauncherButton,
  handleQuickLauncherModal,
} from "./quickLauncher.js";
import { handleRankingButton, handleRankingModal } from "./rankingGame.js";
import {
  RECRUIT_BUTTON_PREFIX,
  RECRUIT_MODAL_PREFIX,
  RECRUIT_SELECT_PREFIX,
  handleRecruitButton,
  handleRecruitModal,
  handleRecruitSelectMenu,
} from "./recruitManager.js";
import { handleReplyActionButton } from "./replyActions.js";
import {
  ROLE_PANEL_BUTTON_PREFIX,
  handleRolePanelButton,
} from "./rolePanel.js";
import { handleRpgButton } from "./rpgGame.js";
import {
  ANNOUNCEMENT_CANCEL_BUTTON_PREFIX,
  handleAnnouncementCancelButton,
} from "./scheduledAnnouncements.js";
import { handleScheduleButton } from "./schedulePoll.js";
import { SFX_BUTTON_PREFIX, handleSfxButton } from "./sfxManager.js";
import { STATS_BUTTON_PREFIX, handleStatsButton } from "./statsManager.js";
import {
  SUGGEST_BUTTON_PREFIX,
  SUGGEST_SELECT_PREFIX,
  handleSuggestButton,
  handleSuggestSelectMenu,
} from "./suggestManager.js";
import { handleSurvivalButton, handleSurvivalModal } from "./survivalGame.js";
import { handleSynchroButton, handleSynchroModal } from "./synchroGame.js";
import {
  TICKET_CLOSE_BUTTON_PREFIX,
  TICKET_CREATE_MODAL_ID,
  TICKET_OPEN_BUTTON_ID,
  handleTicketButton,
  handleTicketModal,
} from "./ticketManager.js";
import { handleTuringButton, handleTuringModal } from "./turingGame.js";
import { handleUsageButton } from "./usage.js";
import {
  VERIFY_CHALLENGE_PREFIX,
  VERIFY_GRANT_PREFIX,
  VERIFY_MODAL_PREFIX,
  handleVerifyButton,
  handleVerifyModal,
} from "./verifyPanel.js";
import { handleWordWolfButton } from "./wordwolfGame.js";

export type InteractionHandler<T extends { customId: string }> = (
  interaction: T,
) => Promise<boolean>;

export interface PrefixRouter<T extends { customId: string }> {
  readonly routes: ReadonlyMap<string, InteractionHandler<T>>;
  resolve(customId: string): InteractionHandler<T> | undefined;
  dispatch(interaction: T): Promise<boolean>;
}

/**
 * customId の先頭プレフィックスからハンドラを解決するルーターを生成する。
 * 同一プレフィックスの重複登録を検出し、長いプレフィックスを優先してマッチする。
 */
export function createPrefixRouter<T extends { customId: string }>(
  entries: ReadonlyArray<readonly [string, InteractionHandler<T>]>,
): PrefixRouter<T> {
  const routes = new Map<string, InteractionHandler<T>>();
  for (const [prefix, handler] of entries) {
    if (!prefix) {
      throw new Error("Interaction route prefix must not be empty.");
    }
    if (routes.has(prefix)) {
      throw new Error(`Duplicate interaction route prefix: "${prefix}"`);
    }
    routes.set(prefix, handler);
  }

  // 長いプレフィックスを先に評価することでより具体的なルートを優先する
  const sortedEntries = [...routes.entries()].sort(
    ([a], [b]) => b.length - a.length,
  );

  // 高速パス: "_" / ":" より前の先頭トークンでバケット化
  const buckets = new Map<
    string,
    Array<[string, InteractionHandler<T>]>
  >();
  for (const entry of sortedEntries) {
    const token = extractHeadToken(entry[0]);
    const list = buckets.get(token);
    if (list) {
      list.push(entry);
    } else {
      buckets.set(token, [entry]);
    }
  }

  const resolve = (customId: string): InteractionHandler<T> | undefined => {
    const candidates = buckets.get(extractHeadToken(customId));
    if (candidates) {
      for (const [prefix, handler] of candidates) {
        if (customId.startsWith(prefix)) {
          return handler;
        }
      }
    }
    for (const [prefix, handler] of sortedEntries) {
      if (customId.startsWith(prefix)) {
        return handler;
      }
    }
    return undefined;
  };

  return {
    routes,
    resolve,
    async dispatch(interaction: T): Promise<boolean> {
      const handler = resolve(interaction.customId);
      if (!handler) return false;
      return handler(interaction);
    },
  };
}

function extractHeadToken(value: string): string {
  const idx = value.search(/[_:]/);
  return idx === -1 ? value : value.slice(0, idx);
}

export const buttonRouter = createPrefixRouter<ButtonInteraction>([
  ["rpg_action_", handleRpgButton],
  ["ww_", handleWordWolfButton],
  ["ogiri_", handleOgiriButton],
  ["nazo_", handleNazoButton],
  ["survival_enter_", handleSurvivalButton],
  ["ranking_", handleRankingButton],
  ["turing_", handleTuringButton],
  ["ito_", handleItoButton],
  ["jo_", handleJustOneButton],
  ["synchro_", handleSynchroButton],
  ["bluff_", handleBluffButton],
  ["ins_", handleInsiderButton],
  ["codenames_", handleCodenamesButton],
  ["anison_", handleAnisonButton],
  ["usage_", handleUsageButton],
  ["launcher_", handleQuickLauncherButton],
  ["replyact_", handleReplyActionButton],
  ["debate_", handleDebateButton],
  [ANNOUNCEMENT_CANCEL_BUTTON_PREFIX, handleAnnouncementCancelButton],
  ["sched_", handleScheduleButton],
  ["event_", handleEventButton],
  [ROLE_PANEL_BUTTON_PREFIX, handleRolePanelButton],
  [TICKET_OPEN_BUTTON_ID, handleTicketButton],
  [TICKET_CLOSE_BUTTON_PREFIX, handleTicketButton],
  [VERIFY_GRANT_PREFIX, handleVerifyButton],
  [VERIFY_CHALLENGE_PREFIX, handleVerifyButton],
  [STATS_BUTTON_PREFIX, handleStatsButton],
  [PET_BUTTON_PREFIX, handlePetButton],
  [GACHA_BUTTON_PREFIX, handleGachaButton],
  [BET_BUTTON_PREFIX, handleBetButtonInteraction],
  [SFX_BUTTON_PREFIX, handleSfxButton],
  [AMBIENT_BUTTON_PREFIX, handleAmbientButton],
  [MUSIC_BUTTON_PREFIX, handleMusicButton],
  [POMODORO_BUTTON_PREFIX, handlePomodoroButton],
  [SUGGEST_BUTTON_PREFIX, handleSuggestButton],
  [QA_BUTTON_PREFIX, handleQaButton],
  [RECRUIT_BUTTON_PREFIX, handleRecruitButton],
  [ONBOARD_BUTTON_PREFIX, handleOnboardingButton],
  [MEMSUG_BUTTON_PREFIX, handleMemorySuggestButton],
  ["intro_", handleIntroButton],
]);

export const modalRouter = createPrefixRouter<ModalSubmitInteraction>([
  ["ogiri_modal", handleOgiriModal],
  ["survival_modal_", handleSurvivalModal],
  ["ranking_", handleRankingModal],
  ["turing_modal", handleTuringModal],
  ["ito_clue_modal", handleItoModal],
  ["jo_", handleJustOneModal],
  ["synchro_", handleSynchroModal],
  [LAUNCHER_MODAL_ASK, handleQuickLauncherModal],
  [TICKET_CREATE_MODAL_ID, handleTicketModal],
  [VERIFY_MODAL_PREFIX, handleVerifyModal],
  [QA_MODAL_PREFIX, handleQaModal],
  [RECRUIT_MODAL_PREFIX, handleRecruitModal],
  [ONBOARD_MODAL_PREFIX, handleOnboardingModal],
  [BET_MODAL_PREFIX, handleBetModalSubmit],
  ["intro_modal_", handleIntroModal],
  ["anison_modal_", handleAnisonModal],
  ["bluff_modal", handleBluffModal],
]);

export const selectMenuRouter = createPrefixRouter<StringSelectMenuInteraction>(
  [
    [HELP_SELECT_CUSTOM_ID, handleHelpSelectMenu],
    [PET_SELECT_PREFIX, handlePetSelectMenu],
    [RECRUIT_SELECT_PREFIX, handleRecruitSelectMenu],
    [ONBOARD_SELECT_PREFIX, handleOnboardingSelect],
    [SUGGEST_SELECT_PREFIX, handleSuggestSelectMenu],
    [BET_SELECT_PREFIX, handleBetSelectInteraction],
    ["intro_cfg_", handleIntroSelectMenu],
    ["anison_cfg_", handleAnisonSelectMenu],
  ],
);

export async function dispatchButtonInteraction(
  interaction: ButtonInteraction,
): Promise<boolean> {
  return buttonRouter.dispatch(interaction);
}

export async function dispatchModalInteraction(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  return modalRouter.dispatch(interaction);
}

export async function dispatchSelectMenuInteraction(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  return selectMenuRouter.dispatch(interaction);
}
