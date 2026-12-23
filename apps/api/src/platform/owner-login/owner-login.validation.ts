import { z } from "zod";
import { passwordSchema } from "@/lib/password-rules";

/** The body of "give this Person an owner login": the rules of an owner created on the owners screen (OwnerValidation.ownerCreateSchema). */
export const giveOwnerLoginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: passwordSchema,
});
