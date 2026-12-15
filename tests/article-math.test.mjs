import assert from "node:assert/strict";
import test from "node:test";

import { splitMath } from "../src/article-math.ts";

const math = (tex, display = false) => ({ kind: "math", tex, display });
const text = (value) => ({ kind: "text", text: value });

test("splits inline and display formulas out of text", () => {
  assert.deepEqual(splitMath("$x_n$：系统在第 $n$ 次迭代"), [math("x_n"), text("：系统在第 "), math("n"), text(" 次迭代")]);
  assert.deepEqual(splitMath("$$ x_{n+1}=r x_n(1-x_n) $$"), [math("x_{n+1}=r x_n(1-x_n)", true)]);
  assert.deepEqual(splitMath("容忍的最大预测误差为 $\\Delta$，那么"), [text("容忍的最大预测误差为 "), math("\\Delta"), text("，那么")]);
});

test("an escaped dollar sign does not end or start a formula", () => {
  assert.deepEqual(splitMath("$\\text{\\$}$ ok"), [math("\\text{\\$}"), text(" ok")]);
  assert.deepEqual(splitMath("$$ a \\$ b $$"), [math("a \\$ b", true)]);
  assert.deepEqual(splitMath("pay \\$5 or \\$6 now"), [text("pay \\$5 or \\$6 now")]);
  assert.deepEqual(splitMath("$a\\\\$ b"), [math("a\\\\"), text(" b")]);
});

test("an escaped trailing space stays part of the formula", () => {
  assert.deepEqual(splitMath("$a\\ $"), [math("a\\ ")]);
  assert.deepEqual(splitMath("$$ a \\ $$"), [math("a \\ ", true)]);
});

test("backslash runs before an opening dollar escape it only when odd", () => {
  assert.deepEqual(splitMath("\\\\$x$"), [text("\\\\"), math("x")]);
  assert.deepEqual(splitMath("\\\\$$x$$"), [text("\\\\"), math("x", true)]);
  assert.deepEqual(splitMath("\\$x$"), [text("\\$x$")]);
  assert.deepEqual(splitMath("\\\\\\$x$"), [text("\\\\\\$x$")]);
});

test("leaves prices and lone dollar signs as text", () => {
  assert.deepEqual(splitMath("costs $5 and $10 today"), [text("costs $5 and $10 today")]);
  assert.deepEqual(splitMath("a $ b"), [text("a $ b")]);
});
