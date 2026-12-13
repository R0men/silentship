import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { normalizedSourceHash } from "../src/analysis/fn-hash.js";

/**
 * Guard against a silent data change from a parser upgrade (docs/architecture/api-surface.md, "Body hash and
 * the parser").
 *
 * bodyHash is stored with every reflected version in the private archive (SURFACE_CACHE in pipeline/run.js).
 * The next build is hashed by whatever @babel/parser is installed then; if a new parser builds a different
 * AST, every function of the new build would differ from the stored previous build and show up as
 * "implementation changed" — hundreds of false changes, alerts included. Tests that compare two versions
 * hashed by the same parser cannot see that, so these hashes are pinned.
 *
 * If this test fails after a dependency update, do NOT update the expected values to make it pass. Either
 * keep the old parser, or take the new one deliberately: bump SURFACE_CACHE so every stored version is
 * re-reflected with it, check the diff of a real build against its predecessor, then update the values here.
 */
const PINNED = [
  ["function(e){return this.m(e)}", "42a97ddbb33f165107d36a01f8b1fb3da31ab00e0dd7856b239af59839fb8ba7"],
  ["function n(e,t){var r=e.a;return r?t(r):null}", "4b841f5630f720d24f0b16355e98cc33cb52a4da292b56bc6b188e3bac425581"],
  ["(e,t)=>e+t", "cb2e0ee26ee6c063032f362c1b52cc3d7fc9543e2447a626f36fa99d6b0f1472"],
  ['async function(e){await e.load("values");return e.values}', "f2368200d632bff09fb54a75b9365c2470b9e42fbd5406e03dcc716d08d33939"],
  ["function*(e){yield e}", "29fcb93fb825c4c742d1c687faa8b8ba3fada819d59471090f885a57c56e2b45"],
  ["applyFilter(e){return this._P.applyFilter(e)}", "90f571a68aeac1298e7952b5b932b33859c6d9bed593d00fddb10aa9f7ee9822"],
  ["get values(){return this._V}", "0e3e1a4e911ee6eda7bbd187dd09453fcc9a46e67e15144b8070e6ca907648d4"],
  ["set values(e){this._V=e}", "17142cd8417b8dcc58a34bcc283b0865190f7473fd2809b5e77f385ec01b1b7b"],
  ["class n{constructor(e){this.e=e}run(){return this.e}}", "5ea16397cb77213991eeb0e3478da1a96d45f391ad64ebba5dda2a157749faf1"],
  ["function(e){return e?.a?.[0]??{x:e,y:1}}", "74d871c292a1a0b4c4db59aed76bb2ce57ce0939a7dbcbd6844fa5d090558bed"],
  ["function(e){return`id-${e.id}`+/a+b/g.source}", "e4d959c2ff02618212148e0ac00691081d54ed3f27b7cda3c0dd2e97d0124698"],
  ["function(e){var t={e,n:1_000};return[...e,t]}", "a15e8c28e11e1f931a88343d61546fe549d81e86ce25c43b24437933124b7f80"],
  ["function(e){try{return JSON.parse(e)}catch(t){return null}finally{e=0}}", "e42176cbd2a42f9694c5af343a03d480fd2125a948cd991a01b04f8959f7b80a"],
  ["function(){[native code]}", "e1b00b75a03c9cd0321222ef79910f18efa16e3ce476d6895d511d022576e535"],
];

describe("body hash stays the same across parser updates", () => {
  it("is on the @babel/parser major the stored hashes were made with", () => {
    const { version } = createRequire(import.meta.url)("@babel/parser/package.json");
    // A new major needs the steps in the comment above, not a version bump here alone.
    expect(version.split(".")[0]).toBe("7");
  });

  it.each(PINNED)("%s", (src, hash) => {
    expect(normalizedSourceHash(src)).toBe(hash);
  });
});
