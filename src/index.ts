import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Message,
} from "discord.js";
import { config } from "./config.js";
import { askGemini, clearHistory } from "./gemini.js";
import { extractImages, splitMessage } from "./utils.js";

const commands = [
  new SlashCommandBuilder()
    .setName("ask")
    .setDescription("Geminiに質問します")
    .addStringOption((option) =>
      option
        .setName("prompt")
        .setDescription("Geminiへの質問内容")
        .setRequired(true),
    )
    .addAttachmentOption((option) =>
      option
        .setName("image")
        .setDescription("一緒に送る画像（任意）")
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("reset")
    .setDescription("このチャンネル / スレッドの会話履歴をリセットします"),
].map((cmd) => cmd.toJSON());

async function registerSlashCommands(applicationId: string): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);

  if (config.discordGuildId) {
    await rest.put(
      Routes.applicationGuildCommands(applicationId, config.discordGuildId),
      { body: commands },
    );
    console.log(`スラッシュコマンドをギルド (${config.discordGuildId}) に登録しました。`);
  } else {
    await rest.put(Routes.applicationCommands(applicationId), {
      body: commands,
    });
    console.log("スラッシュコマンドをグローバルに登録しました（反映まで数分かかる場合があります）。");
  }
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === "AbortError") {
    return "Gemini API の応答がタイムアウトしました。少し時間を置いてもう一度お試しください。";
  }
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;

  if (status === 503) {
    return "現在 Gemini API が混雑しています。少し時間を置いてもう一度お試しください。";
  }
  if (status === 429) {
    return "API のリクエスト上限に達しました。少し時間を置いてもう一度お試しください。";
  }
  return "エラーが発生しました。しばらくしてからもう一度お試しください。";
}

async function handleSlashCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (interaction.commandName === "reset") {
    const cleared = clearHistory(interaction.channelId);
    await interaction.reply({
      content: cleared
        ? "このチャンネルの会話履歴をリセットしました。"
        : "リセットする会話履歴はありませんでした。",
      ephemeral: true,
    });
    return;
  }

  if (interaction.commandName === "ask") {
    const prompt = interaction.options.getString("prompt", true);
    const imageAttachment = interaction.options.getAttachment("image");

    console.log(`[/ask] 受信: ${interaction.user.tag} -> "${prompt.slice(0, 50)}"`);
    await interaction.deferReply();

    try {
      const images = imageAttachment
        ? await extractImages([imageAttachment])
        : [];
      const answer = await askGemini(interaction.channelId, prompt, images);
      const chunks = splitMessage(answer);

      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(`[/ask] 返信完了 (${answer.length}文字)`);
    } catch (error) {
      console.error("Gemini API error (/ask):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  }
}

async function handleMessage(message: Message, botUserId: string): Promise<void> {
  if (message.author.bot) return;

  const isMentioned = message.mentions.users.has(botUserId);
  let isReplyToBot = false;

  if (message.reference?.messageId) {
    try {
      const referenced = await message.fetchReference();
      isReplyToBot = referenced.author.id === botUserId;
    } catch {
      // 参照メッセージ取得失敗時は無視
    }
  }

  if (!isMentioned && !isReplyToBot) return;

  // Bot宛てのメンション文字列を除去
  const cleanedPrompt = message.content
    .replace(new RegExp(`<@!?${botUserId}>`, "g"), "")
    .trim();

  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping();
  }

  try {
    const images = await extractImages(message.attachments.values());
    const answer = await askGemini(message.channelId, cleanedPrompt, images);
    const chunks = splitMessage(answer);

    await message.reply(chunks[0]);
    for (const chunk of chunks.slice(1)) {
      if ("send" in message.channel) {
        await message.channel.send(chunk);
      }
    }
  } catch (error) {
    console.error("Gemini API error (message):", error);
    await message.reply(formatErrorMessage(error));
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`ログイン完了: ${readyClient.user.tag} (Model: ${config.geminiModel})`);
  try {
    await registerSlashCommands(readyClient.user.id);
  } catch (error) {
    console.error("スラッシュコマンド登録エラー:", error);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  await handleSlashCommand(interaction);
});

client.on(Events.MessageCreate, async (message) => {
  if (!client.user) return;
  await handleMessage(message, client.user.id);
});

client.login(config.discordToken);
