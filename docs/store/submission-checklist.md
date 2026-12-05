# Submission checklist

## Confirmed
- Product display name: Koharu PDF
- Identity: DailyAILab.KoharuPDF
- Publisher: CN=A9AE2965-A388-477D-A02E-CE0058BE1D00
- Publisher display name: Daily AI Lab
- x64 MSIX, ja-JP/en-US resources, isolated test identity
- User-selected middle PDF stamp icon, repaired production source

## Owner information pending
- Verify Koharu PDF name reservation in Partner Center
- Free/paid, pricing and distribution markets
- Public support contact/URL and privacy-policy URL; draft files are not public URLs
- App category, age rating/questionnaire and any regulatory declarations

## Release gates
- Prepared update: app 1.1.1, MSIX 1.1.1.0. Confirm the current package version in Partner Center. See [1.1.1 upload instructions](1.1.1/UPLOAD.md).
- Final artifact path/bytes/SHA256 from output/msix/Store/artifact.json
- Signed test install, launch, real Explorer 2/20/100 selection
- Update, uninstall, reinstall, NSIS coexistence and migration
- Clean x64 Windows baseline and minimum OS validation
- WebView2 absent/offline behavior, Office present/absent
- Keyboard, Narrator, 100/150/200% display scale, high contrast
- License inventory and package content review
- WACK against the exact final package; archive report
- Final ja/en screenshots and listing text: prepared for 1.1.0 in `output/releases/1.1.0`; sources in `docs/store/1.1.0`.
- Public URL validation and owner approval to submit

Official references checked 2026-09-22:
- [Listing information](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info): description and at least one screenshot are required; provide both supported listing languages.
- [WebView2 distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution): clients need Runtime; do not infer its presence from browser installation.

No submission or publication has been performed.
