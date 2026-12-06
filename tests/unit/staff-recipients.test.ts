import { describe, expect, it } from "vitest";

import { staffRecipientEmails } from "@/server/staff-recipients";

describe("staffRecipientEmails", () => {
  it("drops blanks and trims addresses", () => {
    expect(
      staffRecipientEmails([" owner@example.com ", null, "", undefined]),
    ).toEqual(["owner@example.com"]);
  });

  it("dedupes an owner who also styles, ignoring case", () => {
    expect(
      staffRecipientEmails(["Owner@example.com", "owner@example.com"]),
    ).toEqual(["Owner@example.com"]);
  });

  it("keeps distinct recipients in order", () => {
    expect(
      staffRecipientEmails([
        "owner@example.com",
        "maya@example.com",
        "owner@example.com",
      ]),
    ).toEqual(["owner@example.com", "maya@example.com"]);
  });
});
