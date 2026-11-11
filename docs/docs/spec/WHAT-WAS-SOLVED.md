# What was solved: the client's needs and the system now

Done = built, tested, in the system. Other tags say what is not.

## Owners and buildings
- **Need:** one owner per building, not one record per floor. **Now:** Agreed, not built yet. Design written.
- **Need:** record whether the company owns a building or manages it for someone. **Now:** Agreed, not built yet. Same design.
- **Need:** an owner who is a person, with or without a login. **Now:** Agreed, not built yet.
- **Need:** a buyer with no owner login can receive a handover. **Now:** Done. The admin can give a recorded person an owner login from the handover screen, and the handover then completes. (In the demo, Sucaad already has one, so Plot 19 hands over directly.)
- **Need:** a property owner's own menu. **Now:** Done: "My Units", no "utility" anywhere on the owner's screens.

## Registration and capacity
- **Need:** countries listed, Somalia default, +252 filled in. **Now:** Built, not yet placed on the form (next).
- **Need:** a free map to set a location. **Now:** Built, no key. Not used for titles until a zoom rule exists, because a loose pin is not proof.
- **Need:** registration must not stop at five units. **Now:** The error names the plan, the limit and who to ask. The live cause is still unknown.
- **Need:** realistic plan limits. **Now:** Waiting for real numbers.

## Reservations and leases
- **Need:** hold a unit with a holding deposit. **Now:** Built and reviewed, NOT in tonight's demo. Its last check showed it changes how the test records are labelled, which could not be proven harmless before morning. That is next.
- **Need:** minimum lease length as a company setting. **Now:** Built with the reservations; not in tonight's demo. That is next.
- **Need:** daily letting. **Now:** Agreed, not built yet. Next phase.

## Dates and money
- **Need:** the company's day decides "today", not the server's. **Now:** Done. The company's own timezone decides every date; proven at 00:30, 02:59 and 12:00 Mogadishu time for rent runs, levy runs and payments. The demo was seeded after midnight and shows today's Mogadishu date.
- **Need:** no duplicate service bills in the bulk rent run. **Now:** Done: an invoice and its bills are saved together, and the database refuses a second bill for the same unit and month.

## Reports, messages and screens
- **Need:** working occupancy and meter-reading reports. **Now:** Done, including plots without buildings.
- **Need:** the manager's SMS page works. **Now:** Done.
- **Need:** plain refusal messages. **Now:** Done.
- **Need:** the predecessor's name gone from e-mails. **Now:** Done. The old contact details are removed; the footers show "[phone to be supplied]" and similar until you give the real ones.
- **Need:** read-only users see no unusable buttons. **Now:** Done.
- **Need:** a clearer menu. **Now:** Done: three equal lines, grouped sections, "Service Bills", "Bank Deposits", "Record Deposit". One label left: the dashboard tile still says "Total Apartments".
- **Need:** each company's own SMS, WhatsApp, e-mail and payment credentials. **Now:** Agreed, not built yet. Safe-storage design written.

## What only you can supply
- The e-mail footer phone, e-mail and postal address.
- The real plan limits (units and buildings per plan).
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.

## The demo this morning
http://localhost:3215. Every login's password is 12345678. Admin: ahmed@gmail.com. Second admin: yusuf.admin@hamarhomes.test. Manager: hassan.manager@hamarhomes.test. Owner: abdirahman.owner@hamarhomes.test. Tenant: hodan.tenant@hamarhomes.test. Buyer: sucaad.buyer@hamarhomes.test. Service provider: warsan.water@hamarhomes.test. Platform: platform.staff@sukaan.test.
