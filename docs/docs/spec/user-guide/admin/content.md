# Hagaha isticmaalaha — Maamulaha Shirkadda (Admin)
#
# SIDA LOO BEDDELO FAYLKAN (looma baahna aqoon farsamo)
#   * Sadarka "#" ku bilaabma waa qoraal gudaha oo buugga kuma muuqdo.
#   * Shaashad kasta waxay ku bilaabmaa [screen], waxayna leedahay shanta qaybood ee la isku mid ah:
#       ## Magaca shaashadda      sida uu shaashadda ugu qoran yahay, Ingiriisi
#       shot:                     magaca sawirka ku jira shots/admin/
#       purpose:                  shaashaddan maxay u tahay (Af Soomaali)
#       fields:                   meel kasta oo la buuxinayo, siday u kala horreeyaan: - **English** — Af Soomaali
#       button:                   waxa dhacaya marka batoonka la riixo; haddii lacag dhaqaaqdo, xagee ka timid oo xagee aaday
#       undone:                   waxa aan dib loo celin karin — ama "none"
#   * Haddii sawirku maqan yahay, buugga ma dhismo. Sidaas darteed shaashad aan jirin lama qori karo.
#
# SAWIRRADA: tobanka sawir ee hoos lagu magacaabay WELI LAMA QAADIN (16 Noofembar 2026). Liiska waxa la
# sawirayo iyo xaaladda demo-gu ku jiro marka la sawirayo waxay ku qoran yihiin
# docs/briefs/b23/track5-next-role-guide.md. Ilaa la qaado, "build.mjs --role admin" wuu diidayaa — waana sax.
#
# ERAYADA: 54-ta eray ee milkiiluhu dejiyay (glossary.md) sidooda ayaa loo isticmaalay: 28-kii hore iyo 26-ka
# uu dejiyay 16 Noofembar 2026, 18:45 (System Start Date, Journal Entry, Ledger Account, Assets, Liabilities,
# Equity, Revenue, Net profit iyo kuwa la mid ah). "Net income" isaga ayaa ka saaray: nidaamku meel kasta
# wuxuu yiraahdaa Net profit, Af Soomaaliguna waa Faa'iido saafi ah.

[cover]
title: Hagaha Isticmaalaha
subtitle: Sukaan — nidaamka lagu maamulo dhismayaasha, kiraystayaasha iyo lacagta
role: Maamulaha Shirkadda — Admin
date: 16 Noofembar 2026
version: Qaybta koowaad — toban shaasho

[about]
## Shaqadaadu waa tan
body: Adigu waa qofka shirkadda oo dhan nidaamka uga masuulka ah. Maamulaha dhismuhu (**Manager**) maalin kasta lacagta ayuu qoraa; adiguna waxaad hubisaa in wixii la qoray ay buugga shirkadda si sax ah u galeen. Hagahani shan shaqo ayuu ka hadlayaa: taariikhda bilowga buugaha (**System Start Date**) ayaad dejisaa, liiska xisaabaadka (**Chart of Accounts**) ayaad ilaalisaa, shaqaalaha ayaad nidaamka u furtaa oo dhismayaashooda u qoondaysaa, **Invoice** ayaad sameysaa oo baabi'isaa, laba warbixinood ayaadna akhridaa — **Profit & Loss** iyo **Balance Sheet**.
 
 Shirkaddu waxay kugu kalsoon tahay hal shay oo ka weyn kuwa kale: **in tirooyinka buuggu run yihiin.** Buugga xisaabta (**Books**) maamulaha dhismuhu ma arko; adiga ayaa arka. Haddii tiro khaldan buugga gasho, adiga ayaa ah qofka ogaan kara, adiga ayaana ah qofka sixi kara.
 
 Waxaad aragtaa dhismayaasha shirkadda oo dhan, ma aha qaar ka mid ah. Shaashadaha maalinlaha ah — **Register Tenant**, **Invoices**, **Record Payment** iyo su'aasha xaqiijinta lacagta — adiguna waad leedahay, waana isla kuwii maamulaha dhismaha. Waxay ku qoran yihiin hagaha Maamulaha Dhismaha, halkanna laguma celin.

