import { Module, type DynamicModule } from "@nestjs/common";
import { getCompanyAlarms, markCompanyAlarmSeen } from "@/controller/admin/alarm/AlarmController";
import { getPlatformAlarms, markPlatformAlarmSeen } from "@/controller/global/alarm/AlarmController";
import { ALARM_HANDLERS, type AlarmHandlers } from "./application/alarms";
import { AlarmsController } from "./presentation/alarms.controller";

/** The handlers, bound to the port by token. */
export const alarmHandlers: AlarmHandlers = {
  getCompanyAlarms,
  markCompanyAlarmSeen,
  getPlatformAlarms,
  markPlatformAlarmSeen,
} as unknown as AlarmHandlers;

/** THE ALARMS MODULE (books: a Company's alarm store is PostingFailure). It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class AlarmsModule {
  static register(): DynamicModule {
    return {
      module: AlarmsModule,
      controllers: [AlarmsController],
      providers: [{ provide: ALARM_HANDLERS, useValue: alarmHandlers }],
    };
  }
}
