# PhotoTouch

PhotoTouch is a browser-based photo editor with 52 illustration, painting, drawing, print, and color effects. It processes photos locally and exports PNG, JPEG, and WebP.

The Art category includes Cartoon, Cel Shaded, Comic Book, Flat Illustration, Paper Cut, Stained Glass, Low Poly, Cross Stitch, Ink Outline, Scratchboard, and Neon Outline.

## Run locally

Run `npm run dev` with Node.js 20.12 or later, then open [PhotoTouch](http://127.0.0.1:4173). The 52 built-in effects work without installing packages. For static hosting of those effects, serve `index.html`, `assets/`, and `src/` together over HTTP.

Open a photo with the file picker or drag it onto the workspace. Select an effect, adjust its strength, and drag the comparison divider to reveal more of either image. The effect can also be removed with the reset button. Exports use the photo’s dimensions within a 4,096-pixel edge limit and a 12-megapixel total limit. PNG and WebP preserve transparency. JPEG uses a white background.

## AI Styles

Open **AI Styles** in the editor, select an engine, then click **Generate**. Compare, Strength, and Export reuse the generated image. Exports use the generated image’s resolution when the strength is above zero.

### AnimeGANv2

Run `npm ci` and `npm run setup:anime`. The setup command downloads and verifies the official Shinkai 53 model once. It is kept in the local `models/` folder. AnimeGANv2 runs in a browser worker on your computer and requires no account. The original model is available for [noncommercial use](https://github.com/TachibanaYoshino/AnimeGANv2#license).

### Cloudflare Workers AI

1. In your Cloudflare account, open Workers AI and choose **Use REST API** to get your account ID and create a Workers AI API token. [Cloudflare setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
2. Copy `.env.example` to `.env.local` and fill in `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
3. Start or restart `npm run dev`, then pick **Cloudflare FLUX.2** in **AI Styles**. Choose Klein 4B, Klein 9B, or Dev and select a style or enter a custom prompt.

The browser sends Cloudflare a resized reference photo through the local server when you click **Generate**. The three models share the configured account’s 10,000-Neuron daily free allowance. Klein 9B uses more of that allowance per edit than Klein 4B. Dev runs 25 inference steps and uses more of the allowance again. Workers Free stops at its allowance. Workers Paid can incur charges beyond the included allowance. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

To show the account’s free-budget balance in **AI Styles → Cloudflare FLUX.2**, add a separate account-scoped **Analytics Read** token as `CLOUDFLARE_ANALYTICS_TOKEN` in `.env.local`. For a hosted Worker, save it as a Worker secret and set `CLOUDFLARE_ACCOUNT_ID` in the Worker’s Variables and Secrets. The meter includes usage across the entire account. Analytics can lag, and the daily allowance resets at midnight UTC. [Create an Analytics Read token](https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/api-token-auth/)

### Qwen Image Edit 2511

1. Create a read token in your [Hugging Face account settings](https://huggingface.co/settings/tokens).
2. Add `HF_TOKEN` to `.env.local`. Start or restart `npm run dev`, then choose **Qwen Image Edit 2511** under **AI Styles**.

This engine uses the official [Qwen ZeroGPU demo](https://huggingface.co/spaces/Qwen/Qwen-Image-Edit-2511), with the signed-in account’s daily GPU quota and a shared queue. It uploads a resized reference photo and sends the style prompt to that Space. The Space may keep temporary files or log prompts. PhotoTouch submits the prompt with the demo’s external rewriting option disabled. [Hugging Face quota](https://huggingface.co/docs/hub/en/spaces-zerogpu#usage-tiers) · [Demo source](https://huggingface.co/spaces/Qwen/Qwen-Image-Edit-2511/blob/main/app.py)

The official demo currently requests 360 GPU seconds per edit. Hugging Face can reject that request even when your daily quota is full, as with a free account that has 300 seconds. PhotoTouch reports this separately from a used-up daily quota.

Each person sharing the repository sets up their own `.env.local`. Git ignores the file and the local Node server reads it. Edit the relevant values and restart PhotoTouch to switch accounts.

## Private Cloudflare deployment

Cloudflare Workers serves the editor and runs FLUX.2 through its Workers AI binding. Usage counts against the deploying account. The build bundles the files needed to run AnimeGANv2 in the browser. The hosted app can also use the Qwen demo when the Worker has its own `HF_TOKEN` secret.

1. Install a Node version supported by the Cloudflare CLI, such as Node 24.22 or later on the 24.x line. Run `npm ci`, then `npx cf auth login` using the Cloudflare account that should cover AI usage.
2. Run `npm run build:worker` and `npm run deploy:worker`. This first deploy keeps both the `workers.dev` route and preview URLs disabled.
3. Enable Zero Trust Free in that account. On the `photo-touch` Worker's **Access** tab, choose **Protect this Worker behind Access** and **All traffic**. Allow the exact email addresses you want to grant access to and enable the email **One-time PIN** identity provider.
4. Run `npm run build:worker -- --mode protected` and `npm run deploy:worker` to enable the `workers.dev` URL. Open it in a private window and confirm it asks you to sign in before loading the editor. Use these commands for updates to a protected deployment.

To run a separate site with a separate AI allowance, use a fresh clone or fork and follow the same steps while signed in to the second Cloudflare account. Each account configures its own Access policy and gets its own `workers.dev` address.

## Add a filter or renderer

Add presets in `src/effects.js`. Each preset selects an engine registered in `src/kernels.js` and supplies its options. Illustration and material effects live in `src/illustrations.js` and `src/materials.js`. Previews, thumbnails, and exports use the same asynchronous `render(source, { effect, strength })` interface from `src/render.js`. The source and result are same-size `ImageData` objects and strength is a number from 0 to 1. Add another engine behind that boundary to route future effects to a different renderer. The editor can keep handling photo selection, comparison, and export through the same interface.

## Sample photo

`assets/dolomites.webp` was created with the built-in image generator for the sample workspace.

> Generate a single photorealistic 3:2 landscape sample photograph for a photo-effects editor. A scenic alpine lakeshore in the Italian Dolomites in early autumn: turquoise lake in the lower half reflecting rugged pale gray peaks, rich evergreen and amber larch forest between the water and peaks, a slightly overcast slate-blue sky, few soft low wisps of cloud. A small reddish wooden boathouse tucked into trees toward the left, visually subordinate. See a clear rhythm of broad tonal areas plus fine natural detail; colorful but true-to-life editorial outdoor travel photography, no obvious color grading, no painterly treatment, no illustrations. Balanced exposure and contrast, crisp natural daylight with patches of light over the water and forest. Entire frame is a photograph, landscape orientation. No people, framing, words, letters, signatures, UI, or watermark.
