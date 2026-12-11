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
3. Start or restart `npm run dev`, then pick **Cloudflare FLUX.2** in **AI Styles**. Choose a preset or enter a custom prompt.

For a portrait, choose **Protect face**, drag an oval around the face with a little margin, then choose **Apply**. When you generate, PhotoTouch sends a face crop as a second reference and blends the original facial details into the result in your browser. If the generated face moves, use **Align face** to mark its position in the result. Realigning or clearing the protection reuses the existing artwork.

Share the repository through GitHub. Each person sets up their own `.env.local`. The file is ignored by Git and read by the local Node server. Changing accounts only takes editing the two values and restarting. Generations use the configured account’s quota. The browser sends Cloudflare a resized reference photo through the local server when you click **Generate**. Workers Free stops at its daily allowance. Workers Paid can incur charges beyond the included allowance. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## Add a filter or renderer

Add presets in `src/effects.js`. Each preset selects an engine registered in `src/kernels.js` and supplies its options. Illustration and material effects live in `src/illustrations.js` and `src/materials.js`. Previews, thumbnails, and exports use the same asynchronous `render(source, { effect, strength })` interface from `src/render.js`. The source and result are same-size `ImageData` objects and strength is a number from 0 to 1. Add another engine behind that boundary to route future effects to a different renderer. The editor can keep handling photo selection, comparison, and export through the same interface.

## Sample photo

`assets/dolomites.webp` was created with the built-in image generator for the sample workspace.

> Generate a single photorealistic 3:2 landscape sample photograph for a photo-effects editor. A scenic alpine lakeshore in the Italian Dolomites in early autumn: turquoise lake in the lower half reflecting rugged pale gray peaks, rich evergreen and amber larch forest between the water and peaks, a slightly overcast slate-blue sky, few soft low wisps of cloud. A small reddish wooden boathouse tucked into trees toward the left, visually subordinate. See a clear rhythm of broad tonal areas plus fine natural detail; colorful but true-to-life editorial outdoor travel photography, no obvious color grading, no painterly treatment, no illustrations. Balanced exposure and contrast, crisp natural daylight with patches of light over the water and forest. Entire frame is a photograph, landscape orientation. No people, framing, words, letters, signatures, UI, or watermark.
