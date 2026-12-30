# Stylepin

Turn a URL into a `DESIGN.md` for your coding agent. Click a token to see exactly which elements used it on a screenshot of the page.

[Read an example](examples/DESIGN.md) · [Download the interactive demo](https://github.com/atlesdev/Stylepin/raw/refs/heads/main/examples/inspect.html) · [MIT](LICENSE) · Node.js 20+

![Stylepin highlighting a pre-order button in the original Forma Studio demo when the orange control fill is selected](examples/preview.jpg)

## Try it

Run this from your project's root with Node.js 20+ and Chrome or Edge installed. The first run fetches the CLI from GitHub and Playwright Core from npm.

```sh
npx --yes github:atlesdev/Stylepin example.com --proof
```

Replace `example.com` with your URL. Quote links containing query parameters. The CLI writes two files when you pass `--proof`.

- **DESIGN.md** contains YAML tokens and Markdown tables with observed uses and element counts. Without flags, this is the only output.
- **DESIGN.proof.html** opens offline. Pick a color, type style, spacing value or radius and step through its matches. **Save DESIGN.md** downloads a copy of the same file.

Want to see it without scanning a site? Download the [sample inspector](https://github.com/atlesdev/Stylepin/raw/refs/heads/main/examples/inspect.html) and open it in your browser. Or run the bundled demo in a fresh directory.

```sh
npx --yes github:atlesdev/Stylepin --demo --proof
```

On Windows, use `npx.cmd` if PowerShell blocks the npm script. If no supported browser is installed, run `npx playwright-core@1.62.1 install chromium` once. If Git is unavailable, [download the source ZIP](https://github.com/atlesdev/Stylepin/archive/refs/heads/main.zip), extract it, and run `npm ci` followed by `node bin/stylepin.js --demo --proof`.

## In your project

Run against a local development server. Keep separate files for different viewport sizes or theme preferences.

```sh
npx --yes github:atlesdev/Stylepin localhost:3000 --proof
npx --yes github:atlesdev/Stylepin localhost:3000 --width 390 --dark -o mobile.md
```

Then give your agent a focused request.

> Read DESIGN.md before editing. Build a settings form using the observed body type, control colors, spacing and radii. Reuse existing components. Call out any new token you need and explain why.

| Option | Behavior |
| --- | --- |
| `--proof` | Write a screenshot inspector next to the Markdown file |
| `--width 390` | Set the viewport width in CSS pixels from 320 to 2560. Default is 1440 |
| `--dark` | Request the dark color scheme via prefers-color-scheme |
| `--wait 2000` | Wait extra milliseconds for a dynamic page, up to 15000. Default is 350 |
| `-o path.md` | Change the file path and create missing directories |
| `--force` | Replace existing output files. By default, Stylepin refuses to overwrite |
| `--demo` | Measure the bundled Forma Studio page offline |
| `--ai` | Ask OpenAI to suggest names for measured values |
| `--help` | Show usage |

## How it works

1. Playwright opens one page in a fresh Chromium session. Stylepin waits for rendering and fonts, then reads computed styles and element bounds.
2. It groups equivalent values and counts each element once per token. The same 11px radius on four corners counts once. Heading and control styles get a ranking boost so a single prominent heading can survive a busy page.
3. It keeps up to 16 colors, 12 type styles, 12 spacing values and 8 radii. The tables show the most common roles. For example, one element can use 16px for both padding and gap.
4. It writes [DESIGN.md](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md) with measured data and suggested names. The optional inspector draws boxes over the captured page, with up to 100 matches per token.

**Optional AI naming.** Set `OPENAI_API_KEY` in your environment and add `--ai`. This makes one potentially billable Chat Completions request using `gpt-5-mini` by default. Set `STYLEPIN_MODEL` to choose a JSON-mode compatible model. The payload contains token IDs, local names, measured values excluding font families, roles and counts. It excludes the URL, screenshot, HTML and page copy. Only valid names can replace local labels. If the key is missing or the request fails, the local names remain usable.

## Limits and privacy

- This is one rendered state. The tool cannot infer the author's original token names or design intent. Review the file before giving it to an agent.
- Sampling covers the first 6,000 DOM nodes and up to 8,000px vertically. It skips hidden elements and reads HTML in the main document. It does not unpack iframes, shadow DOM, pseudo-elements, SVG artwork, gradients, hover states or image pixels. Overlapping and clipped elements can still contribute styles.
- Spacing includes positive computed margins, padding and flex/grid gaps up to 256px. Radii use positive pixel values. Computed CSS can include browser defaults. Lazy content, overlays and site challenges may affect results.
- Only scan pages you trust and have permission to inspect. The target page runs JavaScript and can make network requests. Use this as a local CLI. Never expose it as a public URL-fetching service.
- The report embeds a real screenshot, which may contain sensitive content. Inspect it before sharing. URLs in the Markdown are reduced to hostnames. No telemetry or account is required.

## Develop

```sh
git clone https://github.com/atlesdev/Stylepin.git
cd Stylepin
npm ci
npm test
npm run demo
```

Open `demo-output/DESIGN.proof.html`. Tests use a local HTTP fixture and a mocked naming response. The Windows CI job also scans example.com on pushes.

Inspired by [awesome-design-md](https://github.com/VoltAgent/awesome-design-md). Other URL extractors include [DesignScan](https://github.com/ms-zaman/DesignScan). Stylepin focuses on checking a token against the actual elements that used it.