[screen]
## Dashboard
shot: 01-dashboard
purpose: Shaashadda ugu horreysa ee aad aragto marka aad gasho. Waxay ku tusaysaa shirkadda oo dhan: cutubyada, kiraystayaasha, lacagta la qaatay, inta weli la leeyahay, iyo dhisme kasta sida uu yahay.
fields:
- **Period** — muddada tirooyinka lacagtu ka hadlayaan: **All time**, **Month**, **Year** ama **Custom**. Marka aad beddesho, tirooyinku isla markiiba way is beddelaan.
- **Building** — hal dhisme dooro, ama **All buildings**. Kani wuxuu sugaa in aad **Apply** riixdo.
- **Add Tenant**, **Record Payment**, **New Lease**, **Add Unit**, **Maintenance**, **Reports** — batoonno degdeg ah oo ku geeya shaashad kale. **Record Payment** wuxuu ku geynayaa liiska qaansheegadaha aan la bixin, waayo lacag kasta **Invoice** ayaa lagu qoraa.
- **Start here** — waxay muuqataa oo keliya marka shirkaddu aanay weli lahayn dhisme ama cutub: "Add your first building", ka dibna "Add your first unit". Marka labadaba la dhammeeyo, way baxdaa.
- **Total units**, **Occupied**, **Vacant**, **Tenants** — tirada cutubyada, inta **Occupied** ah (degan), inta **Vacant** ah (madhan), iyo kiraystayaasha leh heshiis socda.
- **Total collected** — wadarta lacagta la qaatay: kiro, **Security deposit** iyo **Service charge** oo la isku daray. Waxay raacdaa bisha qaansheegaddu ka hadlayso, ma aha maalinta lacagta la keenay.
- **Rent collected** — qaybta kirada ee lacagtaas ka mid ah.
- **Security deposit** — qaybta lacag dammaanad ah. Lacagtani dakhli ma aha: waa la hayaa, kiraystahana waa loo celin doonaa.
- **Outstanding** — lacagta **Invoice** laga soo saaray ee weli lama bixin.
- **Net income** — **Total collected** oo laga jaray **Expense**-yada muddadaas la qoray. Hoostiisa waxaa ku qoran waxa ay ka kooban tahay: wax walba oo la qaatay, oo laga jaray kharashyada — ma aha faa'iido. Ogow: **Total collected** waxaa ku jira **Security deposit**, sidaas darteed tiradani ma aha faa'iidada shirkadda. Faa'iidada ka eeg **Profit & Loss** (shaashadda 9).
- **Services Collected** — qaybta **Service charge** ee la qaatay. Ma muuqato haddii aanay jirin.
- Kaararka dhismayaasha, **Pending maintenance** iyo **Recent expenses** — dhisme kasta cutubyadiisa, codsiyada dayactir ee furan, iyo kharashyadii ugu dambeeyay.
button: Shaashaddani waxba ma qorto oo lacag kama dhaqaajiso. **Apply** wuxuu tirooyinka u beddelaa dhismaha aad dooratay; **Reset** wuxuu ku celiyaa sidii hore. Batoonnada degdegga ah iyo magacyada la riixi karo waxay ku geynayaan shaashad kale, ee waxba ma beddelaan.
undone: none

[screen]
## System Start
shot: 02-system-start
purpose: Halkan ayaa buugga xisaabta shirkadda laga shidaa. Ilaa aad taariikhda bilowga buugaha dejiso, waxba buugga ma galaan: **Invoice** iyo **Payment** waa la qori karaa, laakiin **Chart of Accounts**, **Profit & Loss** iyo **Balance Sheet** tirooyin ma yeelanayaan, waxayna ku tusayaan digniinta "The books have not started." Waxaad ka helaysaa **Money & Books**, hoosta **Books**.
fields:
- Saddexda tallaabo ee bidixda — **System Start Date**, **Records from that day**, **Balances brought forward**. Mid kasta hoostiisa waxaa ku qoran halka uu marayo: "Not set", "Waiting for the date", "All posted", "To review" ama "Confirmed".
- **Start date** — taariikhda bilowga buugaha. **Waa waajib.** Maalin aan weli la gaarin lama dooran karo. Dhibicda cagaaran ee jadwalka ku taal waa **First recorded day**: maalintii ugu horreysay ee wax nidaamka lagu qoray.
- **Before …** — marka aad maalin doorato, sanduuqani wuxuu ku tusayaa immisa **Invoice** iyo **Payment** ayaa maalintaas ka horreeya. Kuwaas mid mid buugga looma geliyo; waa la isku daraa oo waxay noqdaan hadhaaga la soo guuriyay (shaashadda 4).
- **From … on** — immisa diiwaan ayaa maalintaas iyo wixii ka dambeeya ah. Mid kasta wuxuu helayaa **Journal Entry** u gaar ah: gelin buug-xisaabeed.
- **Save start date** — wuxuu furaa su'aasha xaqiijinta (shaashadda 3). Ma furmo ilaa aad maalin doorato.
- **Records from the start date** — marka buuggu bilaabmo: **Posted to the books** (inta buugga gashay), **Waiting** (inta weli sugaysa) iyo **Started** (taariikhda bilowga buugaha). Nidaamka ayaa iskiis u geliya; **Retry now** ama **Check again** ayaa dib u hubiya.
- **Balances brought forward** — tallaabada saddexaad (shaashadda 4). Way xiran tahay ilaa maalinta la dejiyo.
- **Where Tenant balances stand today** — **Tenant Receivable**: lacagta kiraystayaasha lagu leeyahay, oo loo kala saaray **Rent**, **Security deposits**, **Water**, **Electricity**, **Waste** iyo **Total owed**. **Security Deposits**: **Invoiced**, **Received** iyo **Not yet received**.
- **Change date** — wuxuu muuqdaa marka maalinta la kaydiyo ka dib. Haddii wax buugga galeen, wuxuu ku weydiinayaa **New start date** iyo **Reason** — sababtu **waa waajib**.
button: Shaashaddani iyada oo keliya waxba ma qorto. **Save start date** wuxuu furayaa su'aal xaqiijin ah; buuggu wuxuu bilaabmayaa marka aad halkaas ka xaqiijiso.
undone: none

