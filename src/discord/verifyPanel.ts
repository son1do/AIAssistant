import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  type Guild,
  type GuildMember,
  MessageFlags,
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  SectionBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { hasDangerousRolePermissions } from "./rolePanel.js";
import { resolveGuildUiEmojis } from "./uiHelpers.js";

export const VERIFY_GRANT_PREFIX = "verify_grant_";
export const VERIFY_CHALLENGE_PREFIX = "verify_challenge_";
export const VERIFY_MODAL_PREFIX = "verify_modal_";

export function generateMathChallenge(): {
  question: string;
  answer: number;
} {
  const a = 2 + Math.floor(Math.random() * 8); // 2〜9
  const b = 1 + Math.floor(Math.random() * 9); // 1〜9
  return { question: `${a} + ${b}`, answer: a + b };
}

export function isChallengeAnswerCorrect(
  rawInput: string,
  expected: number,
): boolean {
  const normalized = rawInput.normalize("NFKC").trim();
  if (!/^\d+$/.test(normalized)) return false;
  return Number(normalized) === expected;
}

export function buildVerifyPanelEmbed(options: {
  title?: string;
  description?: string;
  roleId: string;
  challenge: boolean;
}): EmbedBuilder {
  const desc =
    options.description?.trim() ||
    "上記のサーバールールを確認し、同意いただける方は下のボタンを押してください。\n認証が完了するとサーバー内のチャンネルへアクセスできるようになります。";

  return new EmbedBuilder()
    .setColor(0x34a853)
    .setTitle(`⚖️ ${options.title?.trim() || "ルール同意・メンバー認証"}`)
    .setDescription(desc)
    .addFields({
      name: "✅ 付与される認証ロール",
      value: `<@&${options.roleId}>${options.challenge ? "（かんたん計算クイズ認証付き）" : ""}`,
    })
    .setFooter({ text: "ルール同意・認証パネル (/verify)" });
}

export function buildVerifyPanelComponents(
  roleId: string,
  challenge: boolean,
): ActionRowBuilder<ButtonBuilder>[] {
  const customId = `${challenge ? VERIFY_CHALLENGE_PREFIX : VERIFY_GRANT_PREFIX}${roleId}`;
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel("✅ ルールに同意して参加する")
        .setStyle(ButtonStyle.Success),
    ),
  ];
}

/**
 * Components V2 によるルール同意・認証パネル（重複ゼロ・右横アクセサリボタン1つ）
 */
export function buildVerifyPanelV2Payload(
  options: {
    title?: string;
    description?: string;
    roleId: string;
    challenge: boolean;
  },
  guild?: Pick<Guild, "emojis"> | null,
) {
  const emojis = resolveGuildUiEmojis(guild);
  const customId = `${options.challenge ? VERIFY_CHALLENGE_PREFIX : VERIFY_GRANT_PREFIX}${options.roleId}`;
  const desc =
    options.description?.trim() ||
    "上記のサーバールールを確認し、同意いただける方は右のボタンを押してください。\n認証が完了するとサーバー内のチャンネルへアクセスできるようになります。";

  const container = new ContainerBuilder()
    .setAccentColor(0x34a853)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            [
              `### ⚖️ ${options.title?.trim() || "ルール同意・メンバー認証"}`,
              desc,
              `🎯 付与ロール: <@&${options.roleId}>${options.challenge ? "（🧮 計算クイズ認証付き）" : ""}`,
            ].join("\n\n"),
          ),
        )
        .setButtonAccessory(
          new ButtonBuilder()
            .setCustomId(customId)
            .setLabel("ルールに同意して参加")
            .setEmoji(emojis.ok)
            .setStyle(ButtonStyle.Success),
        ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# ルール同意・認証パネル (/verify)",
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    components: [container],
  };
}

