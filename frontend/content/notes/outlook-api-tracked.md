---
title: "Outlook's Office.js API only exists after the host starts it, and what that hid"
seoTitle: "Outlook add-ins: tracking the Office.js mailbox API on the CDN"
description: Outlook host files build Office.context.mailbox and the item objects only when Outlook initializes an add-in. silentship now runs that step, and the files show gated preview code and differences between platforms.
keywords: Outlook add-ins, Office.context.mailbox, Office.MessageCompose, Office.MailboxEnums, Mailbox requirement set, Office.js CDN, Outlook web, Outlook iOS, Outlook Android, body.pictures, Sys.FeatureNotEnabled
date: 2026-12-13
checked: 13 Dec 2026, outlook-web-16.01.js 16.0.20410.15200
---

A user wrote in that silentship "doesn't seem to track Outlook". They were right. The Outlook files on the CDN were sampled every ten minutes like the others, and their rollouts were recorded. But every Outlook rollout read as **0 API changes**, and the Outlook filter on [/reference](/reference) was close to empty.

## Why the Outlook API was invisible

For Excel, Word and PowerPoint, silentship runs the host file in an isolated sandbox and lists every namespace, class and member that loading the file defines. Excel defines `Excel.Range` when it loads. Outlook does not.

All of Outlook's API is built inside one method that the host calls when an add-in starts: `OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM`. That covers `Office.MailboxEnums`, the mailbox, the item for each mode, and `Office.cast.item`. Before that call, `outlook-web-16.01.js` defines only what every host shares: `Office.auth`, `OSF.DDA.AsyncMethodNames` and about 40 other paths. Nothing failed, so nothing looked wrong.

## What changed

For an Outlook file, the sandbox now does what Outlook does when it starts an add-in, using placeholder data instead of a real mailbox:

1. It loads `office_strings.js`, as the loader would.
2. It calls the init as Outlook on that platform: web, Windows, Mac, iOS or Android.
3. It hands the mailbox its initial data, then builds the item for each mode.

The mailbox is listed as `Office.context.mailbox`. The items are listed under the names `@types/office-js` uses, so each member gets its GA or preview status and its Mailbox requirement set:

- `Office.MessageRead`
- `Office.MessageCompose`
- `Office.AppointmentRead`
- `Office.AppointmentCompose`

A file now shows about 430–450 Outlook paths instead of 23–45. About 345 of them match documented GA members.

Older Outlook rollouts keep their "0 API changes", and `/reference` fills in as Outlook files change.

## What the current files show

Outlook's files don't follow the Office.js build that Excel and Word move to every few weeks. The same versions are on production and beta today:

| Files | Build | API version |
|---|---|---|
| web, Windows (`outlook-win32-16.02.js`) | 16.0.20410.15200 | August 2026 |
| Mac | 16.0.19322.15022 | December 2025 |
| iOS, Android | 16.0.18526.15010 | July 2025 |

**Production and beta are not the same file.** On the production endpoint, these functions exist on the item but throw `Sys.FeatureNotEnabled` ("only enabled on the beta api endpoint") before doing anything:

- `item.display.body.setAsync`
- `item.display.subject.setAsync`
- the `item.body.pictures` methods: `getAllAsync`, `getByIdAsync`, `getAsBase64Async`, `deleteAsync`, `scrollToAsync`

The beta files don't have that check. This is also why the ordinary `body.setAsync` and `subject.setAsync` read as different code between the two endpoints: they share an implementation with the `display` variants.

**`body.pictures` is undocumented.** It is in neither `@types/office-js` nor `@types/office-js-preview`. It appears only in the web and Windows files, in compose mode, together with two enums: `MailboxEnums.PictureChangedStatus` and `MailboxEnums.SourceType`. Don't build on it yet. Do watch it.

**The mobile files are older.** The iOS and Android files don't contain these:

- `mailbox.loadItemByIdAsync` (Mailbox 1.15). The Mac file doesn't contain it either.
- `MailboxEnums.TokenStatus` (Mailbox 1.16)

If your add-in calls these on mobile, check the requirement set first. On these clients the CDN code doesn't have them at all.

<!-- subscribe: Get an email when Office.js changes an API your add-in uses. Outlook changes join the emails once the first Outlook releases have been checked on the site. -->

## What is still out of reach

- **Values come from the host.** The subject, the user's address and the server URLs are placeholder data here, so only whether a member exists and its code are compared.
- **The client decides what it supports.** Which members a mode really offers on a given Outlook client is up to that client; the CDN file only defines them.
- **One 2016 file still isn't covered.** The Outlook 2016 file (16.0.6807) builds its mailbox another way, and is still listed without its init.
- **The desktop apps are invisible.** Behaviour inside classic or new Outlook for Windows never passes through the CDN, so no CDN monitor can see it.
