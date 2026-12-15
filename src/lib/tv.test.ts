import assert from "node:assert/strict";
import { test } from "node:test";
import { type Box, pickNext } from "./tv.ts";

const box = (left: number, top: number, w = 100, h = 60): Box => ({ left, top, right: left + w, bottom: top + h });

test("pickNext moves to the adjacent card in a row", () => {
  const row = [box(0, 0), box(110, 0), box(220, 0)];
  assert.equal(pickNext(row[1], row, "right"), 2);
  assert.equal(pickNext(row[1], row, "left"), 0);
  assert.equal(pickNext(row[2], row, "right"), -1);
});

test("pickNext prefers the aligned item in the next row over a nearer misaligned one", () => {
  const from = box(300, 0);
  const candidates = [box(0, 70), box(310, 120), box(600, 70)];
  assert.equal(pickNext(from, candidates, "down"), 1);
  assert.equal(pickNext(from, candidates, "up"), -1);
});

test("pickNext reaches a full-width header from any card below it", () => {
  const header = box(0, 0, 1000, 50);
  assert.equal(pickNext(box(800, 200), [header, box(0, 400)], "up"), 0);
});
