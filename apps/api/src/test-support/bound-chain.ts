/**
 * Test-only: a handler behind the guards a binder REALLY binds in front of it. `bind` is run with the real `legacyChain`, and
 * the request goes through what it applied to that method and path, so a guard that is not bound, or that is bound where it
 * is given no :params, refuses nobody here either.
 */
import { IncomingMessage, ServerResponse } from "http";
import { Socket } from "net";
import { RequestMethod } from "@nestjs/common";
import type { Request, Response, Router } from "express";
import type { AreaBinder } from "@/routes/nest/binders";
import { legacyChain, type BoundRoute, type NodeMiddleware } from "@/routes/nest/binders/chain";

type Guards = Parameters<typeof legacyChain>[1];
type Bound = BoundRoute & { chain: NodeMiddleware; guards: Guards };

/** Every route the binder binds, with the chain in front of it and the guards the binder put in it. The mounts' own are left out. */
export function boundBy(binder: AreaBinder): Bound[] {
  const bound: Bound[] = [];
  const guardsOf = new Map<NodeMiddleware, Guards>();
  const none = legacyChain([], []);
  binder.bind({
    adminChain: [],
    managerChain: [],
    chains: { admin: none, manager: none },
    legacyChain: (guards: Guards) => {
      const chain = legacyChain([], guards);
      guardsOf.set(chain, guards);
      return chain;
    },
    gateway: { use: () => undefined },
    consumer: { apply: (chain: NodeMiddleware) => ({ forRoutes: (...routes: BoundRoute[]) => bound.push(...routes.map((r) => ({ ...r, chain, guards: guardsOf.get(chain) ?? [] }))) }) },
  } as never);
  return bound;
}

/** `path` is the full one, "api/v1/manager/...", with its :params. The request and response are a unit test's own objects. */
export function behindBoundGuards(binder: AreaBinder, method: "get" | "post", path: string, handler: unknown) {
  const mine = boundBy(binder).filter((r) => r.path === path && r.method === RequestMethod[method.toUpperCase() as "GET" | "POST"]);
  if (mine.length !== 1) throw new Error(`${binder.area} binds ${method.toUpperCase()} ${path} ${mine.length} times, expected 1`);
  // Each guard is a router of its own with the route's path: `use` alone would give it no req.params.
  const paths = mine[0].guards.map((g) => (g as Partial<Router>).stack?.map((layer) => layer.route?.path) ?? "bare");
  if (JSON.stringify(paths) !== JSON.stringify([[`/${path}`]])) throw new Error(`${path}: its guard does not stand on a route of its own (${JSON.stringify(paths)})`);
  return (given: Request, answer: Response): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const url = `/${path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(String(given.params[name])))}`;
      const req = Object.assign(new IncomingMessage(new Socket()), given, { method: method.toUpperCase(), url });
      const json = (body: unknown) => {
        answer.json(body);
        resolve(answer);
        return res;
      };
      const status = (code: number) => {
        answer.status(code);
        return res;
      };
      const res = Object.assign(new ServerResponse(req), { json, status });
      mine[0].chain(req, res, (err) => {
        if (err) return reject(err);
        // NestJS gives its handler the :params of the path.
        const next = Object.assign(req, { params: given.params }) as unknown as Request;
        Promise.resolve((handler as (req: Request, res: Response) => unknown)(next, answer)).then(resolve, reject);
      });
    });
}
