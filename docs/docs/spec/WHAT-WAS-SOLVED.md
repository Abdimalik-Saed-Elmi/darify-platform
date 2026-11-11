# What was solved: the client's needs and the system now

Status: Done = built, tested, in the system. Other tags say what is not.

## Owners and buildings
- **Need:** one owner per building, not one record per floor. **Now:** Agreed, not built yet. The design is written; it waits on the owner's answers.
- **Need:** record whether the company owns a building or manages it for someone. **Now:** Agreed, not built yet. It is part of the same design.
- **Need:** an owner who is a person, with or without a login. **Now:** Agreed, not built yet.
- **Need:** a buyer with no owner login can still receive a handover. **Now:** In progress tonight.
- **Need:** a property owner's own menu. **Now:** In progress tonight.

## Registration and capacity
- **Need:** countries listed, Somalia default, +252 filled in. **Now:** Built; being placed on the form.
- **Need:** a map to set a building's location. **Now:** Built, free map, no key. Not yet used for titles: a loose pin is not proof of location, so a zoom rule comes first.
- **Need:** registration should not stop at five units. **Now:** The error now names the plan, the limit and who to ask. Which cause hit the live site is still unknown (see below).
- **Need:** realistic plan limits. **Now:** Waiting for real numbers.

## Reservations and leases
- **Need:** hold a unit for a tenant with a holding deposit. **Now:** In progress tonight (built and tested, landing tonight). The deposit moves into the lease deposit; a forfeited deposit is owed to the owner.
- **Need:** minimum lease length as a company setting. **Now:** Done, default one month.
- **Need:** daily letting. **Now:** Agreed, not built yet. Next phase.

## Dates and money
- **Need:** the company's day decides "today", not the server's. **Now:** In progress tonight. The monthly invoice run is already fixed.
- **Need:** no duplicate utility bills in the bulk rent run. **Now:** In progress tonight. Found in review; a safeguard is being added.

## Reports, messages and screens
- **Need:** occupancy and meter-reading reports that work. **Now:** Done, including buildings-free plots.
- **Need:** the manager's SMS page works. **Now:** Done.
- **Need:** plain refusal messages. **Now:** Done: percentages, unit numbers and a clear sentence on frozen prices.
- **Need:** the predecessor's name gone from e-mails. **Now:** Product name replaced. Old name and contacts in footers: in progress tonight.
- **Need:** read-only users see no buttons they cannot use. **Now:** Done.
- **Need:** a clearer menu. **Now:** Done. Three equal lines, grouped sections, "Service Bills", "Bank Deposits", locked lines shown locked.

## Not yet
- Per-company SMS, WhatsApp, e-mail and payment credentials, entered by platform staff: the safe storage design is written. Agreed, not built yet.
- "Stock In" and "Usage" still open forms, and four refusals still say "utility". Left until after the presentation.

## What only you can supply
- The e-mail footer phone, e-mail and postal address.
- The real plan limits (units and buildings per plan).
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.
