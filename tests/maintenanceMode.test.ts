import assert from "node:assert/strict";
import test from "node:test";
import {
  checkMaintenanceModeBlock,
  getMaintenanceModeState,
  resetMaintenanceModeForTests,
  setMaintenanceModeState,
} from "../src/discord/maintenanceMode.js";

test("maintenanceMode: ON/OFF 切替・一般ユーザーブロック・管理者/admin通過が動作する", () => {
  resetMaintenanceModeForTests();

  assert.equal(getMaintenanceModeState().enabled, false);
  assert.equal(
    checkMaintenanceModeBlock({
      userId: "u-1",
      isAdmin: false,
      commandName: "music",
    }).blocked,
    false,
  );

  setMaintenanceModeState({
    enabled: true,
    message: "定期メンテ中です",
    allowAdmins: true,
  });

  const blockedRes = checkMaintenanceModeBlock({
    userId: "u-1",
    isAdmin: false,
    commandName: "music",
  });
  assert.equal(blockedRes.blocked, true);
  assert.equal(blockedRes.message, "定期メンテ中です");

  // 管理者は許可
  assert.equal(
    checkMaintenanceModeBlock({
      userId: "u-admin",
      isAdmin: true,
      commandName: "music",
    }).blocked,
    false,
  );

  // admin コマンドは常に通過
  assert.equal(
    checkMaintenanceModeBlock({
      userId: "u-1",
      isAdmin: false,
      commandName: "admin",
    }).blocked,
    false,
  );

  // 解除
  setMaintenanceModeState({ enabled: false });
  assert.equal(
    checkMaintenanceModeBlock({
      userId: "u-1",
      isAdmin: false,
      commandName: "music",
    }).blocked,
    false,
  );
  resetMaintenanceModeForTests();
});
