import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApplicationCommandOptionType } from "discord.js";
import { createGroupedSlashCommand } from "../src/commands/groupedCommand.js";
import { getRegisteredSlashCommands } from "../src/commands/index.js";
import { modCommand } from "../src/commands/mod.js";
import { monitorCommand } from "../src/commands/monitor.js";

describe("slash command consolidation (/monitor & /mod)", () => {
  it("登録コマンド総数が Discord 上限(100)を大きく下回り重複名がない", () => {
    const list = getRegisteredSlashCommands();
    const names = list.map((c) => c.data.name);
    assert.ok(list.length <= 95, `expected <= 95 commands, got ${list.length}`);
    assert.equal(new Set(names).size, names.length);
    assert.ok(names.includes("monitor"));
    assert.ok(names.includes("mod"));
  });

  it("/monitor は 10 種の監視コマンドをサブコマンドグループとして内包する", () => {
    const json = monitorCommand.data.toJSON() as {
      name: string;
      options?: Array<{ name: string; type: number; options?: Array<{ type: number }> }>;
    };
    assert.equal(json.name, "monitor");
    assert.ok(Array.isArray(json.options));
    assert.equal(json.options.length, 10);

    const groupNames = json.options.map((o) => o.name);
    assert.deepEqual(groupNames, [
      "weather",
      "quake",
      "train",
      "watch",
      "github",
      "rss",
      "steam",
      "price",
      "bluesky",
      "webdiff",
    ]);
    for (const group of json.options) {
      assert.equal(group.type, ApplicationCommandOptionType.SubcommandGroup);
      assert.ok(Array.isArray(group.options) && group.options.length > 0);
      for (const sub of group.options) {
        assert.equal(sub.type, ApplicationCommandOptionType.Subcommand);
      }
    }
  });

  it("/mod は audit/automod/mute/guard をサブコマンドグループ、purge をサブコマンドとして内包する", () => {
    const json = modCommand.data.toJSON() as {
      name: string;
      options?: Array<{ name: string; type: number }>;
    };
    assert.equal(json.name, "mod");
    assert.ok(Array.isArray(json.options));
    const byName = new Map(json.options.map((o) => [o.name, o.type]));
    assert.equal(byName.get("audit"), ApplicationCommandOptionType.SubcommandGroup);
    assert.equal(byName.get("automod"), ApplicationCommandOptionType.SubcommandGroup);
    assert.equal(byName.get("mute"), ApplicationCommandOptionType.SubcommandGroup);
    assert.equal(byName.get("guard"), ApplicationCommandOptionType.SubcommandGroup);
    assert.equal(byName.get("purge"), ApplicationCommandOptionType.Subcommand);
  });

  it("createGroupedSlashCommand は execute と autocomplete を該当子コマンドへ正しく委譲する", async () => {
    const calls: string[] = [];
    const grouped = createGroupedSlashCommand({
      name: "demo",
      description: "demo",
      children: [
        {
          data: {
            name: "alpha",
            toJSON: () =>
              ({
                name: "alpha",
                description: "alpha",
                options: [
                  {
                    type: ApplicationCommandOptionType.Subcommand,
                    name: "run",
                    description: "run",
                  },
                ],
              }) as never,
          },
          execute: async () => {
            calls.push("exec:alpha");
          },
          autocomplete: async () => {
            calls.push("auto:alpha");
          },
        },
        {
          data: {
            name: "beta",
            toJSON: () =>
              ({
                name: "beta",
                description: "beta",
                options: [],
              }) as never,
          },
          execute: async () => {
            calls.push("exec:beta");
          },
        },
      ],
    });

    await grouped.execute({
      options: {
        getSubcommandGroup: () => "alpha",
        getSubcommand: () => "run",
      },
    } as never);
    await grouped.autocomplete?.({
      options: {
        getSubcommandGroup: () => "alpha",
        getSubcommand: () => "run",
      },
    } as never);
    await grouped.execute({
      options: {
        getSubcommandGroup: () => null,
        getSubcommand: () => "beta",
      },
    } as never);

    assert.deepEqual(calls, ["exec:alpha", "auto:alpha", "exec:beta"]);
  });
});
