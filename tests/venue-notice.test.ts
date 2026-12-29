import { describe, expect, it } from "vitest";
import { activeNotice } from "../shared/notice";
import { occurrenceOn } from "../shared/schedule";
import { TEXAS_SEED_VENUES } from "../server/db";

const ids = [
  ["swing-junction-new-braunfels", "2026-12-28", "2027-01-04"],
  ["swing-junction-tuesday-swing-lindy-new-braunfels", "2026-12-29", "2027-01-05"],
] as const;

describe("venue notices", () => {
  for (const [id, closed, reopened] of ids) {
    it(id + " shows the holiday notice through January 4 and skips the closed class", () => {
      const venue = TEXAS_SEED_VENUES.find((v) => v.id === id)!;
      const text = "Closed for the holidays. Classes resume Jan 4, 2027 (4 nights a week).";
      expect(activeNotice(venue, new Date("2026-12-29T04:00:00Z"))).toBe(text);
      // 11:59 PM Central on January 4, already January 5 in UTC.
      expect(activeNotice(venue, new Date("2027-01-05T05:59:00Z"))).toBe(text);
      expect(activeNotice(venue, new Date("2027-01-05T06:00:00Z"))).toBeNull();
      expect(occurrenceOn(venue.schedule, closed)).toBeNull();
      expect(occurrenceOn(venue.schedule, reopened)).toBe("confirmed");
    });
  }

  it("supports notices without an expiration and venues without notices", () => {
    const venue = TEXAS_SEED_VENUES[0];
    expect(activeNotice({ ...venue, notice: undefined, noticeUntil: undefined })).toBeNull();
    expect(activeNotice({ ...venue, notice: "Parking changed", noticeUntil: undefined })).toBe("Parking changed");
  });
});
