// Follows: app/dashboard/global/(pages)/companies/_components/Column.tsx (the same Tooltip wrapper
// and the same muted second line of the Company cell it is drawn in).
"use client";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  COMPANY_DEFAULT_PRIMARY,
  COMPANY_DEFAULT_SECONDARY,
  companyColourRecordState,
} from "@/lib/company-colours";

/**
 * Each client's own dashboard colours, on the platform's company list.
 *
 * THE PLATFORM READS IT FROM THE SAME PLACE (the owner, 18 November 2026, 21:10 §3: "one source for
 * both, so the company list can show each client's colour without a second route").
 *  - THE SAME ROUTE. `GET /api/v1/global/company/get` already returns the Company record whole, so
 *    `primaryColor` and `secondaryColor` arrive on the row this list is drawn from. No colours
 *    route was added here and none is called: the two fields were in the response already and were
 *    simply not shown.
 *  - THE SAME READING. `companyColourRecordState` from lib/company-colours.ts wraps the one
 *    function the dashboard itself paints through (`chosenCompanyColours`, in
 *    hooks/useCompanyTheme.ts) and names the reason when it answers nothing. So "nobody chose" (the
 *    #000000 / #FFFFFF column defaults), "chose the default back", "chose a pair that cannot be
 *    read" and "holds something that is not a colour" all mean here exactly what they mean on the
 *    client's own settings screen, and this list cannot develop a second opinion about what a
 *    company's dashboard looks like.
 *
 * WHAT IS SHOWN IS WHAT THE CLIENT SEES, not what is stored. A record holding an unreadable pair is
 * not painted on a dashboard (it is refused on their settings screen and ignored by the theme), so
 * it shows here as the default, and the tooltip says that is what happened rather than leaving a
 * platform admin to wonder why two colours on the record are not the two colours in the list.
 *
 * NO TOKEN IS NAMED. This is a platform surface, where --company-* is forbidden
 * (harness/colour-layers.mjs). The swatches are painted from the hex values on the row, which is
 * all a swatch needs: the tokens belong to the client's own screens.
 */
export function CompanyThemeDots({
  primaryColor,
  secondaryColor,
}: {
  primaryColor?: string | null;
  secondaryColor?: string | null;
}) {
  /*
   * ONE READING OF THE RECORD, and it is the reading the client's own screens use.
   *
   * This asked two questions of its own - chosenCompanyColours, then isHexColour on both values -
   * and got the second one wrong: the column defaults #000000/#FFFFFF are hex, so a company that
   * had chosen NOTHING was described as one whose pair "cannot be read on a dashboard". The render
   * test written the same evening caught it on the first run. companyColourRecordState answers the
   * whole question in one place, which is where the answer belongs.
   */
  const record = companyColourRecordState(primaryColor, secondaryColor);
  const primary = record.painted ? record.choice.primary : COMPANY_DEFAULT_PRIMARY;
  const secondary = record.painted ? record.choice.secondary : COMPANY_DEFAULT_SECONDARY;

  const theDefault = `Default dashboard colors (${primary} and ${secondary}).`;
  const label = record.painted
    ? `Own dashboard colors: ${primary} and ${secondary}`
    : record.reason === "unreadable"
      ? `${theDefault} The pair on this company's record, ${record.stored.primary} and ${record.stored.secondary}, cannot be read on a dashboard, so it is not used.`
      : record.reason === "unparseable"
        ? `${theDefault} The pair on this company's record, ${record.stored.primary} and ${record.stored.secondary}, is not written as a color, so it is not used.`
        : record.reason === "one-colour-only"
          ? `${theDefault} Only one of the two colors is set on this company's record (${record.theOneSet}), and a dashboard needs both.`
          : `${theDefault} This company has not chosen its own.`;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex items-center gap-1 flex-shrink-0 cursor-help">
            <span
              aria-hidden="true"
              style={{ backgroundColor: primary }}
              className="h-3 w-3 rounded-full ring-1 ring-inset ring-black/15"
            />
            <span
              aria-hidden="true"
              style={{ backgroundColor: secondary }}
              className="h-3 w-3 rounded-full ring-1 ring-inset ring-black/15"
            />
            {/*
              THE TRIGGER CARRIES REAL TEXT, as every other tooltip trigger on this table does:
              Column.tsx wraps the company name, which a screen reader reads. This carried an
              aria-label on the trigger instead - duplicating the tooltip wherever radix's
              aria-describedby works, and the only thing there when it does not. A reviewer's point.
              The two swatches are decoration, so they stay aria-hidden and the sentence lives here,
              visually hidden: one source, in the accessibility tree either way.
            */}
            <span className="sr-only">{label}</span>
          </span>
        </TooltipTrigger>
        {/* max-w-[200px] is the width Column.tsx's own tooltips use; this said 260 for no reason. */}
        <TooltipContent side="top" className="bg-gray-900 text-white max-w-[200px]">
          <p className="break-words">{label}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
