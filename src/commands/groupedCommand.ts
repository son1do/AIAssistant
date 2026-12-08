import {
  ApplicationCommandOptionType,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import type { SlashCommand } from "./index.js";

export interface GroupedSlashCommandConfig {
  name: string;
  description: string;
  defaultMemberPermissions?: string | null;
  children: SlashCommand[];
}

/**
 * 複数の独立 SlashCommand を 1 つの統合スラッシュコマンド（サブコマンドグループ／サブコマンド）へまとめる。
 * 既存の個別コマンドの execute / autocomplete 実装をそのまま委譲できるためデグレを防げる。
 */
export function createGroupedSlashCommand(
  cfg: GroupedSlashCommandConfig,
): SlashCommand {
  const childMap = new Map<string, SlashCommand>();
  const groupedOptions: NonNullable<
    RESTPostAPIChatInputApplicationCommandsJSONBody["options"]
  > = [];

  for (const child of cfg.children) {
    const json = child.data.toJSON() as {
      name: string;
      description: string;
      options?: Array<Record<string, unknown>>;
    };
    if (childMap.has(json.name)) {
      throw new Error(
        `Duplicate child command "${json.name}" in grouped command "/${cfg.name}"`,
      );
    }
    childMap.set(json.name, child);

    const rawOptions = Array.isArray(json.options) ? json.options : [];
    const hasSubcommands =
      rawOptions.length > 0 &&
      rawOptions.every(
        (opt) => opt.type === ApplicationCommandOptionType.Subcommand,
      );

    if (hasSubcommands) {
      groupedOptions.push({
        type: ApplicationCommandOptionType.SubcommandGroup,
        name: json.name,
        description: json.description,
        options: rawOptions,
      } as unknown as (typeof groupedOptions)[number]);
    } else {
      groupedOptions.push({
        type: ApplicationCommandOptionType.Subcommand,
        name: json.name,
        description: json.description,
        options: rawOptions,
      } as unknown as (typeof groupedOptions)[number]);
    }
  }

  const payload: RESTPostAPIChatInputApplicationCommandsJSONBody = {
    name: cfg.name,
    description: cfg.description,
    ...(cfg.defaultMemberPermissions !== undefined
      ? { default_member_permissions: cfg.defaultMemberPermissions }
      : {}),
    options: groupedOptions,
  };

  const resolveChild = (
    interaction: ChatInputCommandInteraction | AutocompleteInteraction,
  ): SlashCommand | undefined => {
    const group = interaction.options.getSubcommandGroup(false);
    if (group) return childMap.get(group);
    const sub = interaction.options.getSubcommand(false);
    if (sub) return childMap.get(sub);
    return undefined;
  };

  return {
    data: {
      name: cfg.name,
      toJSON: () => payload,
    },
    async execute(interaction: ChatInputCommandInteraction): Promise<void> {
      const target = resolveChild(interaction);
      if (!target) return;
      await target.execute(interaction);
    },
    async autocomplete(interaction: AutocompleteInteraction): Promise<void> {
      const target = resolveChild(interaction);
      if (!target?.autocomplete) {
        await interaction.respond([]).catch(() => {});
        return;
      }
      await target.autocomplete(interaction);
    },
  };
}
