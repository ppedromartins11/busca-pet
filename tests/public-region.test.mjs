import test from "node:test";
import assert from "node:assert/strict";
import { approximatePublicRegion } from "../src/public-region.js";

test("a apresentação reduz o deslocamento mantendo a região aproximada", () => {
  const lat = -20.4731, lon = -54.6231;
  const original = approximatePublicRegion(lat, lon);
  const local = approximatePublicRegion(lat, lon, { localPresentation: true });
  const distance = (p) => Math.hypot((p.latitude - lat) * 111320,
    (p.longitude - lon) * 111320 * Math.cos(lat * Math.PI / 180));
  assert.deepEqual(local, { latitude: -20.475, longitude: -54.625, radius_m: 900 });
  assert.ok(distance(local) < distance(original));
  assert.ok(distance(local) < 400);
  assert.notEqual(local.latitude, lat);
  assert.notEqual(local.longitude, lon);
});

test("a grade local mantém o ponto escolhido dentro do círculo divulgado", () => {
  for (const lat of [-20.47749, -20.47251, -0.00249, 0.00249, 20.47251]) {
    for (const lon of [-54.62749, -54.62251, -0.00249, 0.00249]) {
      const p = approximatePublicRegion(lat, lon, { localPresentation: true });
      assert.ok(Math.hypot(p.latitude - lat, p.longitude - lon) * 111320 < 400);
      assert.equal(p.radius_m, 900);
    }
  }
});

test("modo remoto mantém o contrato anterior", () => {
  assert.deepEqual(approximatePublicRegion(-20.4731, -54.6231),
    { latitude: -20.47, longitude: -54.62, radius_m: 900 });
});

test("coordenadas inválidas são rejeitadas", () => {
  for (const [lat, lon] of [[NaN, 0], [91, 0], [0, -181], [0, Infinity]]) {
    assert.throws(() => approximatePublicRegion(lat, lon), RangeError);
  }
});