async function grantVerifyRole(
  interaction: ButtonInteraction | ModalSubmitInteraction,
  roleId: string,
): Promise<void> {
  if (!interaction.guild || !interaction.inGuild()) {
    await interaction.reply({
      content: "この認証はサーバー内でのみ実行できます。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const me =
    interaction.guild.members.me ??
    (await interaction.guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({
      content:
        "⚠️ Bot に **「ロールの管理（Manage Roles）」** 権限がないため認証ロールを付与できません。サーバー管理者にお知らせください。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const role =
    interaction.guild.roles.cache.get(roleId) ??
    (await interaction.guild.roles.fetch(roleId).catch(() => null));
  if (!role) {
    await interaction.reply({
      content:
        "認証ロールが見つかりませんでした（削除済みの可能性があります）。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (
    role.id === interaction.guild.id ||
    role.managed ||
    hasDangerousRolePermissions(role) ||
    role.position >= me.roles.highest.position
  ) {
    await interaction.reply({
      content:
        "⚠️ 認証ロールの権限または順位設定により Bot から付与できません。サーバー管理者にお知らせください。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const member = (
    interaction.member &&
    "roles" in interaction.member &&
    "add" in interaction.member.roles
      ? interaction.member
      : await interaction.guild.members
          .fetch(interaction.user.id)
          .catch(() => null)
  ) as GuildMember | null;

  if (!member) {
    await interaction.reply({
      content: "メンバー情報の取得に失敗しました。",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (member.roles.cache.has(role.id)) {
    await interaction.reply({
      content: `✅ すでに認証済みです（ロール <@&${role.id}> を所持しています）。`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    await member.roles.add(role, "Rule verification panel (/verify)");
    await interaction.reply({
      content: `🎉 認証が完了しました！ロール <@&${role.id}> を付与しました。サーバーをお楽しみください！`,
      flags: MessageFlags.Ephemeral,
    });
  } catch (error) {
    console.error("[Verify] 認証ロール付与エラー:", error);
    await interaction.reply({
      content:
        "⚠️ 認証ロールの付与に失敗しました。Bot のロール順位や権限を確認してください。",
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleVerifyButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (interaction.customId.startsWith(VERIFY_GRANT_PREFIX)) {
    const roleId = interaction.customId.slice(VERIFY_GRANT_PREFIX.length);
    if (!/^\d{15,22}$/.test(roleId)) {
      await interaction.reply({
        content: "無効な認証ボタンです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    await grantVerifyRole(interaction, roleId);
    return true;
  }

  if (interaction.customId.startsWith(VERIFY_CHALLENGE_PREFIX)) {
    const roleId = interaction.customId.slice(VERIFY_CHALLENGE_PREFIX.length);
    if (!/^\d{15,22}$/.test(roleId)) {
      await interaction.reply({
        content: "無効な認証ボタンです。",
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    const challenge = generateMathChallenge();
    const modal = new ModalBuilder()
      .setCustomId(`${VERIFY_MODAL_PREFIX}${roleId}_${challenge.answer}`)
      .setTitle("⚖️ ルール同意・かんたん認証")
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("verify_answer")
            .setLabel(
              `次の計算の答えを半角数字で入力してください: ${challenge.question} = ?`,
            )
            .setStyle(TextInputStyle.Short)
            .setMaxLength(10)
            .setPlaceholder("例: 12")
            .setRequired(true),
        ),
      );

    await interaction.showModal(modal);
    return true;
  }

  return false;
}

export async function handleVerifyModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(VERIFY_MODAL_PREFIX)) {
    return false;
  }

  const rest = interaction.customId.slice(VERIFY_MODAL_PREFIX.length);
  const [roleId, expectedStr] = rest.split("_");
  const expected = Number(expectedStr);
  if (!roleId || !/^\d{15,22}$/.test(roleId) || !Number.isFinite(expected)) {
    await interaction.reply({
      content: "認証データが無効です。もう一度ボタンを押してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const rawAnswer = interaction.fields.getTextInputValue("verify_answer");
  if (!isChallengeAnswerCorrect(rawAnswer, expected)) {
    await interaction.reply({
      content:
        "❌ 答えが正しくありません。もう一度ボタンを押してやり直してください。",
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  await grantVerifyRole(interaction, roleId);
  return true;
}
