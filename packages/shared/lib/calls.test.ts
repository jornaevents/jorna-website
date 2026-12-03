import { describe, expect, it } from "vitest";
import { canCall, formatCallTime } from "./calls";

describe("canCall", () => {
  const thread = { vendor_id: "v1", members: [{}, {}], has_inquiry: true };
  it("needs one vendor, two people and the client's inquiry", () => {
    expect(canCall(thread)).toBe(true);
    expect(canCall({ ...thread, has_inquiry: false })).toBe(false);
    expect(canCall({ ...thread, has_inquiry: undefined })).toBe(false);
    expect(canCall({ ...thread, vendor_id: null })).toBe(false);
    expect(canCall({ ...thread, members: [{}, {}, {}] })).toBe(false);
    expect(canCall({ vendor_id: "v1", member_count: 2, has_inquiry: true })).toBe(true);
    expect(canCall(null)).toBe(false);
  });
});

describe("formatCallTime", () => {
  it("reads like a phone's call timer", () => {
    expect(formatCallTime(0)).toBe("0:00");
    expect(formatCallTime(42.7)).toBe("0:42");
    expect(formatCallTime(725)).toBe("12:05");
    expect(formatCallTime(3729)).toBe("1:02:09");
  });
});
