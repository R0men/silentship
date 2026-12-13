import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { appOf } from "../src/analysis/apps.js";
import { diffReflections } from "../src/analysis/diff.js";
import { extractSurfaceIsolated, targetArgs } from "../src/analysis/surface-runner.js";
import { extractHostSurface, OUTLOOK_ITEMS } from "../src/analysis/surface.js";
import { hostReflection, SURFACE_CACHE, surfaceKey } from "../src/pipeline/run.js";

/**
 * Synthetic stand-ins, no CDN code: a loader, office_strings.js, and a host file shaped like Outlook's, whose
 * whole API is defined inside OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM and only
 * exists once a host calls it.
 */
const LOADER = `
var OSF = OSF || {};
OSF.AppName = { Excel: 1, OutlookWebApp: 2, Outlook: 3, OutlookIOS: 4, OutlookAndroid: 5 };
OSF.DDA = { AsyncMethodNames: { GetAccessTokenAsync: { id: "GetAccessTokenAsync", displayName: "getAccessTokenAsync" } } };
var Microsoft = { Office: { WebExtension: { EventType: { DocumentSelectionChanged: "documentSelectionChanged" } } } };
var Office = Microsoft.Office.WebExtension;
Office.loaderOnly = function (a) { return a; };
`;

/** As the real file: without MicrosoftAjax it fills a namespace it never creates. */
const STRINGS = `Strings.OfficeOM = function () {};
Strings.OfficeOM.L_InvalidCoercion = "Invalid coercion type.";`;

const outlookHost = ({ subjectSetAsync = "function (s, o, c) { return [s, o, c]; }", failInit = false } = {}) => `
OSF.InitializationHelper = function () {};
OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM = function (appContext, appReady) {
  if (${failInit}) throw new Error("host did not answer");
  var invalidCoercion = Strings.OfficeOM.L_InvalidCoercion;
  Microsoft.Office.WebExtension.MailboxEnums = {
    ItemType: { Message: "message", Appointment: "appointment" },
    RecipientType: { User: "user", DistributionList: "distributionList" }
  };
  Office.cast = { item: { toMessageRead: function (i) { return i; } } };
  var data = null;
  function makeItem() {
    switch (data.itemType) {
      case 1: return { itemType: "message", subject: data.subject, body: { getAsync: function (c, o, cb) { return [c, o, cb]; } },
                       displayReplyForm: function (f) { return f; } };
      case 2: return { itemType: "appointment", start: data.start, body: { getAsync: function (c, o, cb) { return [c, o, cb]; } } };
      case 4: return { itemType: "message", subject: { getAsync: function (o, c) { return [o, c]; }, setAsync: ${subjectSetAsync} },
                       saveAsync: function (o, c) { return [o, c]; } };
      case 5: return { itemType: "appointment", location: { setAsync: function (l, o, c) { return [l, o, c]; } } };
    }
  }
  function AppOm(context, wnd, ready) {
    var self = this;
    this.officeAppContext = context;
    this.targetWindow = window;
    this.appReadyCallback = ready;
    this.initialize = function (d) { data = d; self.initialData = d; self.item = makeItem(); };
    this.onInitialDataResponse = function (err, d) {
      self.initialize(d);
      // Like the real mailbox: members are defined once, non-configurable.
      Object.defineProperties(self, {
        getCallbackTokenAsync: { value: function (o, c) { return [o, c, invalidCoercion]; } },
        convertToRestId: { value: function (id, v) { return id; } },
        userProfile: { value: { emailAddress: d.emailAddress } }
      });
      if (context.get_appName() === OSF.AppName.OutlookWebApp) {
        Object.defineProperty(self, "webOnly", { value: function () {} });
      }
    };
  }
  OSF.DDA.OutlookAppOm = AppOm;
  appContext.appOM = new AppOm(appContext, window, appReady);
};
`;

const EXCEL_HOST = `
OSF.InitializationHelper = function () {};
OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM = function () { Office.excelInit = function () {}; };
var Excel = { Range: function Range() {} };
Excel.Range.prototype.getCell = function (r, c) { return [r, c]; };
`;

const file = (filename, source) => ({ filename, source });
const loader = file("office.js", LOADER);
const strings = file("office_strings.js", STRINGS);
const reflect = (host, opts = { strings, outlook: "web" }) => extractHostSurface(loader, file("outlook-web-16.01.js", host), undefined, opts);

