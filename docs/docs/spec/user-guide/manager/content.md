# Hagaha isticmaalaha — Maamulaha Dhismaha (Building Manager)
#
# SIDA LOO BEDDELO FAYLKAN (looma baahna aqoon farsamo)
#   * Sadarka "#" ku bilaabma waa qoraal gudaha oo buugga kuma muuqdo.
#   * Shaashad kasta waxay ku bilaabmaa [screen], waxayna leedahay shanta qaybood ee la isku mid ah:
#       ## Magaca shaashadda      sida uu shaashadda ugu qoran yahay, Ingiriisi
#       shot:                     magaca sawirka ku jira shots/manager/
#       purpose:                  shaashaddan maxay u tahay (Af Soomaali)
#       fields:                   meel kasta oo la buuxinayo, siday u kala horreeyaan: - **English** — Af Soomaali
#       button:                   waxa dhacaya marka batoonka la riixo; haddii lacag dhaqaaqdo, xagee ka timid oo xagee aaday
#       undone:                   waxa aan dib loo celin karin — ama "none"
#   * Haddii sawirku maqan yahay, buugga ma dhismo. Sidaas darteed shaashad aan jirin lama qori karo.

[cover]
title: Hagaha Isticmaalaha
subtitle: Sukaan — nidaamka lagu maamulo dhismayaasha, kiraystayaasha iyo lacagta
role: Maamulaha Dhismaha — Building Manager
date: 15 Noofembar 2026
version: Qaybta koowaad — shan shaasho

[about]
## Shaqadaadu waa tan
body: Adigu waa qofka dhismayaashiisa maalin kasta wax ka qabta. Afar shay ayaad samaysaa: **Tenant** cusub ayaad diiwaan gelisaa, **Invoice** ayaad u sameysaa, lacagta kiraystuhu keeno ayaad nidaamka ku qortaa, dayactirkana waad la socotaa.
 
 Shirkaddu waxay kugu kalsoon tahay hal shay oo ka weyn kuwa kale: **in lacagta la qoro maalinta la qaatay, kiraystaha saxda ah iyo cutubka saxda ah hoostiisa.** Lacag si qaldan loo qoray way adkaanaysaa in dib loo saxo, waxayna u muuqan doontaa warbixinta sida wax dhab ah.
 
 Wax kasta oo aad shaashadda ku aragto waa kuwa dhismayaashaada oo keliya. Dhismayaasha kale ee shirkadda ma aragtid, mana aha khalad — sidaas ayaa loo dhisay.

[screen]
## Dashboard
shot: 01-dashboard
purpose: Shaashadda ugu horreysa ee aad maalin kasta aragto. Waxay kuu soo bandhigaysaa labada shay ee maanta loo baahan yahay — lacagta weli la sugayo iyo dayactirka furan — ka dibna tirooyinka dhismayaashaada.
fields:
- **Outstanding** — lacagta **Invoice** laga soo saaray ee weli lama bixin. Tani waa tirada ugu horreysa ee aad subaxdii eegto.
- **Pending maintenance** — codsiyada dayactir ee weli furan, kuwa ugu dambeeyay horay. Riix magaca si aad u aragto faahfaahinta.
- **Total units** — tirada cutubyada dhismayaashaada (**Unit**).
- **Occupied** — degan: cutubyada hadda la kireeyay. (Ka soo horjeedka **Vacant**.)
- **Vacant** — cutubyada **Vacant** ah, ee aan la kireysan.
- **Tenants** — tirada kiraystayaasha leh heshiis socda.
- **Total collected** — wadarta lacagta la qaatay muddada la doortay.
- **Rent collected** — qaybta kirada ee lacagtaas ka mid ah.
- **Security deposit** — qaybta **Security deposit** ee la qaatay.
- **Services Collected** — qaybta **Service charge** (biyaha, korontada, qashinka) ee la qaatay. Ma muuqato haddii aanay jirin.
- **Period** — muddada tirooyinku ka hadlayaan: **All time**, **Month**, **Year** ama **Custom**.
button: Shaashaddani waxba ma qorto oo lacag kama dhaqaajiso. **Apply** wuxuu u beddelaa tirooyinka muddada aad doortay; **Reset** wuxuu ku celiyaa sidii hore. Riixidda **Outstanding** ama magaca dayactir waxay ku geynaysaa shaashad kale, ee waxba ma beddesho.
undone: none

