# JamOS-XR-PWA-Preview
Isolated GitHub Pages preview for JamOS XR PWA installation and device validation.

## XR Browser layout pass

The preview applies `tools/apply-xr-browser-layout.mjs` to the assembled
`feature/handheld-portrait` distribution. Neither source branch nor production
repository is edited. Integration stops if an upstream anchor is ambiguous.

`preview-overrides/xr-browser-layout.mjs` connects Quest Browser presentation
requests to the existing viewport coordinator. It owns measured vertical shell
bands for utilities, audio, compact playlist, title, badge, and HUD. An expanded
playlist overlays the stationary title; search and modal surfaces retain their
own placement. Scoped styles and geometry observers are released at immersive
takeover. The existing input director, ray mapping and camera projection remain
the interaction authorities; the layout report includes their live diagnostics.

Welcome composition reserves independent bands in the approved order: portfolio
title, greeting artwork, JamOS logo, name controls, and the complete orb/ripple
entrance. The scene uses the existing entrance camera fit. Small panels scroll
instead of overlapping essential controls. Existing reveal timing, texture
presenters, BIOS selection, audio and name submission remain in place.

The deployment gate runs geometry checks, source regression tests, and Chromium
tests using the source's authored welcome CSS. Browser fixtures exercise actual
clicks and layout ownership; they do not emulate physical Quest controller rays
or render the complete WebGL application. Hardware acceptance still requires
Quest Browser checks of all sections, search, media, and immersive return.

Diagnostics: `__JAMOS_XR_BROWSER_LAYOUT_REPORT__()` for shell and input state;
`__JAMOS_VIEWPORT_REPORT__()` for coordinator and projection validation.
