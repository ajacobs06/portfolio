// Retakes demo-game/shell/poster.png, the picture shown before the game starts.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, serve, launch, sleep } from "./chrome.mjs";

const server = await serve(path.join(ROOT, "site"));
const { send, js, until, close } = await launch();
await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 600, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `${server.url}/demos/text-game/?go=1` });
await until(`document.documentElement.dataset.state === "waiting"`, 20000);
for (const line of ["look room", "get pendant"]) {
  await js(`document.getElementById("cmd").value = ${JSON.stringify(line)}; document.getElementById("send").click()`);
  await until(`document.documentElement.dataset.state === "waiting"`);
}
await js(`document.querySelector("header").hidden = true; document.querySelector("main").style.maxWidth = "none"; document.getElementById("out").style.height = "290px"; scrollTo(0, 0)`);
await sleep(500);
writeFileSync(path.join(ROOT, "demo-game/shell/poster.png"), Buffer.from((await send("Page.captureScreenshot")).result.data, "base64"));
close(); server.close();