[screen]
## Register Tenant
shot: 02-register-tenant
purpose: Halkan ayaad qof cusub ku diiwaan gelisaa inuu noqdo **Tenant**. Diiwaangelintu kaliya waa diiwaanka qofka — kirada ma bilaabato ilaa aad **Lease** u samayso.
fields:
- **Title** — Mr, Mrs, Ms ama Dr. Ikhtiyaari.
- **Full Name** — magaca buuxa ee qofka. **Waa waajib.** Sida uu u qoran yahay ayaa ku soo muuqan doona **Invoice** iyo **Receipt** kasta.
- **Phone Number** — lambarka taleefanka ee lagu soo gaari karo. **Waa waajib.** Fariimaha xasuusinta kirada halkan ayay ku tagaan.
- **Gender** — rag ama dumar. Ikhtiyaari.
- **ID Type** — nooca aqoonsiga: baasaboorka, kaarka aqoonsiga ama kan darawalnimada.
- **ID Number** — lambarka aqoonsigaas.
- **Date of Birth** — taariikhda dhalashada. Ikhtiyaari.
- **Age** — nidaamku isagaa xisaabiya marka taariikhda dhalashada la galiyo; lama qoro.
- **Nationality** — dhalashada.
- **Email** — cinwaanka iimaylka, haddii uu leeyahay.
- **Details** — wixii kale ee la ogaado, sida shaqada ama xaalad gaar ah.
- **References** (1 iyo 2) — **Full Name** iyo **Phone Number** ee laba qof oo qofkan loo soo gudbin karo haddii uu la xiriiri waayo. Ikhtiyaari, laakiin aad bay u caawisaa marka kiro dib u dhacdo.
button: **Save Tenant** wuxuu abuuraa diiwaanka kiraystaha, kuguna celiyaa liiska **Tenants**. Lacag ma dhaqaaqdo, kirona ma bilaabato: diiwaankaas wuxuu noqonayaa kan aad ku xirto **Lease** marka xiga.
undone: none

[screen]
## Invoices
shot: 03-invoices
purpose: Halkan ayaad ka aragtaa lacagta la sugayo: qaansheegad kasta oo dhismayaashaada ka timid, iyo midka weli lama bixin. Tani waa shaashadda aad ka bilowdo marka kirayste lacag keeno — qaansheegaddiisa halkan ka hel, ka dibna lacagta ku qor.
fields:
- **TOTAL** — tirada qaansheegadaha ku jira shaandhaynta aad hadda dooratay.
- **UNPAID** — intii weli lama bixin; hoosteeda waxaa ku qoran immisa ka mid ah ayaa waqtigii ka dhaaftay (**overdue**).
- **PARTIALLY PAID** — kuwa qayb laga bixiyay.
- **PAID** — kuwa dhammaantood la bixiyay.
- **Financial Breakdown** — isku darka: **Rent**, **Security Deposit**, **Services** iyo **Total**, mid kasta oo leh **Billed** (la dalbaday), **Paid** (la bixiyay) iyo **Outstanding** (weli la leeyahay). Qaybta **Services** waxay kala saaraysaa **Water**, **Electricity** iyo **Waste**.
- **Active** / **Cancelled** — labada tab: kuwa socda, iyo kuwa la baabi'iyay.
- **Search tenant, unit, invoice #...** — magac, cutub ama lambar ku raadi.
- **All months**, **Status**, **Due date**, **Building** — shaandhaynta. **Clear filters** ayaa dhammaantood tirtira.
- Safka qaansheegad kasta — riix si aad u furto; halkaas ayaa **Record Payment** ka bilaabmaa.
button: Shaashaddani waxba ma qorto. **Create Invoice** waxay furaysaa foom cusub (bogga dambe ee hagahan ka eeg: shaashad aan weli maamulaha u shaqaynayn). **Bulk Record Payment** iyo **Auto-Generate Invoices** waa shaqooyin kooxeed oo hagahan aan ku jirin.
undone: none

