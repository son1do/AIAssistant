import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  EmbedBuilder,
  type GuildMember,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  type StringSelectMenuInteraction,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { type GuildWelcomeConfig, getGuildWelcomeConfig } from "../state.js";
import { hasDangerousRolePermissions } from "./rolePanel.js";

export const ONBOARD_BUTTON_PREFIX = "onboard:";
export const ONBOARD_SELECT_PREFIX = "onboard_roles:";
export const ONBOARD_MODAL_PREFIX = "onboard_intro_modal:";

export function buildOnboardingV2Payload(options: {
  userId: string;
  username: string;
  serverName: string;
  ruleText?: string;
  roles?: Array<{ id: string; name: string }>;
  rulesAccepted?: boolean;
}) {
  const ruleSummary =
    options.ruleText?.trim() ||
    "• みんなが楽しく過ごせるよう丁寧なコミュニケーションを心がけましょう\n• スパム・荒らし・他者への迷惑行為は禁止です";

  const container = new ContainerBuilder()
    .setAccentColor(options.rulesAccepted ? 0x22c55e : 0x5865f2)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `### 🎉 ようこそ ${options.username} さん！（${options.serverName} スタートガイド）`,
          `<@${options.userId}> さん、サーバーへようこそ！下の 3 ステップでかんたんに準備できます。`,
        ].join("\n"),
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          "**📜 ステップ 1: サーバールール確認**",
          ruleSummary,
          "",
          "**👋 ステップ 2: 自己紹介を投稿** — 下のボタンからかんたん入力",
          options.roles && options.roles.length > 0
            ? "**🎭 ステップ 3: 興味のあるロールを選択** — 下のメニューから自由に付け外し"
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
      ),
    );

  if (options.roles && options.roles.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId(`${ONBOARD_SELECT_PREFIX}${options.userId}`)
      .setPlaceholder("🎭 興味のあるロールを選択（複数可）...")
      .setMinValues(0)
      .setMaxValues(Math.min(10, options.roles.length))
      .addOptions(
        options.roles.slice(0, 25).map((r) => ({
          label: r.name.slice(0, 100),
          value: r.id,
          description: `@${r.name} ロールを付与`,
        })),
      );
    container.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        select,
      ),
    );
  }

  const btnRow =
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${ONBOARD_BUTTON_PREFIX}intro:${options.userId}`)
        .setLabel("自己紹介を書く")
        .setEmoji("👋")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${ONBOARD_BUTTON_PREFIX}rules:${options.userId}`)
        .setLabel(
          options.rulesAccepted ? "ルール確認済み" : "ルールを確認しました",
        )
        .setEmoji("✅")
        .setStyle(
          options.rulesAccepted ? ButtonStyle.Secondary : ButtonStyle.Success,
        )
        .setDisabled(Boolean(options.rulesAccepted)),
    );

  container
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(false)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(btnRow)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# このガイドはいつでも操作できます・困ったときは管理者へどうぞ",
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

export async function sendMemberOnboardingGuide(
  member: GuildMember,
  cfg: GuildWelcomeConfig,
): Promise<boolean> {
  if (!cfg.onboardingEnabled) return false;
  try {
    const ch = await member.client.channels.fetch(cfg.channelId);
    if (!ch || !ch.isTextBased() || !("send" in ch)) return false;

    const roles = (cfg.onboardingRoleIds ?? [])
      .map((id) => member.guild.roles.cache.get(id))
      .filter((r): r is NonNullable<typeof r> =>
        Boolean(r && !hasDangerousRolePermissions(r)),
      )
      .map((r) => ({ id: r.id, name: r.name }));

    const payload = buildOnboardingV2Payload({
      userId: member.id,
      username: member.displayName || member.user.username,
      serverName: member.guild.name,
      ruleText: cfg.onboardingRuleText,
      roles,
    });

    // テキストチャンネルでスレッド作成可能なら専用オンボーディングスレッドを作成
    if (
      ch.type === ChannelType.GuildText &&
      "threads" in ch &&
      typeof ch.threads.create === "function"
    ) {
      try {
        const thread = await ch.threads.create({
          name: `👋 ようこそ-${(member.displayName || member.user.username).slice(0, 40)}`,
          autoArchiveDuration: 1440,
          reason: "新規メンバー向けオンボーディングガイド",
        });
        await thread.send({
          flags: payload.flags,
          components: payload.components,
        });
        return true;
      } catch {
        // スレッド作成権限がない場合はそのままチャンネルへ送信
      }
    }

    await ch.send({
      flags: payload.flags,
      components: payload.components,
    });
    return true;
  } catch (error) {
    console.error("[Onboarding] 案内送信エラー:", error);
    return false;
  }
}

