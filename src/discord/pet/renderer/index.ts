import type {
  GuildPetAccessory,
  GuildPetBuddy,
  GuildPetColorVariant,
  GuildPetDecor,
  GuildPetRoomTheme,
  GuildPetState,
} from "../../../state/types.js";
import { encodeAnimatedGif, type GifFrameInput } from "../../gifEncoder.js";
import {
  encodePng,
  GIF_SCALE,
  isPetSleepingTime,
  LOGICAL_H,
  LOGICAL_W,
  PET_GIF_HEIGHT,
  PET_GIF_WIDTH,
  PET_IMAGE_HEIGHT,
  PET_IMAGE_WIDTH,
  type PetEffectKind,
  type PetMood,
  type PetTimeOfDay,
  PixelCanvas,
  resolveEffectiveSeason,
  resolvePetMood,
  resolvePetTimeOfDay,
  resolveStageFromLevel,
  type RGBA,
  SCALE,
} from "./canvas.js";
import {
  drawBuddy,
  drawCardFrame,
  drawEvolutionRouteAura,
  drawPetAccessory,
  drawPetAccessoryBehind,
  drawRoomAmbientAnimations,
  drawRoomBackground,
  drawRoomDecor,
  drawSeasonOverlay,
  drawSickOverlay,
  drawSleepZzz,
  drawSpeechBubble,
  drawStatusEffects,
  drawVisitingAlumni,
  drawWeatherEventOverlay,
  resolvePetSpeechBubbleText,
} from "./scene.js";
import {
  BABY_SPRITES,
  CUSTOM_COLOR_PALETTES,
  EGG_SPRITE,
  MASTER_SPRITES,
  SHINY_COLORS,
  SPECIES_COLORS,
  YOUNG_SPRITES,
} from "./sprites.js";

export {
  isPetSleepingTime,
  PET_GIF_HEIGHT,
  PET_GIF_WIDTH,
  PET_IMAGE_HEIGHT,
  PET_IMAGE_WIDTH,
  type PetEffectKind,
  type PetMood,
  type PetTimeOfDay,
  resolveEffectiveSeason,
  resolvePetMood,
  resolvePetSpeechBubbleText,
  resolvePetTimeOfDay,
};