[screen]
## Record Payment
shot: 04-record-payment
purpose: Halkan ayaad ku qortaa lacagta kiraystuhu keenay. Tani waa shaqada ugu muhiimsan ee maalintaada: lacag aan la qorin waa lacag aan la helin sida nidaamku u arko. Shaashaddan waxaad ka timaaddaa **Invoice**-ka lacagtu ka hadlayso, sidaas darteedna magaca kiraystaha iyo lambarka qaansheegadda horeba way u taagan yihiin.
fields:
- **Payment amount** — inta la qaatay. **Waa waajib.** Waxay noqon kartaa lacagta oo dhan ama qayb ka mid ah; nidaamku wuxuu kuu soo buuxiyaa inta weli lagu leeyahay.
- **Billed amount** — inta qaansheegaddu ahayd. Lama beddeli karo; waa si aad u barbar dhigto.
- **Payment method** — habka lacag-bixinta: **Cash**, bangi ama mobile money (sida EVC Plus). **Waa waajib.**
- **Receive into (Cash & Bank)** — lacagta iyo bangiga: xisaabta lacagtu gashay. **Waa waajib.** Tani waa meesha lacagtu ku kordhayso, ee ma aha oo keliya magac.
- **Discount** iyo **Discount value** — qiimo-dhimis, haddii qayb laga dhimay. Ka tag marka aanay jirin.
- **Payment month** — bisha lacag-bixinta ee lacagtan lagu xisaabtamayo. **Waa waajib.**
- **Payment date** — maalinta dhabta ah ee lacagta la qaatay, ee ma aha maalinta aad qorayso. **Waa waajib.**
- **Payment period** — muddada lacagtu ka hadlayso, sida "Jun 1 - Jun 30, 2026". Ikhtiyaari.
- **Notes** — wixii lagu xusayo.
button: **Record Payment** ma qorto wax isla markiiba: wuxuu furayaa su'aal xaqiijin ah (shaashadda xigta). Lacagtu waxay dhaqaaqaysaa marka aad xaqiijiso.
undone: none

[screen]
## Are you sure?
shot: 05-confirm-payment
purpose: Sanduuqan ayaa shaashadda ka soo muuqda marka aad **Record Payment** riixdo. Waa fursaddaada ugu dambeysa ee aad wax u saxdo: wuxuu kuu soo celinayaa **Amount**, **Method** iyo **Cash & Bank** si aad u hubiso.
fields:
- **Amount** — lacagta la qorayo. Barbar dhig warqadda ama fariinta mobile money-ga ee gacanta kugu haysa.
- **Method** — sida lacagtu u timid, sidii aad dooratay.
- **Cash & Bank** — xisaabta lacagtu gelayso. Haddii tani khaldan tahay, lacagtu waxay ku kordhaysaa meel aan ahayn meesheedii.
- **Cancel** — wax ma dhacaan; waxaad ku noqonaysaa foomkii.
- **Yes, record payment** — lacagtu way dhaqaaqaysaa.
button: **Yes, record payment** wuxuu saddex shay isku mar sameeyaa: lacagta ayuu ku daraa **Cash & Bank** xisaabta aad dooratay, qaansheegadda ayuu ka dhimaa inta la bixiyay — haddii qayb la bixiyo waxay noqonaysaa **PARTIALLY_PAID**, haddii dhammaantiina **PAID**, **Receipt** lambar leh ayuuna sameeyaa oo aad kiraystaha siin karto. Haddii cutubku **Owner** leeyahay, qaybta milkiilaha iyo kharashka shirkadda isla markaas ayay kala baxayaan.
undone: Lacagta la qoray si aamusnaan ah looma tirtiri karo: haddii ay khalad tahay, waxaa jira **Cancel** — baabi'in — oo **sabab qoraal ah lagaa weydiinayo** — diiwaanku wuu sii jiraa, buugga xisaabtana waa laga celiyaa, labaduna way muuqanayaan weligood. Laakiin **Receipt**-ka aad kiraystaha siisay dib looma celin karo, baabi'intaasuna warbixinta way ka muuqanaysaa. Sidaas darteed **Payment amount**, **Payment date** iyo **Receive into (Cash & Bank)** si fiican u hubi inta aanad riixin.

[cannot]
## Waxa aadan samayn karin, iyo sababta
body: Qaybtan waxay joojinaysaa in aad u malayso nidaamku inuu khaldan yahay marka uu wax kaa diido. Mid kasta oo hoos ku qoran waa go'aan la qaatay, ee ma aha cilad.
- **Books**, **Chart of Accounts**, **Journal**, **Balance Sheet**, **Profit & Loss** — ma arki kartid. Waayo: xisaabta guud ee shirkadda waa shaqada maamulaha shirkadda (**Admin**). Adiga waxaa lagaa rabaa in lacagtu si sax ah u gasho; isaga ayaa buugga guud hubiya. Sidaas darteed "bisha xidhida" kuma jirto hagahan.
- **Association Management** iyo **Real Estate** — ma arki kartid. Waayo: kuwaasi waa laba ganacsi oo kale oo shirkaddu leedahay, mana aha shaqada dhismaha la kiraynayo.
- **Staff** iyo **Payroll** — ma arki kartid. Mushaharka iyo shaqaalaha waa qaybta maamulka sare.
- **Dhismayaasha aan lagugu xilsaarin** — ma arki kartid. Liiskaagu wuxuu ka kooban yahay dhismayaashaada oo keliya; tirooyinka shaashaddaaduna sidoo kale.
- **Cutubyada aan ku jirin Property Management** — lacag kuma qori kartid. Waayo: cutub shirkaddu maalintaas maamulin, lacagtiisu ma aha mid shirkaddu qaadanayso. Nidaamku wuu kaa diidayaa, sababtana wuu kuu sheegayaa.
- **Tenant aan heshiis socda lahayn** — kiro kuma qori kartid. Marka hore samee **Lease**, ka dibna **Invoice**.

