import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { ExpensesModule } from "@/business/pm/expenses/expenses.module";
import {
  EXPENSE_BY_ID_ROUTES,
  EXPENSE_CANCEL_ROUTES,
  EXPENSE_CATEGORIES_ROUTES,
  EXPENSE_CATEGORY_BY_ID_ROUTES,
  EXPENSE_PERMANENT_ROUTES,
  EXPENSE_SUMMARY_ROUTES,
  EXPENSES_ROUTES,
} from "@/business/pm/expenses/presentation/expenses.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";
const { DELETE, GET, POST, PUT } = RequestMethod;

/** Every registration of the module on one mount, each pair bound EXACTLY ONCE, HEAD not of its own. */
const routesOf = (mount: Mount): BoundRoute[] => [
  { path: EXPENSE_CATEGORIES_ROUTES[mount], method: GET },
  { path: EXPENSE_CATEGORIES_ROUTES[mount], method: POST },
  { path: EXPENSE_CATEGORY_BY_ID_ROUTES[mount], method: GET },
  { path: EXPENSE_CATEGORY_BY_ID_ROUTES[mount], method: PUT },
  { path: EXPENSE_CATEGORY_BY_ID_ROUTES[mount], method: DELETE },
  { path: EXPENSE_SUMMARY_ROUTES[mount], method: GET },
  { path: EXPENSES_ROUTES[mount], method: GET },
  { path: EXPENSES_ROUTES[mount], method: POST },
  { path: EXPENSE_BY_ID_ROUTES[mount], method: GET },
  { path: EXPENSE_BY_ID_ROUTES[mount], method: PUT },
  { path: EXPENSE_BY_ID_ROUTES[mount], method: DELETE },
  { path: EXPENSE_CANCEL_ROUTES[mount], method: POST },
  { path: EXPENSE_PERMANENT_ROUTES[mount], method: DELETE },
];
const paramTemplatesOf = (mount: Mount): string[] => [EXPENSE_CATEGORY_BY_ID_ROUTES[mount], EXPENSE_BY_ID_ROUTES[mount], EXPENSE_CANCEL_ROUTES[mount], EXPENSE_PERMANENT_ROUTES[mount]];

/**
 * PM'S EXPENSES (ADR-060, lane 2). Expense.Routes.ts was mounted at /admin/expenses behind the admin mount's guards and
 * requirePmForWrites("/expenses"), and at /manager/expenses behind the manager mount's guards; the same gate stands on both
 * now. Every :param is in the router, after the gate, so an undecodable one meets the gate too.
 */
export const expensesBinder: AreaBinder = {
  area: "lane 2: pm's expenses",
  modules: () => [ExpensesModule.register()],
  bind(ctx) {
    const pmExpenses = requirePmForWrites("/expenses") as express.RequestHandler;
    const admin = ctx.legacyChain([...ctx.adminChain, pmExpenses]);
    const manager = ctx.legacyChain([...ctx.managerChain, pmExpenses]);
    ctx.gateway.use(undecodableParamOf(admin, paramTemplatesOf("admin")));
    ctx.gateway.use(undecodableParamOf(manager, paramTemplatesOf("manager")));
    ctx.consumer.apply(admin).forRoutes(...routesOf("admin"));
    ctx.consumer.apply(manager).forRoutes(...routesOf("manager"));
  },
};
