---
title: "Office.js 16.0.20807: ribbon visibility goes through the host on Windows and Mac, behind a switch"
seoTitle: "Office.js 16.0.20807: Office.ribbon.requestUpdate and visibility"
description: Office.js 16.0.20807 changes Office.ribbon.requestUpdate on Windows and Mac behind a change gate, adds DynamicRibbon.executeVisibilityUpdates and tightens a domain check whose result is not used.
keywords: Office.js 16.0.20807, Office.ribbon.requestUpdate, RibbonApi 1.1, DynamicRibbon, executeVisibilityUpdates, contextual tabs, Office add-ins, Office.js changelog
date: 2026-12-21
checked: 21 Dec 2026, build 16.0.20807.15210
builds: 16.0.20807.15210
---

Office.js **16.0.20807.15210** finished rolling out on 18 December on both tracks and both endpoints. One documented method changed: `Office.ribbon.requestUpdate`. On production nothing documented was added, removed or changed its signature. Beta got a batch of undocumented Excel members on top.

## `Office.ribbon.requestUpdate`: visibility can now go to the host in one call

This is the second build in a row where `requestUpdate` (RibbonApi 1.1) gets a new body; the [previous one](/notes/excel-allowtexttooverflow-20710) was 16.0.20710. Add-ins call it to show contextual tabs and to enable, disable, show or hide their ribbon controls.

What changed, read from the code of every host file in this build:

- **Before**, `requestUpdate` walked the tabs, groups and controls you passed and set `visible`, `enabled` and `label` on each one separately.
- **Now**, on **Windows and Mac only**, it first checks two things: a change gate named `ValidateCustomTabHasVisibleTopLevelControl` is on for this host, and the host supports `DynamicRibbon` **1.5**. If both are true, the whole update you passed is sent to the host in one call to a new internal method, `executeVisibilityUpdates`, and the per-control `visible` settings are skipped. `enabled` and `label` are still set one by one, as before.
- On the web, iOS and Android, or with the gate off, it works as before.

The gate name suggests that the host now checks your custom tab as a whole, for example that it still has at least one visible control at the top level after the update. That is our reading of the name, not something Microsoft has documented. Neither `@types/office-js` (1.0.618) nor `@types/office-js-preview` (1.0.739) mentions `DynamicRibbon` 1.5 or `executeVisibilityUpdates`.

What this means for you:

- The gate is controlled by Microsoft, not by your code, so the new path can switch on for some users and not others without a new Office.js build.
- If your add-in hides **every** control of a custom tab or group with `requestUpdate`, test it on Windows and Mac. That is the case a check like this would most likely treat differently.
- If ribbon visibility misbehaves only on Windows or Mac from now on, this is the first place to look. [Tell us](mailto:hello@silentship.dev) what you see; we will add it here.

## A stricter domain check that changes nothing yet

`OfficeCore.isHostOriginTrusted` (undocumented) compares the host page's domain with a list of Office Online domains. Before, a domain was accepted if its name merely ended the same way as a listed one, so `evil-officeapps.live.com` would have matched `officeapps.live.com`. Now it must be the listed domain itself or a subdomain of it.

In this build, though, the result of that comparison is not used: on the web the function returns the same value whether a domain matches or not. So add-ins see no change in behaviour today. It looks like groundwork for a later build. If a build starts using the result, the rollout page will show `isHostOriginTrusted` again.

## Everything else

| Track | Change | Member |
|---|---|---|
| both | added | `OfficeCore.DynamicRibbon.executeVisibilityUpdates` (the method above) |
| both | new value | `Excel.ErrorCodes.unsupportedDefinedNameInCallback` |
| both | new body | `OfficeCore.isHostOriginTrusted` (above) |
| production | new body | `Excel.CustomFunctionProxy` |
| beta | added | `Excel.Chartsheet`, `Excel.ChartsheetCollection`, `Workbook.chartsheets`, `Workbook.getActiveChartsheetOrNullObject` |
| beta | added | `Excel.Image.compress`, `Image.getCompressionInfo`, `Workbook.compressPictures`, `Excel.PictureCompressionTarget` |
| beta | added | `Excel.Dashboard.id`, `Excel.UserActivity.conversationId`, `LineageActivityCollection.sendCopilotSuggestion` |
| beta | signature | `Excel.Copilot.sendPrompt` takes 2 parameters instead of 1 |

None of these are documented yet. Beta and production carry the same build number, 16.0.20807.15210, but the beta host files expose more of Excel: chart sheets and picture compression are visible there first. Don't ship code that depends on them.

## How the rollout went

| | Production | Beta |
|---|---|---|
| First seen | 15 Dec, 00:10 UTC | 15 Dec, 00:11 UTC |
| Complete on legacy | 18 Dec, 12:00 UTC | 18 Dec, 10:40 UTC |
| Complete on OneCDN | 18 Dec, 12:30 UTC | 18 Dec, 10:30 UTC |

About **three and a half days** from first sighting to every sampled edge, like the last few builds. Host files were byte-identical on both endpoints.

Full data: [production rollout](/rollouts/prod/16.0.20807.15210) · [beta rollout](/rollouts/beta/16.0.20807.15210) · [`Office.ribbon`](/reference/Office.ribbon).

<!-- subscribe: Get an email when Office.js changes an API your add-in uses. -->

---

*Checked on 21 Dec 2026 against build 16.0.20807.15210. If Microsoft documents DynamicRibbon 1.5, this note will be updated.*