[screen]
## Start the books on …?
shot: 03-start-the-books
purpose: Sanduuqan ayaa soo baxa marka aad **Save start date** riixdo. Waa fursaddaada ugu dambeysa ee aad maalinta ku hubiso, waayo marka hal gelin buug-xisaabeed la qoro, maalintu way xirmaysaa.
fields:
- Cinwaanka — wuxuu kuu soo celinayaa maalinta aad dooratay. Hubi.
- **Brought forward** — immisa **Invoice** iyo immisa **Payment** ayaa maalintaas ka horreeya. Kuwaasi buugga mid mid uma galayaan; waxay sugayaan shaashadda 4.
- **Posted now** — immisa diiwaan ayaa hadda buugga gelaya, "each with its own entry": mid kasta gelintiisa buug-xisaabeed.
- Digniin — haddii ay muuqato, akhri inta aanad sii socon: waxay sheegaysaa diiwaan nidaamku dhib ka filayo.
- **Cancel** — wax ma dhacaan; waxaad ku noqonaysaa shaashaddii.
- **Save and post** — buuggu wuu bilaabmayaa.
button: **Save and post** laba shay ayuu sameeyaa: maalinta ayuu kaydiyaa, **Invoice**, **Payment** iyo **Expense** kasta oo maalintaas ama ka dib ahna **Journal Entry** ayuu u qoraa. Lacag ma dhaqaaqdo — **Cash & Bank** waxba kama beddelmaan; waxa is beddelaya waa in buuggu hadda muujinayo wixii hore loo qoray. Maalintaas ka dib, wax kasta oo la qoro iskiis ayuu buugga u galaa. Waxaad arkaysaa fariinta "System Start Date saved".
undone: Buugga mar la shiday lama damin karo: ma jirto waddo lagu noqdo "Not set". Marka hal **Journal Entry** la qoro maalintu way xirantaa, waxaana lagu beddeli karaa oo keliya **Change date**, oo **Reason** qoraal ah kaa rabta. Beddelkaasi waxba ma tirtiro: gelinnadii buug-xisaabeed ee hore waa la rogaa ama kuwo cusub baa la qoraa, labaduna buugga way ku sii jiraan.

[screen]
## Balances brought forward
shot: 04-balances-brought-forward
purpose: Tani waa tallaabada saddexaad ee **System Start**, isla boggaas ayayna ku taal. Waxay ku tusaysaa waxa shirkaddu haysatay iyo waxa lagu lahaa taariikhda bilowga buugaha, oo laga xisaabiyay wixii maalintaas ka hor la qoray. Sadar kasta hubi, ka dibna hal mar xaqiiji.
fields:
- **Draft** — calaamadda sheegaysa in tirooyinkan aan weli la xaqiijin.
- **Assets** — hanti, waxa shirkaddu haysatay maalintaas: lacagta **Cash & Bank** ku jirtay iyo inta kiraystayaasha lagu lahaa.
- **Liabilities** — deyn, waxa shirkadda lagu lahaa: sida **Security deposit**-ka kiraystayaasha loo hayo.
- **Opening Balances equity** — farqiga u dhexeeya labadaas. Nidaamka ayaa xisaabiya; adigu ma qortid.
- **Opening Balance**, **Suggested**, **Amount** — saddexda tiir: magaca sadarka, tirada nidaamku ka soo saaray diiwaannada, iyo tirada aad adigu ansixinayso. **Amount** waad beddeli kartaa; sadarka aad beddeshay wuxuu qaadanayaa calaamadda "Edited".
- **Details** — wuxuu ku tusayaa diiwaannada tirada **Suggested** laga soo ururiyay.
- **Reset to suggested** — wuxuu tirtiraa wixii aad beddeshay.
- **Confirm balances** — wuxuu furaa su'aasha "Confirm the balances brought forward?". Ma furmo haddii tiro kasta eber tahay ama mid aanay tiro ahayn.
- **Note (optional)** — qoraal gaaban oo gelinta buug-xisaabeed la socda. Ikhtiyaari.
- **Confirm and post** — wuu xaqiijinayaa.
- "Nothing to bring forward — you are done" — tani ayaa muuqata haddii aan waxba la qorin taariikhda bilowga buugaha ka hor. Wax la xaqiijiyo ma jiraan.
button: **Confirm and post** wuxuu buugga ku qoraa hal **Journal Entry** oo taariikhdiisu tahay taariikhda bilowga buugaha: **Assets** dhinac, **Liabilities** dhinaca kale, farqiguna wuxuu galaa **Opening Balances equity**. Lacag ma dhaqaaqdo. Ka dib sadarradu way xirmayaan oo lama beddeli karo, waxaana muuqanaya **Confirmed** iyo **Posted**.
undone: Xaqiijintan si aamusnaan ah looma beddeli karo. Waddada keliya waa **Re-open**, oo **Reason** qoraal ah kaa rabta: gelintii buug-xisaabeed waa la rogaa, lama tirtiro, dib-u-furiddaasina waxay weligeed ku qornaanaysaa liiska **Re-opened before**, sababteedana way la socotaa.

