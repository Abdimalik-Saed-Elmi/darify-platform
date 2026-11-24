/**
 * Pure planning for automated Messages (alerts and Reminders): which
 * recipient gets which channel, honouring channel toggles, missing contacts,
 * previous deliveries (dedupe) and shared contacts.
 */

export type AutomatedChannel = "EMAIL" | "SMS";

export type AutomatedRecipient = {
  /** Stable id used in the dedupe key (user id, tenant id, …). */
  key: string;
  email?: string | null;
  phone?: string | null;
};

export type PlannedSend = {
  channel: AutomatedChannel;
  to: string;
  recipientKey: string;
  dedupeKey: string;
};

/** Key into the `alreadySent` set. */
export function deliveredKey(channel: AutomatedChannel, dedupeKey: string) {
  return `${channel}|${dedupeKey}`;
}

export function planAutomatedSends(input: {
  recipients: AutomatedRecipient[];
  channels: { email: boolean; sms: boolean };
  dedupeKey: (recipientKey: string) => string;
  /** `deliveredKey(channel, dedupeKey)` of sends already made. */
  alreadySent: ReadonlySet<string>;
}): PlannedSend[] {
  const plan: PlannedSend[] = [];
  const seenRecipients = new Set<string>();
  const seenContacts = new Set<string>();

  for (const recipient of input.recipients) {
    if (!recipient.key || seenRecipients.has(recipient.key)) continue;
    seenRecipients.add(recipient.key);
    const dedupeKey = input.dedupeKey(recipient.key);

    const candidates: Array<[AutomatedChannel, boolean, string | undefined]> = [
      ["EMAIL", input.channels.email, recipient.email?.trim().toLowerCase()],
      ["SMS", input.channels.sms, recipient.phone?.trim()],
    ];
    for (const [channel, enabled, contact] of candidates) {
      if (!enabled || !contact) continue;
      const contactKey = `${channel}|${contact}`;
      if (seenContacts.has(contactKey)) continue;
      if (input.alreadySent.has(deliveredKey(channel, dedupeKey))) continue;
      seenContacts.add(contactKey);
      plan.push({
        channel,
        to: channel === "EMAIL" ? recipient.email!.trim() : contact,
        recipientKey: recipient.key,
        dedupeKey,
      });
    }
  }
  return plan;
}
