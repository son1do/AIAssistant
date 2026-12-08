import { clearCareCooldownsForTest, pruneCareCooldowns } from "./pet/care.js";
import {
  clearMinigameCooldownsForTest,
  pruneMinigameCooldowns,
} from "./pet/minigame.js";

export * from "./pet/adventure.js";
export * from "./pet/care.js";
export * from "./pet/constants.js";
export * from "./pet/embeds.js";
export * from "./pet/interactions.js";
export * from "./pet/minigame.js";

export function clearPetCooldownsForTest(): void {
  clearCareCooldownsForTest();
  clearMinigameCooldownsForTest();
}

export function prunePetCooldowns(now = Date.now()): number {
  return pruneCareCooldowns(now) + pruneMinigameCooldowns(now);
}
