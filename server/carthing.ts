// Links the Car Thing to DeskThing again after it was unplugged or restarted.
//
// The Car Thing reaches DeskThing through a USB link ("adb reverse") that is lost every
// time it restarts. DeskThing 0.11.17 only makes the link when the number of attached
// devices goes up, so after a quick unplug and replug it does nothing. Its "Auto Config"
// setting doesn't help: nothing reads it. This does the same as DeskThing's own setup,
// with DeskThing's own copy of adb.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const PORT = 8891; // where DeskThing listens
const CHECK_EVERY_MS = 5_000;
// At most this many links a minute. Restarting takes the Car Thing about 25 seconds, so only
// one that crashes on every link gets there.
const MAX_TRIES = 3;
const TRIES_WINDOW_MS = 60_000;

// Making the link has crashed the Car Thing's USB software (adbd) twice, for an unknown
// reason, and it then stays off USB until it is replugged. So for a minute this runs on
// the Car Thing (nothing is saved there), and starts adbd again if that happens.
const SAFETY_NET = `
P=$(pidof adbd | tr ' ' '\\n' | sort -n | head -1); U=/sys/kernel/config/usb_gadget/g1/UDC; i=0
while [ $i -lt 30 ]; do
  if ! kill -0 $P 2>/dev/null; then
    /usr/bin/adbd & sleep 3; echo > $U; ls /sys/class/udc | head -1 > $U; exit
  fi
  sleep 2; i=$((i+1))
done`;

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let handled = new Set<string>(); // connections already seen to; a replug is a new connection
let tries: number[] = [];

async function check(adb: string): Promise<void> {
  const run = (...args: string[]) =>
    new Promise<string>((resolve, reject) =>
      execFile(adb, args, { timeout: 15_000, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout))),
    );

  const attached = [...(await run("devices", "-l")).matchAll(/^(\S+)\s+device\s.*spotify-car-thing.*transport_id:(\d+)/gm)];
  handled = new Set([...handled].filter((key) => attached.some((a) => `${a[1]}/${a[2]}` === key)));

  for (const [, serial, transport] of attached) {
    const key = `${serial}/${transport}`;
    if (handled.has(key)) continue;
    // Is the Car Thing already listening on the port? (Don't use "adb reverse --list".)
    const listening = new RegExp(`:${PORT.toString(16).toUpperCase()} 0{8}:0000 0A `);
    if (listening.test(await run("-s", serial, "shell", "cat /proc/net/tcp"))) {
      handled.add(key);
      continue;
    }
    tries = tries.filter((t) => Date.now() - t < TRIES_WINDOW_MS);
    if (tries.length >= MAX_TRIES) continue;
    tries.push(Date.now());
    // The second's wait lets it detach: it would end with this connection otherwise.
    const net = await run("-s", serial, "shell", `setsid sh -c '${SAFETY_NET.replace(/'/g, `'\\''`)}' >/dev/null 2>&1 </dev/null & sleep 1; kill -0 $! && echo ok`);
    if (!net.includes("ok")) console.warn("[Sports Desk] the Car Thing's USB safety net didn't start");
    await run("-s", serial, "reverse", `tcp:${PORT}`, `tcp:${PORT}`);
    handled.add(key);
    console.log("[Sports Desk] Car Thing linked again");
  }
}

// DeskThing runs this file inside its own program, next to which its adb is installed.
export function startLinking(adb = join(dirname(process.execPath), "resources", "win", "adb.exe")) {
  stopLinking();
  if (!existsSync(adb)) return;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await check(adb);
    } catch (err) {
      // Normal while the Car Thing is starting up or being unplugged: the next check retries.
      console.warn("[Sports Desk] couldn't link the Car Thing yet:", err instanceof Error ? err.message.split("\n")[0] : err);
    } finally {
      busy = false;
    }
  }, CHECK_EVERY_MS);
}

export function stopLinking() {
  if (timer) clearInterval(timer);
  timer = null;
}
