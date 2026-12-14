import { place } from "./Tip";

const view = { width: 1000, height: 700 };
const box = { width: 300, height: 120 };
const marker = (left: number, top: number) => ({ left, top, width: 14, height: 16 });

describe("where a help tip goes", () => {
  it("centred under its marker with a gap", () => {
    expect(place(marker(493, 100), box, view)).toEqual({ left: 350, top: 122 });
  });

  it("stays inside the window at the left and right edges", () => {
    expect(place(marker(20, 100), box, view).left).toBe(8);
    expect(place(marker(980, 100), box, view).left).toBe(1000 - 300 - 8);
  });

  it("goes above its marker near the bottom of the window", () => {
    expect(place(marker(493, 650), box, view).top).toBe(650 - 6 - 120);
  });

  it("in a window too short for either, shows as much as fits", () => {
    expect(place(marker(493, 60), box, { width: 1000, height: 150 }).top).toBe(150 - 120 - 8);
  });
});
