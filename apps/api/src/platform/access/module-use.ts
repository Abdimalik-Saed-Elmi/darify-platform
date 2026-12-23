/**
 * "What may THIS user use of this Module right now?" as one word (Brief 16 item 6;
 * BRIEF-16-contracts.md section 3.4). Platform: it adds no rule. It is `checkModuleAccess` for a
 * READ (the very check `requireModule` runs for a GET on the Module's own routes: released on the
 * deployment, the Company's Current Use, the user's own grant, the role), folded to the Current Use
 * level, with every refusal as `none`.
 *
 * So a Module the Company is entitled to but this user was not let into is `none` here too, exactly
 * as that Module's own routes would refuse them; and "layer 1 gives one answer" (ADR-043) holds,
 * because there is still one function deciding it.
 *
 * For a read that sits OUTSIDE a Module's gate and shows the Module as locked rather than refusing
 * the whole request (the building page's "Businesses" section). Handed to core as a plain callback
 * by the composition root; core never imports it.
 */
import type { SwitchedCapability } from "../entitlements/catalogue";
import type { CurrentUseLevel } from "../entitlements/current-use";
import { checkModuleAccess, type AccessActor } from "./module-access";

export async function moduleUseFor(actor: AccessActor | null | undefined, module: SwitchedCapability, options: { env?: NodeJS.ProcessEnv; at?: Date } = {}): Promise<CurrentUseLevel> {
  const result = await checkModuleAccess(module, actor, "read", options);
  return result.ok ? result.currentUse.use : "none";
}
