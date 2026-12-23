/**
 * ADR-060: A ROUTE NAMES THE ZOD SCHEMA THAT CHECKS ITS INPUT, AND SWAGGER IS BUILT FROM THAT.
 *
 *   @Input({ body: designationCreateSchema })
 *   @Post(DESIGNATIONS_ROUTE)
 *   async createDesignation(...)
 *
 * The decorator changes nothing about how a request is answered: the handler still runs the schema itself, as it
 * did on Express. It only records which schema that is, so /docs shows the real rule and not a second copy of it.
 * A route whose handler checks its input by hand has no @Input and is listed with its path alone.
 */
import "reflect-metadata";
import type { ZodType } from "zod";

export interface RouteInput {
  /** The schema the handler runs on req.body. */
  body?: ZodType;
  /** The schema the handler runs on req.query. */
  query?: ZodType;
  /** One plain sentence for the list, where the method's name does not say it. */
  summary?: string;
}

export const ROUTE_INPUT = "darify:route-input";

export const Input =
  (input: RouteInput): MethodDecorator =>
  (_target, _key, descriptor) => {
    Reflect.defineMetadata(ROUTE_INPUT, input, descriptor.value as object);
    return descriptor;
  };

export const inputOf = (handler: object): RouteInput | undefined => Reflect.getMetadata(ROUTE_INPUT, handler) as RouteInput | undefined;