[screen]
## Chart of Accounts
shot: 05-chart-of-accounts
purpose: Liiska xisaabaadka shirkadda: cinwaan kasta oo lacagta lagu kala saaro. Kuwa nidaamka ku dhex jira (**Built-in**) iskood ayay u buuxsamaan marka **Invoice**, **Payment** ama **Expense** la qoro; kuwa aad adigu darto waxay ku xirmaan nooca aad u doorato.
fields:
- **Assets**, **Liabilities**, **Equity**, **Revenue**, **Expenses** — shanta kaar ee sare: koox kasta wadarteeda iyo tirada xisaabaha ku jira. **Assets** waa hanti (waxa shirkaddu leedahay), **Liabilities** waa deyn (waxa shirkadda lagu leeyahay), **Revenue** waa dakhliga, **Expenses** waa kharashka.
- **Search accounts…** — magac ama lambar ku raadi.
- **Show deactivated** — tus xisaabaha la hakiyay.
- Safka xisaab kasta — lambarka, magaca, calaamadda **Built-in** haddii ay tahay mid nidaamka ku dhex jira, **Connected to** (waxa xisaabtan buuxiya), iyo hadhaaga. Riix safka si aad u aragto sadar kasta oo xisaabtaas galay iyo hadhaaga ka dib mid kasta.
- **View history** — isla taariikhdaas, laga furo saddexda dhibcood ee safka dhammaadkiisa.
- **Rename** — magaca beddel. Sadarradii hore isla xisaabtii ayay ku sii jiraan, magaca cusub hoostiisa.
- **Deactivate** / **Reactivate** — xisaab aad adigu dartay haki ama soo celi. Kuwa **Built-in** ah lama hakin karo.
- **Add account** — wuxuu furaa "Add a Ledger Account".
- **Name** — magaca xisaabta cusub. **Waa waajib.** Laba xisaabood isku magac ma noqon karaan.
- **Kind** — nooca: **Expense** (waxay noqonaysaa nooc kharash oo la dooran karo marka kharash la qorayo), **Revenue** (nooc dakhli), ama **Asset**, **Liability**, **Equity** — saddexdan dambe waxaa lagu isticmaalaa oo keliya **Manual Journals**.
button: **Add account** wuxuu liiska ku darayaa xisaab cusub oo hadhaageedu eber yahay. Lacag ma dhaqaaqdo. Haddii ay **Expense** tahay, isla markaas waxay ka soo muuqanaysaa liiska noocyada kharashka.
undone: Xisaab la daray lama tirtiri karo, nooceeda (**Kind**) lama beddeli karo. Waxa keliya ee la samayn karo waa **Rename** iyo **Deactivate**. Sidaas darteed **Kind** si fiican u dooro inta aanad **Add account** riixin.

[screen]
## Add user
shot: 06-add-user
purpose: Halkan ayaad qof nidaamka ugu furtaa, shaqadiisana u qoondaysaa. Waxaad ka timaaddaa **System**, ka dibna **Users**, ka dibna batoonka **New User**. Maamule dhisme (**Manager**) wuxuu arkayaa oo keliya dhismayaasha aad halkan ugu calaamadiso.
fields:
- **Full name** — magaca buuxa ee qofka. **Waa waajib.**
- **Email** — cinwaanka iimaylka; waa waxa uu qofku nidaamka ku galayo. **Waa waajib.** Hal iimayl hal qof oo keliya ayuu yeelan karaa.
- **Temporary password** — furaha sirta ah ee uu ku galayo, ugu yaraan 8 xaraf. **Waa waajib.** Adiga ayaa qoraya, adiga ayaana qofka gaarsiinaya: nidaamku fariin uma diro, mana ku qasbo inuu beddelo marka uu galo.
- **Phone** — lambarka taleefanka. Ikhtiyaari.
- **Role** — doorka qofka: **Admin** (maamulka shirkadda oo dhan), **Manager** (dhismayaal gaar ah), **Property owner** (milkiile arkaya hantidiisa) ama **Tenant** (kirayste arkaya xisaabtiisa). **Waa waajib.**
- **Assigned buildings** — waxay muuqataa marka **Role** uu yahay **Manager**: calaamadi ugu yaraan hal dhisme. Haddii aan dhisme jirin, marka hore dhisme samee.
- **Linked tenant profile** — waxay muuqataa marka **Role** uu yahay **Tenant**: dooro kiraystaha hore loo diiwaan geliyay ee qofkani yahay. Kirayste hore loo siiyay furaha kuma jiro liiska.
- **Cancel** — waxba lama kaydiyo.
- **Create user** — qofka wuu abuurayaa.
button: **Create user** wuxuu abuuraa qof nidaamka geli kara isla markaas. Lacag ma dhaqaaqdo. **Manager** cusub wuxuu arkayaa dhismayaasha aad u calaamadisay oo keliya; **Admin** cusub wuxuu arkayaa wax kasta oo aad adigu aragto, buugga xisaabtuna ha ku jiro. Waxaad arkaysaa fariinta "User created", waxaana lagugu celinayaa liiska **Users**.
undone: Iimaylka halkan lagu qoray dib looma isticmaali karo: xataa haddii qofka la tirtiro, isla iimaylkaas qof kale laguma abuuri karo — nidaamku wuxuu oranayaa "Email already registered". Sidaas darteed iimaylka si fiican u hubi inta aanad **Create user** riixin.

