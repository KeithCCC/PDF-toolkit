# Koharu PDF icon

The production icon uses the user's selected middle variant: tall, thinner PDF letters stamped over the Koharu dandelion. The old badge design below is historical.

Production source: `koharu-pdf-final.png`. Reference selected by the user: `koharu-pdf-selected-review.png`. The production edit repairs background/alpha damage while preserving the selected stamp composition. Generated image result: `C:/Users/chien/.codex/generated_images/01a0c420-6273-7a92-9c5f-882872d7bc49/exec-2a345f6e-68a6-451a-b009-b53f11d64622.png`.

Generate Windows assets with `npx tauri icon assets/branding/koharu-pdf-final.png --output output/verification/msix/final-icons`. MSIX build uses this source automatically. The ICO and UI PNG are copied to `src-tauri/icons/icon.ico` and `public/koharu-pdf.png`.

## Historical initial badge version

- Reference: `C:/Development/projects/rust-text-editor/src-tauri/icons/icon-source.png`
- Edited source: `koharu-pdf-source.png` (generated with the built-in image editing tool)
- Windows asset: `src-tauri/icons/icon.ico`
- UI asset: `public/koharu-pdf.png`

Generation prompt:

> Edit the supplied Koharu app icon, preserve the original square 1024x1024 composition, yellow dandelion, green leaves, three flying white seeds, outlines, shading and gray background exactly as closely as possible. Only add an overlay badge centered at the bottom: a wide dark navy blue rounded rectangle across the lower leaf/stem region, from about x=170 to x=854 and y=785 to y=985. Put the exact uppercase text 'PDF' in large bold white sans-serif letters, centered in this badge. High contrast, easily readable at Windows app icon sizes. The overlay must be on top of the existing icon at the bottom, not below the canvas. No other text, no changes to the main flower or seeds. Single finished app icon, full square image, no mockup, no external padding. Save the generated edited image.

Regenerate platform formats with `npx tauri icon assets/branding/koharu-pdf-source.png --output output/verification/branding-icons`, then copy `icon.ico` to the Windows asset path and `128x128.png` to the UI asset path.
