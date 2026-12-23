/**
 * THE PUBLIC END OF THE NAMED-LINK RESERVATION OFFER (the owner, 18 November 2026, 15:25 section 1).
 *
 * One route, unauthenticated because the person holding the link is a prospect with no login:
 *
 *   GET /api/v1/auth/reservation-link/:token     the Unit and the terms that were quoted
 *
 * It is a READ. There is no payment on the link, no gateway behind it and no public write of
 * anything: the Reservation is made by staff recording the deposit, exactly as before.
 *
 * WHAT A STRANGER IS TOLD. A token that does not exist, one that has expired, one that was withdrawn
 * and one that was used are four facts in the service and **one sentence, one status and one code
 * here**. Telling them apart would let somebody with a list of guesses learn which were ever real.
 *
 * WHOSE PAGE IT IS. The client Company's: its name and its logo, never ours (his section 9).
 */
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { RESERVATION_LINK_NOT_VALID, reservationLinkPage, ReservationLinkNotValid } from "@/business/pm/reservation/reservation-link.service";
import { answerRequestFault } from "@/lib/request-fault";

export const RESERVATION_LINK_NOT_VALID_CODE = "RESERVATION_LINK_NOT_VALID";

/** GET /api/v1/auth/reservation-link/:token */
export const viewReservationLink = async (req: Request, res: Response) => {
  // The URL is the secret, so the answer is never kept by a browser or a proxy between.
  res.set("Cache-Control", "no-store");
  try {
    const data = await reservationLinkPage(req.params.token);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (error instanceof ReservationLinkNotValid) {
      // The reason is logged for us and never answered to them.
      logger.info(`[RESERVATION_LINK] refused a view: ${error.code}`);
      return res.status(error.statusCode).json({ success: false, error: RESERVATION_LINK_NOT_VALID, code: RESERVATION_LINK_NOT_VALID_CODE });
    }
    await answerRequestFault(res, "GET /auth/reservation-link/:token", error);
    return;
  }
};