[screen]
## Create Invoice
shot: 07-create-invoice
purpose: Halkan ayaad **Invoice** ka samaysaa: kiro, **Security deposit**, biyo, koronto iyo qashin — mid keliya ama dhowr isku qaansheegad ah. Waxaad ka timaaddaa shaashadda **Invoices**, batoonka **Create Invoice**.
fields:
- **Tenant** — kiraystaha lacagta laga rabo. **Waa waajib.** Kirayste aan lahayn **Lease** socda qaansheegad looma samayn karo.
- **Unit** — cutubka lacagtu ka hadlayso. **Waa waajib.** Liisku wuxuu ka kooban yahay cutubyada kiraystahaasi heshiis ku leeyahay oo keliya.
- Kaarka kiraystaha — **Monthly rent**, **Lease billing**, **Security deposit** iyo **Deposit status**: "Not yet invoiced" ama "Already invoiced". Haddii uu muuqdo qoraalka "pending service charges", akhri qaybta batoonka ee hoose.
- **What to bill** — dooro waxa la dalbanayo: **Rent**, **Security deposit**, **Water**, **Electricity**, **Waste**. Mid aan la dooran karin sababtiisa ayaa ku qoran, sida "Already invoiced" ama "Tariff not set". **Rent only**, **Services only** iyo **Everything** waa doorashooyin degdeg ah.
- **Rent amount** — lacagta kirada. **Waa waajib** marka **Rent** la doorto. Heshiiska ayaa laga soo buuxiyay; waad beddeli kartaa.
- **Rent period** iyo **Rent period covers** — immisa bilood ayaa la dalbanayaa, iyo maalmaha ay tahay. Muddo kasta hal qaansheegad oo kiro ah ayaa loo oggol yahay.
- **Reading date** iyo **Current reading** — biyaha iyo korontada: maalinta mitirka la akhriyay iyo akhriska hadda. **Waa waajib** marka mid la doorto. Tiradu kama yaraan karto **Previous**. Nidaamka ayaa xisaabiya **Consumption**, **Tariff** iyo **Amount**.
- **Period start** iyo **Period end** — waxay muuqdaan oo keliya marka **Security deposit** keligiis la dalbanayo.
- **Due date** — maalinta ugu dambaysa ee lacagtu la rabo. **Waa waajib.**
- **Notes** — qoraal ku daabacmaya qaansheegadda. Ikhtiyaari.
- **Allow Waafi Pay (online)** — waxay muuqataa oo keliya haddii shirkaddu Waafi Pay leedahay: kiraystuhu mobile-kiisa ayuu ka bixin karaa.
- **Invoice total** — dhinaca midig: sadar kasta iyo wadarta. Hoosteeda waxaa ku qoran waxa weli ka dhiman, ama "Ready to create".
button: **Create invoice** wuxuu qaansheegadda siinayaa lambar, wuxuuna ku geynayaa boggeeda. Lacag ma dhaqaaqdo: waxa is beddelaya waa in kiraystuhu hadda lacagtaas lagu leeyahay, **Outstanding**-na ay korodho. Haddii buuggu bilaabmay, **Tenant Receivable** ayaa kordhaya; kiradu waxay gashaa **Rent Income** haddii cutubka shirkaddu leedahay, ama dhinaca **Owner**-ka haddii uu milkiile leeyahay; **Security deposit**-ku wuxuu galaa **Security Deposits Held**, oo ah lacag la hayo ee ma aha dakhli. Haddii kaarka kiraystuhu muujiyay "pending service charges", nidaamku isaga ayaa ku daraya kuwa muddadoodu ku dhammaatay muddada qaansheegadda ama ka hor — sidaas darteed wadarta bogga qaansheegaddu way ka badnaan kartaa **Invoice total**-kii foomku ku tusay.
undone: **Invoice** la sameeyay lama tirtiri karo. Waddada keliya ee looga noqdo waa **Cancel Invoice** — baabi'in — oo sabab qoraal ah kaa rabta (shaashadda 8); qaansheegaddu diiwaanka way ku sii jirtaa. Sidaas darteed **Tenant**, **Unit** iyo **Invoice total** hubi inta aanad riixin.

