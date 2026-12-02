import { describe, expect, it } from "vitest";
import { changedPropertyFields } from "./model";

describe("property edits from a stale form", () => {
  it("preserves fields corrected by another editor while sending the changed field", () => {
    const opened = { landArea: 1080, description: "texto antigo", area: 0 };
    const current = { ...opened, area: 153 };
    expect(changedPropertyFields(current, opened)).toEqual({ area: 153 });
  });
});
