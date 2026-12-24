/**
 * THE ALARM LISTS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/alarm/AlarmController.ts and src/controller/global/alarm/AlarmController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/alarms.ts).
 */
export const ALARM_HANDLERS = Symbol("ALARM_HANDLERS");

export type AlarmHandler = (req: never, res: never) => Promise<unknown>;

export interface AlarmHandlers {
  getCompanyAlarms: AlarmHandler;
  markCompanyAlarmSeen: AlarmHandler;
  getPlatformAlarms: AlarmHandler;
  markPlatformAlarmSeen: AlarmHandler;
}