[screen]
## Are you sure?
shot: 08-cancel-invoice
purpose: Sanduuqan ayaa soo baxa marka aad bogga qaansheegadda ka riixdo **Cancel Invoice** (hoosta **Quick Actions**) ama **Cancel** (xagga sare). Halkan ayaa **Invoice** lagu baabi'iyaa. Batoonnadaasi ma muuqdaan haddii qaansheegaddu **PAID** tahay ama hore loo baabi'iyay.
fields:
- Qoraalka sare — wuxuu sheegayaa lambarka qaansheegadda la baabi'inayo. Hubi in uu yahay kii aad rabtay.
- **Why is it being cancelled?** — sababta. **Waa waajib.** Tusaale: "Billed to the wrong tenant". Sababtan waxaa lala kaydinayaa gelinta buug-xisaabeed ee qaansheegadda roga, si qof kasta oo mar dambe weydiiya uu u akhriyo.
- **Cancel** — halkan macnaheedu waa "ha baabi'in": sanduuqu wuu xirmayaa, waxbana ma dhacaan.
- **Yes, cancel invoice** — wuu baabi'inayaa. Ma furmo ilaa sabab la qoro.
button: **Yes, cancel invoice** wuxuu qaansheegadda ka dhigayaa **Cancelled**, hadhaageedana eber: kiraystaha lacagtaas lagama rabo mar dambe, **Outstanding**-na way yaraanaysaa. Lacag ma dhaqaaqdo. Haddii buuggu bilaabmay, gelintii buug-xisaabeed ee qaansheegaddu lahayd waa la rogayaa, sababtaaduna way la socotaa. Qaansheegaddu lama tirtiro: waxay u guuraysaa tabka **Cancelled** ee shaashadda **Invoices**. Haddii qaansheegaddu **Payment** leedahay, nidaamku wuu diidayaa: "This Invoice has Payments. Cancel its Payments first, then cancel the Invoice."
undone: Baabi'in lagama noqon karo: ma jiro batoon qaansheegad la baabi'iyay soo celiya, lamana beddeli karo. Haddii khalad lagu baabi'iyay, waa in mid cusub la sameeyo, lambar cusubna ay qaadato.

[screen]
## Profit & Loss
shot: 09-profit-and-loss
purpose: Dakhliga la kasbaday iyo kharashka la galay muddo gudaheed, oo buugga laga akhriyay. Tani waa meesha faa'iidada shirkadda laga eego. **Security deposit** iyo kirada milkiilayaasha halkan dakhli kuma aha. Waxaad ka helaysaa **Money & Books**, hoosta **Statements**.
fields:
- **From** iyo **To** — bilowga iyo dhammaadka muddada. Markaad furto waxay taagan yihiin bilowga bishan ilaa maanta. **From** kama dambayn karo **To**.
- **Quick period** — **This month**, **Last month**, **This quarter**, **This year**, **Last year**.
- **Compare with previous period** — tiir labaad ku dar oo muujinaya muddadii ka horreysay.
- **Revenue** — dakhliga muddadaas la kasbaday.
- **Expenses** — kharashka muddadaas, oo ay ku jirto qiimaha alaabta dukaanka laga iibiyay.
- **Net profit** — **Revenue** oo laga jaray **Expenses**: faa'iido saafi ah, ama khasaaraha haddii ay casaan tahay.
- **Where the profit came from** — shan tiro: **Service Fees**, **Owner Service Charges**, **Service profit**, **Shop gross profit** iyo **Stock losses**.
- Jadwalka — **Revenue**, **Cost of Shop sales**, **Gross profit**, **Expenses**, ugu dambeynna **Net profit**; xisaab kasta sadarkeeda. Riix magaca xisaab si aad u aragto wixii galay.
- Digniinta — haddii buuggu aanu bilaaban, ama hadhaaga bilowga aan weli la xaqiijin, halkan ayay ku qoran tahay; warbixintuna way dhimman tahay ilaa taas la dhammeeyo.
- **Print** iyo **CSV** — daabac, ama fayl ahaan u soo deji.
button: Shaashaddani waxba ma qorto oo lacag kama dhaqaajiso; waa akhris keliya. **CSV** wuxuu kombiyuutarkaaga ku soo dejinayaa fayl ay ku qoran yihiin isla tirooyinkan.
undone: none

[screen]
## Balance Sheet
shot: 10-balance-sheet
purpose: Waxa shirkaddu leedahay, waxa lagu leeyahay, iyo waxa u hadhay — maalin gaar ah, oo buugga laga akhriyay. Waxaad ka helaysaa **Money & Books**, hoosta **Statements**.
fields:
- **As of** — maalinta aad rabto in aad ogaato. Markaad furto waa maanta.
- **Assets** — hanti, waxa shirkaddu leedahay maalintaas: lacagta **Cash & Bank** ku jirta, inta kiraystayaasha lagu leeyahay, iyo wixii la mid ah.
- **Liabilities** — deyn, waxa shirkadda lagu leeyahay: **Security deposit**-ka kiraystayaasha loo hayo, lacagta milkiilayaasha loo hayo, iyo wixii la mid ah.
- **Equity** — saami: waxa milkiilaha u hadha marka deynta hantida laga jaro.
- Jadwalka — **Assets** iyo **Total assets**; **Liabilities** iyo **Total liabilities**; **Equity**, oo ay ku jiraan "Profit of earlier years (Retained Earnings)" iyo "Profit this year (to date)", iyo **Total equity**.
- **Total liabilities and equity** — waa in ay la mid noqoto **Total assets**.
- **Balanced** — calaamadda sheegaysa in labada dhinac is le'eg yihiin. Haddii aanay is le'ekayn waxaad arkaysaa "Out by" iyo sadarka **Difference**: taasi waa calaamad in buugga wax ka khaldan yihiin. Ha iska dhaafin; la xiriir taageerada Sukaan.
- **Print** iyo **CSV** — daabac, ama fayl ahaan u soo deji.
button: Shaashaddani waxba ma qorto oo lacag kama dhaqaajiso; waa akhris keliya.
undone: none

