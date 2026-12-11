import type { Browser } from "puppeteer";

type RenderInput = {
  html: string;
  css?: string | null;
  outputPath: string;
  width: number;
  height: number;
};

async function loadPuppeteer() {
  try {
    const mod = (await import("puppeteer")) as unknown as {
      default?: { launch: (options?: Record<string, unknown>) => Promise<Browser> };
      launch?: (options?: Record<string, unknown>) => Promise<Browser>;
    };
    const launch = mod.default?.launch || mod.launch;
    if (!launch) throw new Error("puppeteer launch not available");
    return { launch };
  } catch {
    throw new Error("Custom HTML/CSS Export benötigt 'puppeteer' als Abhängigkeit.");
  }
}

export async function renderCustomHtmlSlideToImage(input: RenderInput) {
  const { launch } = await loadPuppeteer();
  const browser = await launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: input.width, height: input.height });

    const markup = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
            #slide-root { width: 100%; height: 100%; }
            ${input.css || ""}
          </style>
        </head>
        <body>
          <div id="slide-root">${input.html}</div>
        </body>
      </html>
    `;

    await page.setContent(markup, { waitUntil: "networkidle0" });
    await page.screenshot({
      path: input.outputPath,
      type: "png"
    });
  } finally {
    await browser.close();
  }
}
