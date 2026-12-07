import { Injectable } from "@nestjs/common";
import { createAuditLog } from "@/lib/audit-log-writer";
import type { PersonRow, PossibleDuplicate } from "../domain/person";
import type { PersonAuditContext, PersonAuditTrail } from "../application/record-person";

/**
 * The audit row of a recorded Person, written by the kernel's one audit writer with exactly the fields
 * recordPersonHandler wrote (issue #106): action, entity, the Person as newData, the description, the request's
 * IP and User-Agent, the acting user, and the duplicates' ids under metadata.
 */
@Injectable()
export class AuditLogPersonTrail implements PersonAuditTrail {
  async personRecorded(person: PersonRow, possibleDuplicates: PossibleDuplicate[], ctx: PersonAuditContext): Promise<void> {
    await createAuditLog({
      action: "CREATE",
      entityType: "PERSON",
      entityId: person.id,
      newData: person,
      description: `Recorded ${person.kind === "ORGANISATION" ? "organisation" : "person"} ${person.name}`,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      userId: ctx.actor.userId,
      userName: ctx.actor.name,
      userEmail: ctx.actor.email,
      userRole: ctx.actor.role,
      companyId: ctx.companyId,
      metadata: { module: "core-persons", possibleDuplicates: possibleDuplicates.map((d) => d.id) },
    });
  }
}