[cannot]
## Waxa aadan samayn karin, iyo sababta
body: Qaybtan waxay joojinaysaa in aad u malayso nidaamku inuu khaldan yahay marka uu wax kaa diido. Mid kasta oo hoos ku qoran waa go'aan la qaatay, ee ma aha cilad.
- **Invoice** lama tirtiri karo. Bogga qaansheegadda batoon **Delete** ma leh — waa laga saaray, maxaa yeelay nidaamku mar kasta wuu diidayaa. Waxa aad samayn karto waa **Baabi'in**. Waayo: qaansheegad waa lacag shirkaddu tiri waa la igu leeyahay; waa in ay diiwaanka ku sii jirto, xataa haddii la baabi'iyo.
- **Invoice** leh **Payment** lama baabi'in karo. Marka hore lacag-bixinteeda baabi'i, ka dibna qaansheegadda. Waayo: lacag la qaatay waa in ay had iyo jeer qaansheegad ku tiirsanaato.
- Laba **Invoice** oo kiro ah isku muddo looma samayn karo isla kiraystaha iyo isla cutubka. Nidaamku wuxuu ku tusayaa tii hore, wuxuuna ku siinayaa waddo aad ku furto. Biyaha, korontada ama **Security deposit** ku dar tii hore, ama **Rent** ka saar si ay qaansheegad gooni ah u noqdaan.
- **Security deposit** laba jeer lama dalban karo hal heshiis. Marka mar la dalbado, doorashadiisu way xirmaysaa: "Already invoiced".
- Kiro laguma dalban karo cutub aan **Property Management** ku jirin maalmaha qaansheegaddu ka hadlayso. Waayo: cutub shirkaddu maalmahaas maamulin, kiradiisu ma aha mid shirkaddu dalban karto. Nidaamku cutubka magaciisa ayuu kuugu sheegayaa.
- **Start date** maalin aan weli la gaarin lama dhigi karo, **System Start Date**-na si fudud looma beddeli karo marka wax buugga galeen. **Change date** sabab ayuu kaa rabaa; haddii **Manual Journals** ay jiraan oo ka horreeya maalinta cusub, marka hore kuwaas waa in la rogo.
- Xisaab **Built-in** ah lama hakin karo, xisaabaha **Cash & Bank**-na halkan magacooda lagama beddelo — ka beddel shaashadda **Cash & Bank**. Waayo: kuwaas nidaamka ayaa lacagta iskiis u geliya.
- **Manager** aan dhisme lahayn lama abuuri karo. Waayo: maamule aan dhisme loo qoondayn waxba ma arki karo.
- Naftaada ma tirtiri kartid, ma hakin kartid, doorkaagana (**Role**) ma beddeli kartid.
- Shaqaale ka badan inta qorshaha shirkaddaadu oggol yahay ma abuuri kartid. Nidaamku wuxuu kuu sheegayaa tirada la oggol yahay iyo inta aad hadda haysato; la xiriir taageerada Sukaan si qorshaha loo ballaariyo.
- **Association Management** iyo **Real Estate** — haddii shirkaddaadu aanay haysan, haba yaraatee ma muuqdaan: liiska bidix kuma jiraan, cinwaan gacanta lagu qorayna wuxuu kugu celinayaa **Dashboard**. Ma aha cilad, mana aha wax xiran: shirkaddaadu ma haysato.

[later]
## Weli ma diyaarna, ama qaybtan kuma jiraan
body: Ka ugu horreeya nidaamka weli laguma dhisin. Kuwa ka dambeeya way dhisan yihiin, laakiin qaybta koowaad ee hagahan kuma jiraan; sawir halkan kuma laha, lagumana sharxin.
- **Bisha xidhiddeeda** — nidaamku weli ma laha shaashad bil lagu xiro. Sidaas darteed hagahani kuma barayo sida bil loo xiro. Waxa aad samayn karto waa in aad **Profit & Loss** iyo **Balance Sheet** bisha dhammaadkeeda daabacdo oo kaydsato.
- **Manual Journals**, **Account Balances** iyo **Expenses** (tabka buugga) — qaybta labaad.
- **Cash & Bank**, **Bank Deposits**, **Payment Methods** — qaybta labaad.
- **Properties**, **Units**, **Owners**, **Leases** — diiwaanka dhismayaasha iyo heshiisyada; qaybta labaad.
- **Register Tenant**, **Invoices**, **Record Payment** — waxay ku qoran yihiin hagaha Maamulaha Dhismaha; adiguna isla shaashadahaas ayaad isticmaashaa.