describe("Outlook host files: init-time API", () => {
  const { surface, error } = reflect(outlookHost());

  it("runs the init as an Outlook host would and reflects what it defines", () => {
    expect(error).toBeNull();
    expect(surface["Office.MailboxEnums.ItemType"]).toEqual({ kind: "enum", values: { Appointment: "appointment", Message: "message" } });
    expect(surface["Office.cast.item.toMessageRead"]).toMatchObject({ kind: "function", arity: 1 });
    expect(surface["OSF.DDA.OutlookAppOm"]).toBeUndefined(); // OSF is not a root; the mailbox is
  });

  it("reflects the mailbox under Office.context.mailbox", () => {
    expect(surface["Office.context.mailbox.getCallbackTokenAsync"]).toMatchObject({ kind: "function", arity: 2 });
    expect(surface["Office.context.mailbox.convertToRestId"]).toMatchObject({ kind: "function", arity: 2 });
    expect(surface["Office.context.mailbox.userProfile.emailAddress"]).toEqual({ kind: "value", type: "undefined" });
  });

  it("leaves out what is ours or not API: stub data, our callback, the window, the item", () => {
    for (const key of ["item", "initialData", "appReadyCallback", "targetWindow", "officeAppContext"]) {
      expect(Object.keys(surface).filter((p) => p.startsWith(`Office.context.mailbox.${key}`))).toEqual([]);
    }
  });

  it("reflects the item of every mode under its @types/office-js name", () => {
    expect(OUTLOOK_ITEMS.map(([name]) => name)).toEqual([
      "Office.MessageRead",
      "Office.AppointmentRead",
      "Office.MessageCompose",
      "Office.AppointmentCompose",
    ]);
    expect(surface["Office.MessageRead.body.getAsync"]).toMatchObject({ kind: "function", arity: 3 });
    expect(surface["Office.MessageRead.displayReplyForm"]).toMatchObject({ kind: "function", arity: 1 });
    expect(surface["Office.AppointmentRead.body.getAsync"]).toMatchObject({ kind: "function", arity: 3 });
    expect(surface["Office.MessageCompose.subject.setAsync"]).toMatchObject({ kind: "function", arity: 3 });
    expect(surface["Office.AppointmentCompose.location.setAsync"]).toMatchObject({ kind: "function", arity: 3 });
    // Read and compose are different objects even where they share a name.
    expect(surface["Office.MessageRead.subject"]).toEqual({ kind: "value", type: "undefined" });
    expect(surface["Office.MessageCompose.subject"]).toEqual({ kind: "namespace" });
  });

  it("still subtracts what the loader defines on its own", () => {
    expect(surface["Office.loaderOnly"]).toBeUndefined();
    expect(surface["OSF.DDA.AsyncMethodNames.GetAccessTokenAsync"]).toBeUndefined();
  });

  it("initializes as the platform's app: web-only members appear on web only", () => {
    expect(surface["Office.context.mailbox.webOnly"]).toBeDefined();
    const win32 = reflect(outlookHost(), { strings, outlook: "win32" }).surface;
    expect(win32["Office.context.mailbox.webOnly"]).toBeUndefined();
    expect(win32["Office.context.mailbox.getCallbackTokenAsync"]).toBeDefined();
  });

  it("gives identical JSON on every run", () => {
    expect(JSON.stringify(reflect(outlookHost()))).toBe(JSON.stringify(reflect(outlookHost())));
  });

  it("does nothing for a file that is not Outlook, whatever its code has", () => {
    const plain = reflect(outlookHost(), {});
    expect(plain.error).toBeNull();
    expect(Object.keys(plain.surface).filter((p) => /MailboxEnums|mailbox|Message|Appointment|cast/.test(p))).toEqual([]);
    const excel = extractHostSurface(loader, file("excel-web-16.00.js", EXCEL_HOST));
    expect(excel.surface["Office.excelInit"]).toBeUndefined();
    expect(excel.surface["Excel.Range.getCell"]).toMatchObject({ kind: "function", arity: 2 });
  });

  it("reports an init that cannot finish without office_strings.js, keeping what it defined", () => {
    const r = reflect(outlookHost(), { outlook: "web" });
    expect(r.error).toMatch(/^outlook init: /);
    expect(Object.keys(r.surface).some((p) => p.startsWith("Office.MessageRead"))).toBe(false);
  });
});

