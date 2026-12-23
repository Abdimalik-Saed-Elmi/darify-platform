import type { PersonRow, PossibleDuplicate } from "../domain/person";

/**
 * THE FROZEN RESPONSE SHAPES of the Persons routes (ADR-018: every existing response is frozen; ADR-057: the
 * response DTO declares the frozen shape, and the presentation layer's mappers build it).
 *
 * Key order is part of the wire bytes, so each body is built in the order the Express handlers
 * (person-directory.controller.ts at the pinned ref) built it.
 */
export type PersonsFoundResponse = { success: true; data: PersonRow[] };
export type PersonFoundResponse = { success: true; data: PersonRow };
export type PersonRecordedResponse = { success: true; data: PersonRow; warnings: { possibleDuplicates: PossibleDuplicate[] } };
/** The house 400: zod's flattened fieldErrors under `error`. */
export type PersonValidationResponse = { success: false; error: Record<string, string[] | undefined> };
/** A rule's refusal: its code, then its words (the Express handlers' `answer`). */
export type PersonRuleRefusalResponse = { success: false; code: string; error: string };
/** "Company ID required", "personId must be an id", and the 500 that hides everything else. */
export type PersonRefusalResponse = { success: false; error: string };

export const personsFound = (data: PersonRow[]): PersonsFoundResponse => ({ success: true, data });
export const personFound = (data: PersonRow): PersonFoundResponse => ({ success: true, data });
export const personRecorded = (data: PersonRow, possibleDuplicates: PossibleDuplicate[]): PersonRecordedResponse => ({ success: true, data, warnings: { possibleDuplicates } });
export const personValidationRefused = (fieldErrors: Record<string, string[] | undefined>): PersonValidationResponse => ({ success: false, error: fieldErrors });
export const personRuleRefused = (code: string, error: string): PersonRuleRefusalResponse => ({ success: false, code, error });
export const personRefused = (error: string): PersonRefusalResponse => ({ success: false, error });

export const PERSON_COMPANY_REQUIRED = "Company ID required";
export const PERSON_ID_NOT_AN_ID = "personId must be an id";
/** The 500s: "Failed " and what the handler was doing, as the Express handlers worded them. */
export const PERSON_SEARCH_FAILED = "searching persons";
export const PERSON_READ_FAILED = "reading the person";
export const PERSON_RECORD_FAILED = "recording the person";