[later]
## Weli ma diyaarna
body: Shaashadahan waa kuwo nidaamka ku jira, laakiin maamulaha dhismaha uma shaqeeyaan maanta. Sawir kuma jiro, hagahana kuma qoran sida wax la isticmaali karo. Marka la hagaajiyo, hagaha ayaa lagu dari doonaa.
- **Create Invoice** — foomku wuu furmayaa, laakiin liiska kiraystayaashu wuu madhan yahay oo wuxuu leeyahay "No tenants found." Sababta: nidaamka ayaa qalad ka soo celiya marka maamulaha uu kiraystayaasha liis gelinayo. Illaa taas la hagaajiyo, qaansheegadda waxaa sameeya maamulaha shirkadda (**Admin**).
- **Tenants** (liiska) — isla qaladkaas awgiis, liiska kiraystayaasha ma soo bixi karo maanta. Diiwaangelinta kirayste cusub way shaqaynaysaa (shaashadda 2).
- **Bulk Record Payment** iyo **Auto-Generate Invoices** — waa shaqooyin kooxeed oo qaybta koowaad ee hagahan aan ku jirin.

[glossary]
## Erayada shaashadda ku qoran
body: Eraygu wuxuu ku qoran yahay Ingiriisi sida uu batoonka ugu qoran yahay, macnihiisuna wuxuu ku xiga Af Soomaali. Erayadan waa kuwa milkiiluhu dhigay, mana jiro mid la maleeyay.
- **Tenant** — Kirayste.
- **Owner / Landlord** — Milkiile.
- **Unit** — Cutub kireysi: guri, qol ama dukaan la kireeyo.
- **Lease** — Heshiis kiro: qandaraas muddo iyo qiime leh.
- **Invoice** — Qaansheegad: warqad sheegaysa lacag la leeyahay.
- **Receipt** — Rasiid: caddaynta lacag la qaatay.
- **Payment** — Lacag-bixin: lacag la bixiyay oo la diiwaan geliyay.
- **Payment method** — Habka lacag-bixinta: lacag gacan, bangi, ama mobile.
- **Cash & Bank** — Lacagta iyo bangiga: xisaabta lacagtu gashay.
- **Due date** — Taariikhda dhammaadka: maalinta ugu dambaysa ee lacagtu la rabo.
- **Discount** — Qiimo-dhimis.
- **Correction** — Saxitaan: sabab qoraal ah ayaa lagama maarmaan ah.
- **Cancel** (qaansheegad) — Baabi'in: qaansheegaddu way joogsatay, lamana tirtirin.
- **Security deposit** — Lacag dammaanad: la hayo, dib loo celiyo marka heshiisku dhammaado.
- **Arrears** — Lacag dib u dhacday: waqtigeedii way dhaaftay oo weli lama bixin.
- **Outstanding** — Lacag weli la leeyahay: wakhtigeedu weli ma dhaafin.
- **Service charge** — Kharashka adeegga: korontada, biyaha, qashinka iyo kuwa la mid ah.
- **Maintenance** — Dayactir.
- **Occupied** — Degan: ka soo horjeedka **Vacant**, madhan.
- **Vacant** — Madhan: cutub aan la kireyn.
- **Occupancy** — Heerka buuxinta: immisa cutub oo la kireeyay.
- **Dashboard** — Bogga guud.
- **Period / Payment month** — Muddada / bisha lacag-bixinta.
- **Statement** — Warbixin xisaabeed: wax kasta oo dhacay muddo gudaheed.
- **Expense** — Kharash: lacag shirkadu bixisay.
- **Chart of Accounts** — Liiska xisaabaadka.
- **Balance Sheet** — Miisaanka xisaabeed.
- **Profit & Loss** — Faa'iido iyo Khasaare.
- **Admin** — Maamulaha Shirkadda.
- **Manager** — Maamulaha Dhismaha.
