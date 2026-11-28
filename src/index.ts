import {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  ThreadAutoArchiveDuration,
  type ChatInputCommandInteraction,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { config } from "./config.js";
import {
  THINKING_LEVEL_LABELS,
  askGeminiStream,
  clearHistory,
  getChannelPersona,
  getChannelThinkingLevelKey,
  setChannelCustomPersona,
  setChannelPersonaPreset,
  setChannelThinkingLevel,
  summarizeConversationStream,
  translateText,
  type ThinkingLevelKey,
} from "./gemini.js";
import { extractAttachments, splitMessage } from "./utils.js";

const FLAG_LANGUAGES: Record<string, string> = {
  "🇯🇵": "日本語",
  "🇺🇸": "英語",
  "🇬🇧": "英語",
  "🇰🇷": "韓国語",
  "🇨🇳": "中国語（簡体字）",
  "🇹🇼": "中国語（繁体字）",
  "🇫🇷": "フランス語",
  "🇩🇪": "ドイツ語",
  "🇪🇸": "スペイン語",
  "🇮🇹": "イタリア語",
  "🇵🇹": "ポルトガル語",
  "🇧🇷": "ポルトガル語",
  "🇷🇺": "ロシア語",
};

// 同じメッセージ・同じ言語への重複翻訳を防ぐためのキャッシュ
const translatedCache = new Set<string>();
const MAX_TRANSLATED_CACHE = 500;

// /thread で作成したメンション不要チャット用スレッドID
const activeChatThreads = new Set<string>();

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
        .setName("file")
        .setDescription("一緒に送るファイル（画像 / PDF / テキスト / コード、任意）")
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("summarize")
    .setDescription("このチャンネルの直近の会話を要約します")
    .addIntegerOption((option) =>
      option
        .setName("count")
        .setDescription("読み込む直近メッセージ数（5〜100、デフォルト50）")
        .setMinValue(5)
        .setMaxValue(100)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("focus")
        .setDescription("特に注目したい話題や観点（任意）")
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("persona")
    .setDescription("このチャンネルでのBotのキャラ・役割を切り替えます（未指定で現在の設定を表示）")
    .addStringOption((option) =>
      option
        .setName("preset")
        .setDescription("プリセットから選ぶ")
        .addChoices(
          { name: "標準アシスタント", value: "default" },
          { name: "コードレビュアー", value: "reviewer" },
          { name: "英語の先生", value: "english" },
          { name: "関西弁の友達", value: "kansai" },
          { name: "やさしい先生", value: "teacher" },
          { name: "厳しめフィードバック", value: "strict" },
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("custom")
        .setDescription("自由入力でキャラや口調を設定（指定するとpresetより優先）")
        .setMaxLength(1000)
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("thinking")
    .setDescription("このチャンネルでの思考レベルを切り替えます（未指定で現在の設定を表示）")
    .addStringOption((option) =>
      option
        .setName("level")
        .setDescription("思考レベルを選択")
        .addChoices(
          { name: "Low（速さ重視・サクサク回答）", value: "low" },
          { name: "Medium（バランス重視）", value: "medium" },
          { name: "High（精度重視・じっくり思考）", value: "high" },
        )
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("thread")
    .setDescription("メンション不要で連続会話できる専用スレッドを作成します")
    .addStringOption((option) =>
      option
        .setName("title")
        .setDescription("スレッドのタイトル（任意）")
        .setMaxLength(90)
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("prompt")
        .setDescription("最初の質問内容（任意・入力するとスレッド作成後すぐ回答します）")
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("reset")
    .setDescription("このチャンネル / スレッドの会話履歴をリセットします"),
].map((cmd) => cmd.toJSON());

async function registerSlashCommands(applicationId: string): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);

  if (config.discordGuildId) {
    // 以前グローバル登録された古いコマンドが残っていると重複するためクリア
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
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

const STREAM_UPDATE_INTERVAL_MS = 1000;
const STREAM_PREVIEW_LIMIT = 1980;

function formatStreamPreview(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "考え中… ▍";
  if (trimmed.length <= STREAM_PREVIEW_LIMIT) {
    return `${trimmed} ▍`;
  }
  return `${trimmed.slice(0, STREAM_PREVIEW_LIMIT)}\n…（生成中 ▍）`;
}

function createStreamUpdater(updateFn: (content: string) => Promise<unknown>) {
  let latestText = "";
  let lastSentPreview = "";
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> = Promise.resolve();

  const flush = () => {
    timer = null;
    if (stopped) return;
    const preview = formatStreamPreview(latestText);
    if (preview === lastSentPreview) return;
    lastSentPreview = preview;
    inFlight = inFlight.then(async () => {
      if (stopped) return;
      try {
        await updateFn(preview);
      } catch (error) {
        console.warn("[Stream] メッセージ更新スキップ:", error);
      }
    });
  };

  return {
    push(text: string) {
      if (stopped) return;
      latestText = text;
      if (!lastSentPreview) {
        // 最初のチャンクはすぐ表示
        flush();
        return;
      }
      if (!timer) {
        timer = setTimeout(flush, STREAM_UPDATE_INTERVAL_MS);
      }
    },
    async stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await inFlight;
    },
  };
}

async function handleSlashCommand(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (interaction.commandName === "persona") {
    const preset = interaction.options.getString("preset");
    const custom = interaction.options.getString("custom")?.trim();

    if (custom) {
      const updated = setChannelCustomPersona(interaction.channelId, custom);
      await interaction.reply(
        `🎭 このチャンネルのキャラを **${updated.label}** に変更しました。\n> ${updated.instruction}\n\n（※前の会話の口調が残る場合は \`/reset\` で履歴をリセットしてください）`,
      );
      return;
    }

    if (preset) {
      const updated = setChannelPersonaPreset(interaction.channelId, preset);
      await interaction.reply(
        `🎭 このチャンネルのキャラを **${updated.label}** に変更しました。\n（※前の会話の口調が残る場合は \`/reset\` で履歴をリセットしてください）`,
      );
      return;
    }

    const current = getChannelPersona(interaction.channelId);
    await interaction.reply({
      content: `🎭 現在のこのチャンネルのキャラ: **${current.label}**\n> ${current.instruction}`,
      ephemeral: true,
    });
    return;
  }

  if (interaction.commandName === "thinking") {
    const level = interaction.options.getString("level") as ThinkingLevelKey | null;

    if (level) {
      const updated = setChannelThinkingLevel(interaction.channelId, level);
      await interaction.reply(
        `🧠 このチャンネルの思考レベルを **${THINKING_LEVEL_LABELS[updated]}** に変更しました。`,
      );
      return;
    }

    const current = getChannelThinkingLevelKey(interaction.channelId);
    await interaction.reply({
      content: `🧠 現在のこのチャンネルの思考レベル: **${THINKING_LEVEL_LABELS[current]}**`,
      ephemeral: true,
    });
    return;
  }

  if (interaction.commandName === "thread") {
    const channel = interaction.channel;
    if (
      !channel ||
      (channel.type !== ChannelType.GuildText &&
        channel.type !== ChannelType.GuildAnnouncement)
    ) {
      await interaction.reply({
        content:
          "`/thread` はサーバーのテキストチャンネル内で実行してください（スレッド内やDMでは作成できません）。",
        ephemeral: true,
      });
      return;
    }

    const customTitle = interaction.options.getString("title")?.trim();
    const initialPrompt = interaction.options.getString("prompt")?.trim();
    const threadName = (
      customTitle ||
      (initialPrompt ? initialPrompt.slice(0, 40) : `AIチャット - ${interaction.user.displayName}`)
    ).slice(0, 100);

    await interaction.deferReply();

    try {
      const thread = await channel.threads.create({
        name: threadName,
        autoArchiveDuration: ThreadAutoArchiveDuration.OneDay,
        reason: `/thread by ${interaction.user.tag}`,
      });

      activeChatThreads.add(thread.id);
      await thread.members.add(interaction.user.id).catch(() => {});

      await interaction.editReply(
        `🧵 専用チャットスレッドを作成しました: <#${thread.id}>\nこのスレッド内では **メンション不要** でそのまま話しかけられます！`,
      );

      if (initialPrompt) {
        await thread.send(`**${interaction.user.displayName}:** ${initialPrompt}`);
        const replyMessage = await thread.send("考え中… ▍");
        const updater = createStreamUpdater((content) =>
          replyMessage.edit(content),
        );

        try {
          const answer = await askGeminiStream(
            thread.id,
            initialPrompt,
            [],
            (text) => updater.push(text),
          );
          await updater.stop();

          const chunks = splitMessage(answer);
          await replyMessage.edit(chunks[0]);
          for (const chunk of chunks.slice(1)) {
            await thread.send(chunk);
          }
        } catch (error) {
          await updater.stop();
          console.error("Gemini API error (/thread initial prompt):", error);
          await replyMessage.edit(formatErrorMessage(error));
        }
      } else {
        await thread.send(
          "🧵 ここは専用チャットスレッドです！`@メンション` なしでそのまま質問やファイル添付を送ってください（`/persona`・`/thinking`・`/reset` もこのスレッド専用で使えます）。",
        );
      }
    } catch (error) {
      console.error("Thread creation error (/thread):", error);
      await interaction.editReply(
        "スレッドを作成できませんでした。Bot に「公開スレッドを作成（Create Public Threads）」権限があるか確認してください。",
      );
    }
    return;
  }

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
    const fileAttachment =
      interaction.options.getAttachment("file") ??
      interaction.options.getAttachment("image");

    console.log(`[/ask] 受信: ${interaction.user.tag} -> "${prompt.slice(0, 50)}"`);
    await interaction.deferReply();

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const attachments = fileAttachment
        ? await extractAttachments([fileAttachment])
        : [];
      const answer = await askGeminiStream(
        interaction.channelId,
        prompt,
        attachments,
        (text) => updater.push(text),
      );
      await updater.stop();

      const chunks = splitMessage(answer);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(`[/ask] 返信完了 (${answer.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/ask):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
    return;
  }

  if (interaction.commandName === "summarize") {
    const count = interaction.options.getInteger("count") ?? 50;
    const focus = interaction.options.getString("focus") ?? undefined;

    console.log(
      `[/summarize] 受信: ${interaction.user.tag} (count=${count}${focus ? `, focus="${focus.slice(0, 30)}"` : ""})`,
    );
    await interaction.deferReply();

    if (!interaction.channel || !("messages" in interaction.channel)) {
      await interaction.editReply("このチャンネルのメッセージ履歴を取得できませんでした。");
      return;
    }

    const updater = createStreamUpdater((content) =>
      interaction.editReply(content),
    );

    try {
      const fetched = await interaction.channel.messages.fetch({ limit: count });
      const lines = [...fetched.values()]
        .reverse()
        .map((msg) => {
          const text = msg.content.trim();
          const attachmentNames = [...msg.attachments.values()].map(
            (a) => a.name || "file",
          );
          const attachmentNote =
            attachmentNames.length > 0
              ? ` [添付: ${attachmentNames.join(", ")}]`
              : "";
          if (!text && !attachmentNote) return null;

          const time = msg.createdAt.toLocaleTimeString("ja-JP", {
            hour: "2-digit",
            minute: "2-digit",
          });
          const author = msg.member?.displayName || msg.author.displayName || msg.author.username;
          return `[${time}] ${author}: ${text}${attachmentNote}`;
        })
        .filter((line): line is string => line !== null);

      if (lines.length === 0) {
        await updater.stop();
        await interaction.editReply("要約できるメッセージが見つかりませんでした。");
        return;
      }

      const transcript = lines.join("\n");
      const summary = await summarizeConversationStream(
        transcript,
        focus,
        (text) => updater.push(text),
      );
      await updater.stop();

      const header = `📋 **直近 ${lines.length} 件の会話まとめ**\n\n`;
      const chunks = splitMessage(header + summary);
      await interaction.editReply(chunks[0]);
      for (const chunk of chunks.slice(1)) {
        await interaction.followUp(chunk);
      }
      console.log(`[/summarize] 返信完了 (${lines.length}件要約 -> ${summary.length}文字)`);
    } catch (error) {
      await updater.stop();
      console.error("Gemini API error (/summarize):", error);
      await interaction.editReply(formatErrorMessage(error));
    }
  }
}

async function handleMessage(message: Message, botUserId: string): Promise<void> {
  if (message.author.bot) return;

  const isBotChatThread =
    message.channel.isThread() &&
    (activeChatThreads.has(message.channelId) ||
      message.channel.ownerId === botUserId);

  const isMentioned = message.mentions.users.has(botUserId);
  let isReplyToBot = false;

  if (!isBotChatThread && message.reference?.messageId) {
    try {
      const referenced = await message.fetchReference();
      isReplyToBot = referenced.author.id === botUserId;
    } catch {
      // 参照メッセージ取得失敗時は無視
    }
  }

  if (!isBotChatThread && !isMentioned && !isReplyToBot) return;

  // Bot宛てのメンション文字列を除去
  const cleanedPrompt = message.content
    .replace(new RegExp(`<@!?${botUserId}>`, "g"), "")
    .trim();

  const replyMessage = await message.reply("考え中… ▍");
  const updater = createStreamUpdater((content) => replyMessage.edit(content));

  try {
    const attachments = await extractAttachments(message.attachments.values());
    const answer = await askGeminiStream(
      message.channelId,
      cleanedPrompt,
      attachments,
      (text) => updater.push(text),
    );
    await updater.stop();

    const chunks = splitMessage(answer);
    await replyMessage.edit(chunks[0]);
    for (const chunk of chunks.slice(1)) {
      if ("send" in message.channel) {
        await message.channel.send(chunk);
      }
    }
  } catch (error) {
    await updater.stop();
    console.error("Gemini API error (message):", error);
    await replyMessage.edit(formatErrorMessage(error));
  }
}

async function handleReactionTranslate(
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
): Promise<void> {
  if (user.bot) return;

  const emoji = reaction.emoji.name;
  if (!emoji) return;

  const targetLanguage = FLAG_LANGUAGES[emoji];
  if (!targetLanguage) return;

  try {
    if (reaction.partial) {
      await reaction.fetch();
    }
    if (reaction.message.partial) {
      await reaction.message.fetch();
    }
  } catch (error) {
    console.error("リアクション対象メッセージの取得エラー:", error);
    return;
  }

  const message = reaction.message;
  const sourceText = message.content?.trim();
  if (!sourceText) return;

  const cacheKey = `${message.id}:${targetLanguage}`;
  if (translatedCache.has(cacheKey)) return;
  translatedCache.add(cacheKey);
  if (translatedCache.size > MAX_TRANSLATED_CACHE) {
    const oldest = translatedCache.values().next().value;
    if (oldest) translatedCache.delete(oldest);
  }

  console.log(
    `[翻訳] ${emoji} (${targetLanguage}) by ${user.tag ?? user.id} -> "${sourceText.slice(0, 40)}"`,
  );

  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping();
  }

  try {
    const translated = await translateText(sourceText, targetLanguage);
    const header = `${emoji} **${targetLanguage}への翻訳:**\n`;
    const chunks = splitMessage(header + translated);

    await message.reply({
      content: chunks[0],
      allowedMentions: { repliedUser: false },
    });
    for (const chunk of chunks.slice(1)) {
      if ("send" in message.channel) {
        await message.channel.send(chunk);
      }
    }
    console.log(`[翻訳] 返信完了 (${translated.length}文字)`);
  } catch (error) {
    translatedCache.delete(cacheKey);
    console.error("Gemini API error (translate):", error);
    await message.reply({
      content: formatErrorMessage(error),
      allowedMentions: { repliedUser: false },
    });
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.DirectMessageReactions,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction],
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

client.on(Events.MessageReactionAdd, async (reaction, user) => {
  await handleReactionTranslate(reaction, user);
});

client.login(config.discordToken);
