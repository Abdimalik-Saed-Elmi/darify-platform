import { describe, expect, it } from "vitest";
import { planAutomatedSends } from "./automated-message-plan";

const PHONE = "+252616666886";

describe("planAutomatedSends", () => {
  const dedupeKey = (recipientKey: string) => `maint_created:r1:${recipientKey}`;

  it("plans one send per enabled channel with a contact", () => {
    const plan = planAutomatedSends({
      recipients: [{ key: "u1", email: "a@x.co", phone: PHONE }],
      channels: { email: true, sms: true },
      dedupeKey,
      alreadySent: new Set(),
    });
    expect(plan).toEqual([
      { channel: "EMAIL", to: "a@x.co", recipientKey: "u1", dedupeKey: "maint_created:r1:u1" },
      { channel: "SMS", to: PHONE, recipientKey: "u1", dedupeKey: "maint_created:r1:u1" },
    ]);
  });

  it("skips disabled channels and missing contacts", () => {
    const plan = planAutomatedSends({
      recipients: [
        { key: "u1", email: "a@x.co", phone: PHONE },
        { key: "u2", email: null, phone: "  " },
      ],
      channels: { email: false, sms: true },
      dedupeKey,
      alreadySent: new Set(),
    });
    expect(plan.map((p) => [p.recipientKey, p.channel])).toEqual([["u1", "SMS"]]);
  });

  it("skips sends already delivered for the same dedupe key and channel", () => {
    const plan = planAutomatedSends({
      recipients: [{ key: "u1", email: "a@x.co", phone: PHONE }],
      channels: { email: true, sms: true },
      dedupeKey,
      alreadySent: new Set(["EMAIL|maint_created:r1:u1"]),
    });
    expect(plan.map((p) => p.channel)).toEqual(["SMS"]);
  });

  it("sends once per contact when two recipients share a phone or email", () => {
    const plan = planAutomatedSends({
      recipients: [
        { key: "u1", email: "A@x.co", phone: PHONE },
        { key: "u2", email: "a@x.co ", phone: PHONE },
      ],
      channels: { email: true, sms: true },
      dedupeKey,
      alreadySent: new Set(),
    });
    expect(plan.map((p) => [p.recipientKey, p.channel])).toEqual([
      ["u1", "EMAIL"],
      ["u1", "SMS"],
    ]);
  });

  it("drops duplicate recipient keys", () => {
    const plan = planAutomatedSends({
      recipients: [
        { key: "u1", email: "a@x.co" },
        { key: "u1", email: "a@x.co" },
      ],
      channels: { email: true, sms: false },
      dedupeKey,
      alreadySent: new Set(),
    });
    expect(plan).toHaveLength(1);
  });
});