function renderPetFrameCanvas(
  pet: GuildPetState,
  effect: PetEffectKind,
  now: Date,
  frame: number,
): PixelCanvas {
  const canvas = new PixelCanvas(LOGICAL_W, LOGICAL_H);
  const stage = resolveStageFromLevel(pet.level);
  const mood = resolvePetMood(pet);
  const timeOfDay = resolvePetTimeOfDay(now);
  const theme: GuildPetRoomTheme = pet.roomTheme ?? "default";
  const accessory: GuildPetAccessory = pet.accessory ?? "none";
  const decor: GuildPetDecor = pet.decor ?? "none";
  const buddy: GuildPetBuddy = pet.buddy ?? "none";
  const effectiveSeason = resolveEffectiveSeason(pet.season, now);
  const isShiny = Boolean(pet.isShiny);
  const isSleeping = stage >= 1 && isPetSleepingTime(now) && !effect;

  drawRoomBackground(
    canvas,
    theme,
    timeOfDay,
    mood,
    stage,
    pet.cleanliness,
    pet.hunger,
  );
  drawRoomDecor(canvas, decor);
  drawRoomAmbientAnimations(canvas, theme, decor, isSleeping, frame);

  const jumpOffsets = [0, -5, -7, -2];
  const idleOffsets = [0, -1, 0, -1];
  const yOffset = isSleeping
    ? 0
    : effect === "play"
      ? jumpOffsets[frame % 4]
      : idleOffsets[frame % 4];

  if (isSleeping) {
    canvas.fillRect(42, 54, 44, 10, [132, 166, 232, 255]);
    canvas.fillRect(44, 52, 12, 5, [255, 252, 244, 255]);
  } else if (yOffset <= -4) {
    canvas.fillRect(54, 60, 20, 3, [120, 100, 96, 95]);
  } else {
    canvas.fillRect(48, 59, 32, 4, [120, 100, 96, 110]);
  }

  if (stage === 3 && pet.evolutionRoute) {
    drawEvolutionRouteAura(canvas, pet.evolutionRoute, frame);
  }

  const colorVariant: GuildPetColorVariant = pet.colorVariant ?? "default";
  const colors =
    colorVariant !== "default"
      ? CUSTOM_COLOR_PALETTES[colorVariant]
      : isShiny
        ? (SHINY_COLORS[pet.species] ?? SHINY_COLORS.cat)
        : (SPECIES_COLORS[pet.species] ?? SPECIES_COLORS.cat);

  const eyeColor: RGBA =
    mood === "sulky"
      ? [164, 48, 48, 255]
      : mood === "ecstatic"
        ? [44, 34, 46, 255]
        : colors.dark;

  const palette: Record<string, RGBA> = {
    k: colors.dark,
    M: colors.main,
    S: colors.sub,
    A: colors.accent,
    C:
      mood === "ecstatic" || effect === "feed" || effect === "play"
        ? colors.cheek
        : colors.main,
    G: [255, 214, 64, 255],
    "1": eyeColor,
    "2": eyeColor,
  };

  let sprite: string[];
  if (stage === 0) {
    sprite = EGG_SPRITE;
  } else if (stage === 1) {
    sprite = BABY_SPRITES[pet.species] ?? BABY_SPRITES.cat;
  } else if (stage === 2) {
    sprite = YOUNG_SPRITES[pet.species] ?? YOUNG_SPRITES.cat;
  } else {
    sprite = MASTER_SPRITES[pet.species] ?? MASTER_SPRITES.cat;
  }

  const petX = 48;
  const petY = (isSleeping ? 30 : 28) + yOffset;

  if (stage >= 1) {
    drawPetAccessoryBehind(canvas, accessory, petX, petY);
  }

  canvas.drawSprite(petX, petY, sprite, palette, 2);

  if (stage >= 1) {
    const isBlinking = !isSleeping && frame === 2 && mood !== "sulky";
    if (isSleeping) {
      canvas.fillRect(petX + 8, petY + 12, 16, 4, colors.main);
      canvas.fillRect(petX + 9, petY + 15, 4, 1, colors.dark);
      canvas.fillRect(petX + 19, petY + 15, 4, 1, colors.dark);
      canvas.fillRect(44, 56, 40, 8, [164, 194, 248, 255]);
      canvas.fillRect(44, 56, 40, 2, [255, 255, 255, 255]);
      drawSleepZzz(canvas, frame);
    } else if (isBlinking) {
      // まばたき
      canvas.fillRect(petX + 8, petY + 12, 16, 4, colors.main);
      canvas.fillRect(petX + 9, petY + 15, 4, 1, colors.dark);
      canvas.fillRect(petX + 19, petY + 15, 4, 1, colors.dark);
    } else if (mood === "ecstatic") {
      canvas.fillRect(petX + 10, petY + 14, 2, 2, [255, 255, 255, 255]);
      canvas.fillRect(petX + 20, petY + 14, 2, 2, [255, 255, 255, 255]);
    } else if (mood === "sulky") {
      canvas.fillRect(petX + 8, petY + 12, 16, 2, colors.main);
    }
    drawPetAccessory(canvas, accessory, petX, petY);
    if (pet.isSick) {
      drawSickOverlay(canvas, petX, petY, frame);
    }
  }

  drawBuddy(canvas, buddy, frame);
  drawVisitingAlumni(canvas, pet.visitingAlumni, frame);
  drawWeatherEventOverlay(canvas, pet.weatherCondition, petX, petY, stage, frame);
  drawSeasonOverlay(canvas, effectiveSeason, frame);
  drawStatusEffects(canvas, mood, isShiny, effect, frame);
  const bubbleText = resolvePetSpeechBubbleText(pet, mood, effect, isSleeping);
  drawSpeechBubble(canvas, bubbleText, frame);
  drawCardFrame(canvas, pet.frame ?? "none", frame);

  return canvas;
}

export function renderPetCardPng(
  pet: GuildPetState,
  effect?: PetEffectKind,
  now: Date = new Date(),
): Buffer {
  return renderPetFrameCanvas(pet, effect, now, 0).toUpscaledPng(SCALE);
}

export function renderPetCardGif(
  pet: GuildPetState,
  effect?: PetEffectKind,
  now: Date = new Date(),
): Buffer {
  const frames: GifFrameInput[] = [];
  const delayCs = effect === "play" ? 22 : 34;
  for (let f = 0; f < 4; f++) {
    const canvas = renderPetFrameCanvas(pet, effect, now, f);
    frames.push({
      rgba: canvas.toUpscaledRgba(GIF_SCALE),
      delayCs,
    });
  }
  return encodeAnimatedGif(PET_GIF_WIDTH, PET_GIF_HEIGHT, frames);
}

