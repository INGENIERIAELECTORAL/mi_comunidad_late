import { test } from "node:test";
import assert from "node:assert/strict";
import { isCaptureId, newCaptureId } from "@/lib/domain/capture-id";

test("acepta UUID v4 y rechaza cualquier otra forma", () => {
  assert.ok(isCaptureId("3f2504e0-4f89-41d3-9a0c-0305e82c3301"));
  assert.ok(isCaptureId("3F2504E0-4F89-41D3-9A0C-0305E82C3301"));
  assert.ok(!isCaptureId("3f2504e0-4f89-11d3-9a0c-0305e82c3301"), "versión 1 no es válida");
  assert.ok(!isCaptureId("3f2504e0-4f89-41d3-0a0c-0305e82c3301"), "variante inválida");
  assert.ok(!isCaptureId("no-es-uuid"));
  assert.ok(!isCaptureId(""));
  assert.ok(!isCaptureId(null));
  assert.ok(!isCaptureId(123));
});

test("cada captura nueva obtiene un identificador distinto", () => {
  const ids = new Set(Array.from({ length: 500 }, () => newCaptureId()));
  assert.equal(ids.size, 500);
  for (const id of ids) assert.ok(isCaptureId(id));
});
