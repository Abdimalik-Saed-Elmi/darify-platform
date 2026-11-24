# The building's map pin: API contract (owner's rulings R10-C5, C1, C3)

Ruling: "C5, the map pin: yes, add the new read. Existing responses stay unchanged."
Where the pin lives: on the building's core Address (ADR-029), as four optional fields. Where the map goes (C1): the building registration wizard and the title chain only. Default country (C3): the Company's country, and Somalia when none is set.

Branch: spike/b17-small (builder SMALL). Nothing here changes an existing response. No endpoint other than the one new read returns the pin.

## 1. The new read

    GET /api/v1/admin/buildings/:buildingId/location
    (also served at GET /api/v1/manager/buildings/:buildingId/location, same handler, manager scope applies)
    Not on the legacy /admin/branches/:branchId alias.

Auth: the same as `GET /admin/buildings/:buildingId` (token required; the Company is the token's, never the path's). A manager is limited to the buildings assigned to them.

200:

    {
      "success": true,
      "data": {
        "country": "Somalia" | null,
        "pin": { "latitude": 2.0371, "longitude": 45.3438, "accuracyM": 8 } | null,
        "defaultCountry": "Somalia"
      }
    }

- `country`: the building's own country text (as the building responses already show it), or null when it has none.
- `pin`: null when no pin has been set. `accuracyM` is null when none was given. No other keys.
- `defaultCountry`: the Company's country when it has one, else the string "Somalia". The wizard pre-fills the country field with it (C3) and the map opens on it.
- The Company's country is also the box the pin is checked against when the building has no country of its own (see rules).

Errors (all `{ "success": false, "error": "<words>", "code": "<CODE>" }`):

| Status | code | When |
|---|---|---|
| 404 | BUILDING_NOT_FOUND | the id is not a 24-hex id, or no live building of this Company has it |
| 403 | BUILDING_ACCESS_DENIED | a manager asks for a building that is not theirs |
| 401 / 403 | (the auth middleware's) | no or invalid token |
| 500 | INTERNAL_ERROR | anything else |

## 2. Setting, changing and clearing the pin

A new OPTIONAL body field `pin` on two existing calls. The responses of both are unchanged (no pin in them; read it with the call above).

    POST /api/v1/admin/buildings          (register a building; the wizard)
    PUT  /api/v1/admin/buildings/:buildingId   (edit)

    "pin": { "latitude": 2.0371, "longitude": 45.3438, "accuracyM": 8, "decimals": 4 }   // sets or replaces
    "pin": null                                                                          // clears
    (absent)                                                                             // changes nothing

- `latitude` (number, -90..90) and `longitude` (number, -180..180) are both required inside `pin`. A numeric string is accepted. WGS84 decimal degrees, latitude first (for Mogadishu about 2.04, 45.34).
- `accuracyM` (optional, number 0..100000, null allowed): the reading's own stated accuracy in metres.
- `decimals` (optional, whole number 0..8): the decimal places the reading was typed to. Omitted, it is read from the numbers as sent (as the title chain does). Kept on the address; never returned.
- A PUT whose only field is `pin` is valid (the "at least one field" rule counts it).
- `pin: null` on a building with no pin is a no-op, not an error.
- The pin is independent of the address text: editing the address text never touches the pin, and setting the pin never touches the address text.

Errors on POST and PUT (400, `success: false`):

- Shape or range wrong (missing longitude, latitude 120, accuracy -1, decimals 9, a non-number): the existing shape, `{ "success": false, "error": { "pin": ["<message>"] } }` (zod field errors, as every other field of these calls). For a nested field the key is still `pin` and the message names the field.
- Outside the country: `{ "success": false, "error": "Coordinates 2.04, 5.3 are outside Somalia. Enter WGS84 decimal degrees, latitude first (for Mogadishu about 2.04, 45.34).", "code": "PIN_OUT_OF_COUNTRY" }`. The country used is the building's own country (the one sent in the same call, else the one it already has), else the Company's, else Somalia. Only Somalia is boxed (about 1.9 S to 12.2 N, 40.9 E to 51.6 E); another country is not checked. This is the title chain's rule, unchanged (H-9).
- Refusal happens before anything is saved: a refused pin means the building is not created or changed.
- 404 BUILDING_NOT_FOUND / 403 BUILDING_ACCESS_DENIED on PUT as the call already answers.

The same rules as the title chain, not new ones: `validCoordinates` range test, the Somalia box (`countryBox`/`withinCountry`), the accuracy rule (a number from 0), and the precision kept at entry (`typedDecimals`, at most 8). They now live in `src/areas/core/address/coordinates.ts` and the title chain's `title-match-rules.ts` re-exports them unchanged.

## 3. Schema (additive, optional, no migration on MongoDB)

`Address` gains `latitude Float?`, `longitude Float?`, `coordinateAccuracyM Float?`, `coordinateDecimals Int?`. They are hidden from whole-row reads of Address by the frozen-response omit list, so no title-chain or other response that returns an Address row gains a field.

## 4. What the web builder needs to remember

- Send `pin` only when the user placed one; omit it otherwise (do not send null on every save, that would clear a pin on an edit that did not touch it).
- To show the pin on the edit screen or the building page, call the new read; the building GET does not carry it.
- Prefill the country from `defaultCountry` when `country` is null.
