import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`環境変数 ${name} が設定されていません。.env ファイルを確認してください。`);
  }
  return value;
}

const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-4-hydrogen";
const rawFallbackModels =
  process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.8-flash";
const geminiFallbackModels = rawFallbackModels
  .split(",")
  .map((m) => m.trim())
  .filter((m) => m.length > 0 && m !== geminiModel);

const discordGuildIds = (process.env.DISCORD_GUILD_ID ?? "")
  .split(",")
  .map((id) => id.trim())
  .filter((id) => id.length > 0);

const botOwnerId = process.env.BOT_OWNER_ID?.trim() || undefined;
const githubToken = process.env.GITHUB_TOKEN?.trim() || undefined;
const youtubeApiKey = process.env.YOUTUBE_API_KEY?.trim() || undefined;
const enableGuildMembersIntent =
  /^(1|true|yes|on)$/i.test(
    process.env.ENABLE_GUILD_MEMBERS_INTENT?.trim() ?? "",
  );
const rawDashboardPort = Number(process.env.DASHBOARD_PORT?.trim() ?? "");
const dashboardPort =
  Number.isInteger(rawDashboardPort) &&
  rawDashboardPort > 0 &&
  rawDashboardPort <= 65535
    ? rawDashboardPort
    : undefined;
const dashboardHost = process.env.DASHBOARD_HOST?.trim() || "127.0.0.1";
const dashboardToken = process.env.DASHBOARD_TOKEN?.trim() || undefined;
const dashboardPublicUrl =
  process.env.DASHBOARD_PUBLIC_URL?.trim().replace(/\/+$/, "") || undefined;

export const config = {
  discordToken: requireEnv("DISCORD_TOKEN"),
  geminiApiKey: requireEnv("GEMINI_API_KEY"),
  geminiModel,
  geminiFallbackModels,
  systemInstruction:
    process.env.SYSTEM_INSTRUCTION?.trim() ||
    "あなたは親切で簡潔に回答するDiscord上のAIアシスタントです。日本語で分かりやすく答えてください。",
  discordGuildIds,
  botOwnerId,
  githubToken,
  youtubeApiKey,
  enableGuildMembersIntent,
  dashboardPort,
  dashboardHost,
  dashboardToken,
  dashboardPublicUrl,
  maxHistoryMessages: 20,
} as const;
