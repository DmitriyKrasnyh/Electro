import assert from "node:assert/strict"
import { kopecks, snapPoint, lineLength, isoDayIndex, dayString } from "../src/lib/metrics.ts"
assert.equal(kopecks(1.235, 10), 1235n)
assert.equal(kopecks(0.005, 1), 1n)
assert.equal(kopecks(3, 0.1), 30n)
assert.equal(isoDayIndex("2028-03-01") - isoDayIndex("2028-02-01"), 29)
assert.equal(dayString(isoDayIndex("2027-01-01") - 1), "2026-12-31")
assert.equal(
  lineLength(
    [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 20 },
    ],
    2,
  ),
  0.7,
)
const origin = { x: 5, y: 5 }
const snapped = snapPoint({ x: 48, y: 22 }, origin, 2, 45)
assert.ok(Math.abs(snapped.x - 5 - (snapped.y - 5) * 2) < 0.001)
assert.equal(snapPoint({ x: 97, y: 10 }, origin, 2, 90).y, 5)
assert.equal(snapPoint({ x: 98, y: 96 }, { x: 90, y: 90 }, 1, 90).x, 100)
console.log("Геометрия, границы месяца и округление сумм проверены")

import { purchases } from "../src/lib/purchases.ts"
const supplies = [
  { id: "a", left: 1.2, minimum: 3 },
  { id: "b", left: 2, minimum: 0 },
]
const request = (quantity, state = "open") => ({ material: "a", state, quantity })
const [buy] = purchases(supplies, [
  request(0.7, "ordered"),
  request(0.4),
  request(0.2),
  request(3, "received"),
  request(5, "cancelled"),
])
assert.equal(buy.need, 1.1)
assert.equal(buy.missing, 0.5)
assert.equal(purchases(supplies, [request(3)])[0].need, 3)
assert.equal(purchases(supplies, [request(2, "ordered")])[0].need, 0)
assert.equal(purchases(supplies, []).length, 1)
