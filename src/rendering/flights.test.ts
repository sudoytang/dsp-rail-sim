import { expect, test } from "vitest";
import { Vector3 } from "three";
import { Flights } from "./flights";

test("blocking stops emission but lets the last packet reach its original destination", () => {
  const flights = new Flights();
  const start = new Vector3();
  const end = new Vector3(90, 0, 0);
  const geometry = flights.points.geometry;
  flights.update(0, { start, end, color: "#ff0000" }, 1);
  start.x = end.x = 500;
  flights.update(1, null, 1);
  expect(flights.points.visible).toBe(true);
  expect(geometry.getAttribute("position").getX(0)).toBeCloseTo(60);
  flights.update(1.495, null, 1);
  expect(geometry.getAttribute("position").getX(0)).toBeCloseTo(89.7);
  flights.update(1.5, null, 1);
  expect(geometry.drawRange.count).toBe(0);
  expect(flights.points.visible).toBe(false);
});

test("switching orbits preserves the older packet's course and color", () => {
  const flights = new Flights();
  const start = new Vector3();
  flights.update(0, { start, end: new Vector3(90, 0, 0), color: "#ff0000" }, 1);
  flights.update(0.74, { start, end: new Vector3(0, 0, 90), color: "#0000ff" }, 1);
  flights.update(0.75, { start, end: new Vector3(0, 90, 0), color: "#00ff00" }, 1);
  flights.update(1, null, 1);
  const geometry = flights.points.geometry;
  const position = geometry.getAttribute("position");
  const tint = geometry.getAttribute("tint");
  expect(position.getX(0)).toBeCloseTo(60);
  expect(tint.getX(0)).toBe(1);
  const second = geometry.drawRange.count / 2;
  expect(position.getY(second)).toBeCloseTo(15);
  expect(tint.getY(second)).toBe(1);
  flights.update(1.5, null, 1);
  expect(position.getY(0)).toBeCloseTo(45);
  flights.clear();
  expect(flights.points.visible).toBe(false);
});
