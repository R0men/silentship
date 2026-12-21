---
title: "Microsoft will require the new Office.js URL: what to check before May 2027"
seoTitle: "New Office.js CDN URL required: what to check by May 2027"
description: Microsoft Marketplace will require the officeapis.public.onecdn.static.microsoft Office.js URL. The API code is the same; three defaults can break add-ins.
keywords: Office.js new URL, officeapis.public.onecdn.static.microsoft, appsforoffice.microsoft.com, Microsoft Marketplace, May 2027, MicrosoftAjax, ExecuteFunction, Office.actions.associate, Trusted Types, Office add-ins
date: 2026-12-22
checked: 22 Dec 2026, build 16.0.20807.15210
---

On 10 December Microsoft [announced](https://devblogs.microsoft.com/microsoft365dev/reducing-friction-when-deploying-office-add-ins-to-enterprises-office-js-now-available-on-microsoft/) that add-ins in Microsoft Marketplace will have to load Office.js from a new address:

```html
<!-- old -->
<script src="https://appsforoffice.microsoft.com/lib/1/hosted/office.js"></script>
<!-- new -->
<script src="https://officeapis.public.onecdn.static.microsoft/1/office.js"></script>
```

The change is one line, and the APIs behind it are the same. What differs is three defaults in the loader, and each of them can break an add-in that works today.

## Who has to move, and when

| Your add-in | What Microsoft says |
|---|---|
| New Marketplace submission | The new URL will be required. The post gives no start date |
| Update to an add-in already in Marketplace | The old URL is fine for now; Microsoft plans to require the new one from **May 2027** |
| Sovereign clouds | Keep the currently documented endpoints; new ones will be announced separately |

The post sets no deadline for add-ins deployed outside Marketplace, and it does not say the old URL will be switched off. If you never ship an update, nothing in it forces you to move.

## Is it final this time?

It is a fair question, because the docs have changed their mind twice since September:

| Date | What happened |
|---|---|
| 11 Sep | The docs [switch to the new URL](https://github.com/OfficeDev/office-js-docs-pr/pull/5882) |
| 19 Nov | The docs [go back to the old one](https://github.com/OfficeDev/office-js-docs-pr/pull/5930), no reason given |
| 1 Dec | The docs [return to the new URL](https://github.com/OfficeDev/office-js-docs-pr/pull/5938) |
| 10 Dec | The blog post adds the Marketplace requirement and May 2027 |

A blog post with a date is a stronger signal than a docs edit. The date could still move, but the preparation below is worth doing either way.

## What is different on the new URL

We compared the two production endpoints again on 22 December:

- **Same build** on both, 16.0.20807.15210.
- **Same API code.** The host files we downloaded from both, for Excel, Word, PowerPoint, OneNote and Outlook on several platforms, have the same SHA-256.
- **The loader, `office.js`, differs by two statements:**

```js
isOsfSecurityDefaultsEnabled = true;
osfLoadMsAjax = false;
```

Those two statements are behind all three behaviour changes Microsoft lists. [Our earlier note](/notes/new-office-js-cdn-endpoint) explains how the loader and the host files read them.

## Three things to check

### 1. MicrosoftAjax is no longer there

The old loader brings in `MicrosoftAjax.js`, so its globals have been available whether you asked for them or not. On the new URL, code that uses `Sys.*`, `Type.registerNamespace`, `Function.createDelegate` or `$create` fails. The usual culprit is an old dependency, so search the built bundle as well as your source:

```bash
grep -rnE '\bSys\.|Type\.registerNamespace|Function\.createDelegate|\$create\(' dist/
```

If something turns up, remove the dependency or load your own copy of the library.

### 2. Ribbon buttons need registered handlers

If a manifest command uses `ExecuteFunction`, its handler must be registered:

```js
function onAction(event) {
  // …
  event.completed();
}
Office.actions.associate("onAction", onAction);
```

On the old URL, Office.js also falls back to a global function with that name. On the new one it does not, and the button does nothing.

Don't assume you dealt with this years ago. Microsoft [first announced the rule](https://devblogs.microsoft.com/microsoft365dev/announcing-changes-to-office-add-ins-executefunction-commands/) with a deadline of 30 October 2022, but the fallback is still in the code served today. An add-in that missed that deadline may have kept working ever since.

### 3. Trusted Types and CSP

The new loader creates a Trusted Types policy named `officejs`. If your page has no Content Security Policy, there is probably nothing to do. If it has a strict one:

- allow `https://officeapis.public.onecdn.static.microsoft` in `script-src`;
- if you restrict policy names with `trusted-types`, add `officejs`;
- if your add-in signs users in through Office.js, check whether it needs `https://alcdn.msauth.net`. The policy explicitly permits one MSAL script from there, and a [comment under Microsoft's post](https://devblogs.microsoft.com/microsoft365dev/reducing-friction-when-deploying-office-add-ins-to-enterprises-office-js-now-available-on-microsoft/) asks for this to be documented.

Networks with their own allow list need `*.static.microsoft`. Microsoft says those that follow its Microsoft 365 guidance already have it.

## How to move

1. Run the search above and register every `ExecuteFunction` handler. Both fixes work on the old URL too, so you can ship them now, separately from the switch.
2. Change the URL in a test build, on **every** page that loads Office.js. The function file (often `commands.html`) and dialog pages are easy to forget.
3. Test on each platform you support: opening the task pane, every ribbon button, dialogs, sign-in.
4. Release it. If something breaks, going back is the same one-line change for as long as your update is still accepted with the old URL.

Changing only the `<script>` tag is enough to move everything: the loader fetches the rest of Office.js from wherever it was loaded itself.

## What we are watching

[silentship](/) samples both URLs every 10 minutes and compares the builds they serve. If the two loader statements change on either of them, for example if the old URL gets the new defaults too, subscribers get a **High** alert.

<!-- subscribe: Get an email if the loader's defaults change on either URL. -->

---

*Checked on 22 Dec 2026 against build 16.0.20807.15210. The loader behaviour is read from the code, not tested in every Office host. Not affiliated with Microsoft. If Microsoft changes the date or the requirements, this note will be updated.*
