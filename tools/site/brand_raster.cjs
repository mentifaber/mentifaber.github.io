// The flagship marks' other copies, from the rendered v2 icons (tools/site/brand_studio.py → raster.js first):
// favicons, the header mark, AutoFaber's older icon names, and AutoFaber's Android launcher. Resized in Chromium.
//   NODE_PATH=$(npm root -g) node tools/site/brand_raster.cjs
const { chromium } = require("playwright"); const fs = require("fs"); const path = require("path");
const R = path.join(__dirname, "../.."), V2 = (f) => path.join(R, "assets/icons/v2", f);
const jobs = [
  ["mentifaber-512.png", 192, "assets/favicon.png"], ["mentifaber-512.png", 96, "assets/brand/mentifaber-mark-96.png"],
  ["mentifaber-512.png", 48, "assets/brand/mentifaber-mark-48.webp"], ["mentifaber-512.png", 640, "assets/brand/mentifaber-logo-640.webp"],
  ["hive-512.png", 48, "assets/icons/hive-genesis-48.png"], ["hive-512.png", 192, "assets/icons/hive-genesis-192.png"], ["hive-512.png", 512, "assets/icons/hive-genesis-512.png"],
  ["hive-512.png", 180, "assets/icons/hive-genesis-apple.png"], ["hive-maskable.png", 192, "assets/icons/hive-genesis-maskable-192.png"], ["hive-maskable.png", 512, "assets/icons/hive-genesis-maskable-512.png"],
  ...Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }).map(([d, px]) => ["hive-512.png", px, `android/autofaber/app/src/main/res/mipmap-${d}/ic_launcher.png`]),
  ["hive-512.png", 288, "android/autofaber/app/src/main/res/drawable/splash.png"],
];
(async () => { const b = await chromium.launch(); const p = await b.newPage();
  for (const [src, px, out] of jobs) {
    const o = path.join(R, out); if (!fs.existsSync(path.dirname(o))) continue;
    const data = "data:image/png;base64," + fs.readFileSync(V2(src)).toString("base64");
    if (out.endsWith(".webp")) {
      const b64 = await p.evaluate(async ({ data, px }) => { const im = new Image(); im.src = data; await im.decode(); const c = document.createElement("canvas"); c.width = c.height = px;
        const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, px, px); return c.toDataURL("image/webp", .92).split(",")[1]; }, { data, px });
      fs.writeFileSync(o, Buffer.from(b64, "base64"));
    } else {
      await p.setViewportSize({ width: px, height: px }); await p.setContent(`<style>html,body{margin:0;background:transparent}</style><img src="${data}" width=${px} height=${px} style="display:block">`);
      await p.waitForTimeout(40); await p.screenshot({ path: o, omitBackground: true });
    }
    console.log(out);
  }
  await b.close(); })();
