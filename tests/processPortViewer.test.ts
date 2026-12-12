import assert from "node:assert/strict";
import test from "node:test";
import {
  getProcessAndPortSnapshot,
  isHighlightedServerProcess,
  parseLinuxSsListening,
  parseUnixPsOutput,
  parseWindowsNetstatListening,
  parseWindowsProcessJson,
  resetProcessPortCacheForTests,
} from "../src/discord/processPortViewer.js";

test("processPortViewer: Windows/Unix プロセス＆リッスンポートパーサーと実スナップショット取得が動作する", async () => {
  resetProcessPortCacheForTests();

  assert.equal(isHighlightedServerProcess("node"), true);
  assert.equal(isHighlightedServerProcess("java.exe"), true);
  assert.equal(isHighlightedServerProcess("ffmpeg"), true);
  assert.equal(isHighlightedServerProcess("notepad"), false);

  const procs = parseWindowsProcessJson(
    JSON.stringify([
      { Id: 1234, ProcessName: "node", MemMb: 128.5, CpuSec: 42.1 },
      { Id: 5678, ProcessName: "java", MemMb: 1024.0, CpuSec: 120.5 },
      { Id: 9999, ProcessName: "explorer", MemMb: 80.2, CpuSec: 10.0 },
    ]),
    1234,
  );
  assert.equal(procs.length, 3);
  assert.equal(procs[0].isCurrentBot, true);
  assert.equal(procs[0].highlight, true);
  assert.equal(procs[1].highlight, true);
  assert.equal(procs[2].highlight, false);

  const pidMap = new Map<number, string>([
    [1234, "node"],
    [5678, "java"],
  ]);
  const netstatSample = [
    "  Proto  Local Address          Foreign Address        State           PID",
    "  TCP    0.0.0.0:3456           0.0.0.0:0              LISTENING       1234",
    "  TCP    [::]:25565             [::]:0                 LISTENING       5678",
    "  TCP    127.0.0.1:51234        127.0.0.1:3456         ESTABLISHED     1234",
  ].join("\r\n");
  const ports = parseWindowsNetstatListening(netstatSample, pidMap);
  assert.equal(ports.length, 2);
  assert.equal(ports[0].port, 3456);
  assert.equal(ports[0].processName, "node");
  assert.equal(ports[1].port, 25565);
  assert.equal(ports[1].processName, "java");

  // Unix パーサー確認
  const unixProcs = parseUnixPsOutput("PID RSS %CPU COMMAND\n100 51200 2.5 node\n", 100);
  assert.equal(unixProcs.length, 1);
  assert.equal(unixProcs[0].memoryMb, 50);
  const unixPorts = parseLinuxSsListening(
    'LISTEN 0 128 0.0.0.0:3456 0.0.0.0:* users:(("node",pid=100,fd=19))',
  );
  assert.equal(unixPorts.length, 1);
  assert.equal(unixPorts[0].port, 3456);

  // 実環境スナップショット
  const live = await getProcessAndPortSnapshot({ forceRefresh: true });
  assert.ok(live.hostname.length > 0);
  assert.equal(live.botPid, process.pid);
  assert.ok(Array.isArray(live.processes));
  assert.ok(Array.isArray(live.ports));
});
