# PhotoTouch

PhotoTouch is a browser-based photo editor with 52 illustration, painting, drawing, print, and color effects. It processes photos locally and exports PNG, JPEG, and WebP.

The Art category includes Cartoon, Cel Shaded, Comic Book, Flat Illustration, Paper Cut, Stained Glass, Low Poly, Cross Stitch, Ink Outline, Scratchboard, and Neon Outline.

## Run locally

Run `npm run dev` with Node.js 20 or later, then open [PhotoTouch](http://127.0.0.1:4173). There are no packages to install or build steps. For static hosting, serve `index.html`, `assets/`, and `src/` together over HTTP.

Open a photo with the file picker or drag it onto the workspace. Select an effect, adjust its strength, and drag the comparison divider to reveal more of either image. The effect can also be removed with the reset button. Exports use the photo’s dimensions within a 4,096-pixel edge limit and a 12-megapixel total limit. PNG and WebP preserve transparency. JPEG uses a white background.

## Add a filter or renderer

Add presets in `src/effects.js`. Each preset selects an engine registered in `src/kernels.js` and supplies its options. Illustration and material effects live in `src/illustrations.js` and `src/materials.js`. Previews, thumbnails, and exports use the same asynchronous `render(source, { effect, strength })` interface from `src/render.js`. The source and result are same-size `ImageData` objects and strength is a number from 0 to 1. Add another engine behind that boundary to route future effects to a different renderer. The editor can keep handling photo selection, comparison, and export through the same interface.

## Sample photo

`assets/dolomites.webp` was created with the built-in image generator for the sample workspace.

> Generate a single photorealistic 3:2 landscape sample photograph for a photo-effects editor. A scenic alpine lakeshore in the Italian Dolomites in early autumn: turquoise lake in the lower half reflecting rugged pale gray peaks, rich evergreen and amber larch forest between the water and peaks, a slightly overcast slate-blue sky, few soft low wisps of cloud. A small reddish wooden boathouse tucked into trees toward the left, visually subordinate. See a clear rhythm of broad tonal areas plus fine natural detail; colorful but true-to-life editorial outdoor travel photography, no obvious color grading, no painterly treatment, no illustrations. Balanced exposure and contrast, crisp natural daylight with patches of light over the water and forest. Entire frame is a photograph, landscape orientation. No people, framing, words, letters, signatures, UI, or watermark.