export async function handleOnboardingButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(ONBOARD_BUTTON_PREFIX)) return false;
  const parts = interaction.customId
    .slice(ONBOARD_BUTTON_PREFIX.length)
    .split(":");
  const action = parts[0];
  const targetUserId = parts[1];

  if (targetUserId && interaction.user.id !== targetUserId) {
    await interaction.reply({
      content: "⚠️ このオンボーディングカードは対象メンバー本人専用です。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  if (action === "intro") {
    const modal = new ModalBuilder()
      .setCustomId(`${ONBOARD_MODAL_PREFIX}${interaction.user.id}`)
      .setTitle("👋 自己紹介を書こう")
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("nickname")
            .setLabel("呼ばれたい名前")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(50)
            .setValue(
              (interaction.user.displayName || interaction.user.username).slice(
                0,
                50,
              ),
            )
            .setRequired(true),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("hobbies")
            .setLabel("好きなゲーム・趣味・興味")
            .setStyle(TextInputStyle.Short)
            .setMaxLength(150)
            .setPlaceholder("例: Apex / プログラミング / 映画鑑賞")
            .setRequired(true),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("bio")
            .setLabel("ひとことメッセージ（任意）")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(400)
            .setPlaceholder("よろしくお願いします！")
            .setRequired(false),
        ),
      );
    await interaction.showModal(modal);
    return true;
  }

  if (action === "rules") {
    if (!interaction.guildId || !interaction.guild) return false;
    const cfg = getGuildWelcomeConfig(interaction.guildId);
    const roles = (cfg?.onboardingRoleIds ?? [])
      .map((id) => interaction.guild?.roles.cache.get(id))
      .filter((r): r is NonNullable<typeof r> =>
        Boolean(r && !hasDangerousRolePermissions(r)),
      )
      .map((r) => ({ id: r.id, name: r.name }));

    // 初期ロールが未付与なら付与を試みる
    if (cfg?.autoRoleId) {
      try {
        const member = await interaction.guild.members.fetch(
          interaction.user.id,
        );
        const me =
          interaction.guild.members.me ??
          (await interaction.guild.members.fetchMe().catch(() => null));
        if (me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
          const role = interaction.guild.roles.cache.get(cfg.autoRoleId);
          if (
            role &&
            !hasDangerousRolePermissions(role) &&
            !member.roles.cache.has(role.id)
          ) {
            await member.roles.add(role, "オンボーディングのルール確認完了");
          }
        }
      } catch {
        // ignore role grant failure
      }
    }

    const updated = buildOnboardingV2Payload({
      userId: interaction.user.id,
      username: interaction.user.displayName || interaction.user.username,
      serverName: interaction.guild.name,
      ruleText: cfg?.onboardingRuleText,
      roles,
      rulesAccepted: true,
    });
    await interaction.update({
      flags: updated.flags,
      components: updated.components,
    });
    await interaction.followUp({
      content: "✅ ルール確認ありがとうございます！サーバーをお楽しみください 🎉",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  return false;
}

export async function handleOnboardingSelect(
  interaction: StringSelectMenuInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(ONBOARD_SELECT_PREFIX)) return false;
  const targetUserId = interaction.customId.slice(ONBOARD_SELECT_PREFIX.length);
  if (targetUserId && interaction.user.id !== targetUserId) {
    await interaction.reply({
      content: "⚠️ このロール選択は対象メンバー本人専用です。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }
  if (!interaction.guildId || !interaction.guild) return false;
  const cfg = getGuildWelcomeConfig(interaction.guildId);
  const allowedIds = new Set(cfg?.onboardingRoleIds ?? []);
  const selectedIds = interaction.values.filter((id) => allowedIds.has(id));

  try {
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const addedNames: string[] = [];
    for (const rid of selectedIds) {
      const role = interaction.guild.roles.cache.get(rid);
      if (role && !hasDangerousRolePermissions(role)) {
        if (!member.roles.cache.has(role.id)) {
          await member.roles.add(role, "オンボーディングロール選択");
        }
        addedNames.push(`@${role.name}`);
      }
    }
    await interaction.reply({
      content:
        addedNames.length > 0
          ? `🎭 ロールを付与しました: ${addedNames.join(" / ")}`
          : "🎭 選択されたロールはありませんでした。",
      flags: MessageFlags.Ephemeral,
    });
  } catch {
    await interaction.reply({
      content: "⚠️ ロールの付与に失敗しました（Bot のロール順位を確認してください）。",
      flags: MessageFlags.Ephemeral,
    });
  }
  return true;
}

export async function handleOnboardingModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(ONBOARD_MODAL_PREFIX)) return false;
  if (!interaction.guildId || !interaction.guild) return false;

  const nickname = interaction.fields.getTextInputValue("nickname").trim();
  const hobbies = interaction.fields.getTextInputValue("hobbies").trim();
  const bio = interaction.fields.getTextInputValue("bio").trim();

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor({
      name: `${nickname} さんの自己紹介`,
      iconURL: interaction.user.displayAvatarURL(),
    })
    .addFields(
      { name: "📛 呼び名", value: nickname, inline: true },
      { name: "🎮 好きなこと・趣味", value: hobbies, inline: true },
    )
    .setFooter({ text: `${interaction.guild.name} ・ ようこそ！` })
    .setTimestamp();
  if (bio) {
    embed.addFields({ name: "💬 ひとこと", value: bio });
  }

  const cfg = getGuildWelcomeConfig(interaction.guildId);
  let targetCh = interaction.channel;
  if (cfg?.onboardingIntroChannelId) {
    const fetched = await interaction.client.channels
      .fetch(cfg.onboardingIntroChannelId)
      .catch(() => null);
    if (fetched?.isTextBased() && "send" in fetched) {
      targetCh = fetched;
    }
  }

  if (targetCh?.isTextBased() && "send" in targetCh) {
    await targetCh.send({
      content: `🎉 <@${interaction.user.id}> さんが自己紹介を投稿しました！`,
      embeds: [embed],
    });
  }

  await interaction.reply({
    content: "✅ 自己紹介を投稿しました！ようこそ 🎉",
    flags: MessageFlags.Ephemeral,
  });
  return true;
}