[glossary]
## Erayada shaashadda ku qoran
body: Eraygu wuxuu ku qoran yahay Ingiriisi sida uu shaashadda ugu qoran yahay, macnihiisuna wuxuu ku xiga Af Soomaali. Erayadan waa kuwa milkiiluhu dhigay, mana jiro mid la maleeyay.
- **Tenant** — Kirayste.
- **Owner / Landlord** — Milkiile.
- **Unit** — Cutub kireysi: guri, qol ama dukaan la kireeyo.
- **Lease** — Heshiis kiro: qandaraas muddo iyo qiime leh.
- **Invoice** — Qaansheegad: warqad sheegaysa lacag la leeyahay.
- **Payment** — Lacag-bixin: lacag la bixiyay oo la diiwaan geliyay.
- **Cash & Bank** — Lacagta iyo bangiga: xisaabta lacagtu gashay.
- **Due date** — Taariikhda dhammaadka: maalinta ugu dambaysa ee lacagtu la rabo.
- **Cancel** (qaansheegad) — **Baabi'in** — qaansheegaddu way joogsatay, lamana tirtirin. Diiwaanka way ku hadhaysaa, sababteeduna way la socotaa; lacag mar dambe lagama sugayo.
- **Security deposit** — Lacag dammaanad: la hayo, dib loo celiyo marka heshiisku dhammaado.
- **Outstanding** — Lacag weli la leeyahay: wakhtigeedu weli ma dhaafin.
- **Service charge** — Kharashka adeegga: korontada, biyaha, qashinka iyo kuwa la mid ah.
- **Expense** — Kharash: lacag shirkadu bixisay.
- **Net profit** — Faa'iido saafi ah.
- **Maintenance** — Dayactir.
- **Occupied** — Degan: ka soo horjeedka **Vacant**, madhan.
- **Vacant** — Madhan: cutub aan la kireyn.
- **Ledger** — Buug-xisaabeed: halka wax kastaa ugu dambeyntii ku qoran yahay.
- **Dashboard** — Bogga guud.
- **Period / Payment month** — Muddada / bisha lacag-bixinta.
- **System Start Date** — Taariikhda bilowga buugaha.
- **Journal Entry** — Gelin buug-xisaabeed.
- **Chart of Accounts** — Liiska xisaabaadka.
- **Ledger Account** — Xisaab.
- **Assets** — Hanti: waxa shirkaddu leedahay.
- **Liabilities** — Deyn: waxa shirkadda lagu leeyahay.
- **Equity** — Saami: waxa milkiilaha u hadha marka deynta hantida laga jaro.
- **Revenue** — Dakhli.
- **Gross profit** — Faa'iido guud: ka hor kharashyada.
- **Profit & Loss** — Faa'iido iyo Khasaare.
- **Balance Sheet** — Miisaanka xisaabeed.
- **Opening Balance** — Hadhaaga bilowga.
- **Balances brought forward** — Hadhaaga la soo guuriyay.
- **Tenant Receivable** — Lacagta kiraystayaasha lagu leeyahay.
- **Manual Journal** — Gelin gacan-qoraal ah.
- **Reverse** (gelin) — **Rogid** — gelintii hore waxaa la raaciyaa mid ka soo horjeedda, si labaduba ay u muuqdaan. Khaladku ma baaba'o: waa la saxaa, saxitaankuna waa la arkaa.
- **Re-open** — Dib-u-furid.
- **Deactivate** (xisaab) — **Hakin** — xisaabta gelinno cusub mar dambe looma isticmaali karo, laakiin taariikhdeedu way taallaa oo dib ayaa loo furi karaa. Kama duwana baabi'inta: baabi'inta dib looma celiyo.
- **Role** — Doorka qofka.
- **Admin** — Maamulaha Shirkadda.
- **Manager** — Maamulaha Dhismaha.
- **Tariff** — Qiimaha halkiiba.
- **Current reading** — Akhriska hadda.
- **Consumption** — Isticmaalka.
- **Built-in** — Mid nidaamka ku dhex jira.
- **Statement** — **Warbixin xisaabeed** — hal bog oo ku taxan wax kasta oo muddo gudaheed dhacay: lacagtii la soo saaray, tii la bixiyay iyo tii hadhay. Waa sheeko, ma'aha codsi — biil ma'aha.
- **Payment method** — **Habka lacag-bixinta** — sida lacagtu u timid: gacan, bangi ama mobile. System-ku wuu u baahan yahay inuu ogaado si uu xisaabta saxda ah ugu daro.
- **Journal line** — **Sadarka gelinta** — hal dhinac oo gelin ka mid ah: debit ama credit, hal xisaab. Gelin waxay ugu yaraan ka kooban tahay laba sadar oo is dheellitira.