describe("Outlook diffs", () => {
  const good = reflect(outlookHost());

  it("a version diffed against itself is empty", () => {
    expect(diffReflections(good, reflect(outlookHost())).changes).toEqual([]);
  });

  it("reports a real change in an item member", () => {
    const changed = reflect(outlookHost({ subjectSetAsync: "function (s, o) { return [s, o]; }" }));
    const { changes, note } = diffReflections(good, changed);
    expect(note).toBeNull();
    expect(changes.map((c) => [c.path, c.kind])).toEqual([["Office.MessageCompose.subject.setAsync", "arityChanged"]]);
  });

  it("an init that fails on the new side is not 'everything removed'", () => {
    const broken = reflect(outlookHost({ failInit: true }));
    expect(broken.error).toMatch(/outlook init: Error: host did not answer/);
    const { changes, note } = diffReflections(good, broken);
    expect(changes.filter((c) => c.kind === "removed")).toEqual([]);
    expect(note).toMatch(/could not be fully reflected/);
  });

  it("an init that failed on the old side is not 'everything added'", () => {
    const { changes, note } = diffReflections(reflect(outlookHost({ failInit: true })), good);
    expect(changes.filter((c) => c.kind === "added")).toEqual([]);
    expect(note).toMatch(/additions not reported/);
  });
});

describe("Outlook in the isolated worker", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "outlook-surface-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name, source) => {
    const p = path.join(dir, name);
    writeFileSync(p, source);
    return p;
  };

  it("reads office_strings.js only when it is passed, and gets the same surface as in-process", async () => {
    const target = {
      loader: write("office.js", LOADER),
      host: write("outlook-web-16.01.js", outlookHost()),
      strings: write("office_strings.js", STRINGS),
      outlook: "web",
    };
    const { surface, error } = await extractSurfaceIsolated(target);
    expect(error).toBeNull();
    expect(surface).toEqual(reflect(outlookHost()).surface);
  }, 60_000);

  it("passes the platform and the strings file on, and refuses anything that is not a platform name", () => {
    const { args, files } = targetArgs({ loader: "/a/office.js", host: "/a/h.js", strings: "/a/s.js", outlook: "ios" });
    expect(files).toEqual(["/a/office.js", "/a/h.js", "/a/s.js"]);
    expect(args).toEqual(["--host", "/a/office.js", "/a/h.js", "--strings", "/a/s.js", "--outlook", "ios"]);
    expect(targetArgs({ loader: "/a/office.js", host: "/a/h.js" }).args).toEqual(["--host", "/a/office.js", "/a/h.js"]);
    expect(() => targetArgs({ loader: "/a", host: "/b", outlook: "--allow-fs-read=/" })).toThrow();
  });
});

describe("Outlook in the pipeline", () => {
  const sha = "a".repeat(64);
  const loaderSha = "b".repeat(64);
  const stringsSha = "c".repeat(64);

  it("reflects a host file as Outlook by its name in the loader's map only", () => {
    expect(hostReflection({ role: "host", hostType: "outlook", hostPlatform: "ios" }, stringsSha)).toEqual({ outlook: "ios", stringsSha });
    expect(hostReflection({ role: "host", hostType: "excel", hostPlatform: "web" }, stringsSha)).toBeNull();
    expect(hostReflection({ role: "loader" }, stringsSha)).toBeNull();
  });

  it("keys the cache by platform and strings too; other files keep their key", () => {
    expect(SURFACE_CACHE).toBe("surfaces/v3");
    expect(surfaceKey(sha, "host", loaderSha)).toBe(`${sha}@bbbbbbbbbbbb`);
    expect(surfaceKey(sha, "loader", null)).toBe(sha);
    expect(surfaceKey(sha, "host", loaderSha, { outlook: "web", stringsSha })).toBe(`${sha}@bbbbbbbbbbbb+outlook-web-cccccccccccc`);
    expect(surfaceKey(sha, "host", loaderSha, { outlook: "mac", stringsSha: null })).toBe(`${sha}@bbbbbbbbbbbb+outlook-mac-nostrings`);
  });
});

describe("appOf: Outlook", () => {
  it("puts the mailbox, its items and the Outlook-only types under Outlook", () => {
    for (const p of [
      "Office.context.mailbox.getCallbackTokenAsync",
      "Office.MessageRead.body.getAsync",
      "Office.MessageCompose",
      "Office.AppointmentRead.start",
      "Office.AppointmentCompose.location.setAsync",
      "Office.MailboxEnums.ItemType",
      "Office.cast.item.toMessageRead",
      "Office.SeriesTime.getStartDate",
      "Office.OutlookBase.SeriesTimeJsonConverter",
    ]) {
      expect(appOf(p), p).toBe("Outlook");
    }
  });

  it("leaves the shared API in Common", () => {
    for (const p of ["Office.context.document", "Office.CoercionType", "Office.MessageReader", "Office.castle", "OSF.DDA.AsyncMethodNames"]) {
      expect(appOf(p), p).toBe("Common");
    }
  });
});
