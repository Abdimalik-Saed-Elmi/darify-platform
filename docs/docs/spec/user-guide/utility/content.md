# Hagaha isticmaalaha — Maamulaha Adeegga (Service Provider Admin; doorka nidaamku u yaqaan UTILITY_ADMIN)
#
# SIDA LOO BEDDELO FAYLKAN (looma baahna aqoon farsamo)
#   * Sadarka "#" ku bilaabma waa qoraal gudaha oo buugga kuma muuqdo. Qoraalladani waa in ay ka horreeyaan [cover]; dhexda laguma qori karo.
#   * Shaashad kasta waxay ku bilaabmaa [screen], waxayna leedahay shanta qaybood ee la isku mid ah:
#       ## Magaca shaashadda      sida uu shaashadda ugu qoran yahay, Ingiriisi
#       shot:                     magaca sawirka ku jira shots/utility/
#       purpose:                  shaashaddan maxay u tahay (Af Soomaali)
#       fields:                   meel kasta oo la buuxinayo, siday u kala horreeyaan: - **English** — Af Soomaali
#       button:                   waxa dhacaya marka batoonka la riixo; haddii lacag dhaqaaqdo, xagee ka timid oo xagee aaday
#       undone:                   waxa aan dib loo celin karin — ama "none"
#   * Haddii sawirku maqan yahay, buugga ma dhismo. Sidaas darteed shaashad aan jirin lama qori karo.
#
# SAWIRRADA: kow iyo tobanka sawir ee hoos lagu magacaabay WELI LAMA QAADIN (17 Noofembar 2026). Ilaa la qaado,
# "build.mjs --role utility" wuu diidayaa — waana sax.
#
# XAGGEE LAGA SOO QAADAY: shaashad kasta waxaa laga akhriyay koodhka; nidaam socda lama furin, waxbana lama tijaabin.
#   API:  C:\dev\sukaan-wt\b15-int       src/routes/utility/index.ts iyo src/controller/utility/   (HEAD 774f526)
#   Web:  C:\dev\sukaan-wt\b13-land-web  app/dashboard/utility/                                    (HEAD 659ae02)
#
# ERAYADA: glossary.md sidiisa ayaa loo isticmaalay. Erayada shaashadahan ku qoran ee aan weli Af Soomaali loo dejin
# (Bill, Service provider, Previous reading, Previous balance, Fixed amount, Unit of measure, Payment instructions,
# Unpaid, Paid, Send, Resend, Remind, Bulk) Ingiriisi ayaa lagu daayay, waxaana la raaciyay sharraxaad cad. Midna lama turjumin.
# Magaca doorka "Maamulaha Adeegga" milkiiluhu weli ma ansixin.

[cover]
title: Hagaha Isticmaalaha
subtitle: Sukaan — nidaamka lagu maamulo dhismayaasha, kiraystayaasha iyo lacagta
role: Maamulaha Adeegga — Service Provider Admin
date: 17 Noofembar 2026
version: Qaybta koowaad — kow iyo toban shaasho

[about]
## Shaqadaadu waa tan
body: Adigu waa qofka adeegga dhismayaasha — korontada, biyaha ama qashinka — lacagtiisa ka dalba kiraystayaasha. Saddex shay ayaad samaysaa: bil kasta mitirka ayaad akhridaa oo cutub kasta **Bill** ayaad u sameysaa, **Bill**-kaas kiraystaha ayaad u dirtaa, marka lacagtu kuu timaaddana waxaad nidaamka ku calaamadisaa in la bixiyay. **Bill** waa warqadda sheegaysa inta adeegga laga rabo hal cutub hal muddo; ma aha **Invoice**-ka kirada, kaas waxaa sameeya maamulaha shirkadda (**Admin**).
 
 Shirkaddu waxay kugu kalsoon tahay hal shay oo ka weyn kuwa kale: **in akhriska mitirku sax yahay, cutubka saxda ahna lagu qoro.** Lacagta **Bill**-ka nidaamku isagaa xisaabiya — isticmaalka oo lagu dhuftay qiimaha halkiiba — sidaas darteed akhris khaldan waa lacag khaldan oo kirayste laga dalbaday.
 
 Hal shay ogow ka hor inta aadan bilaabin: lacagta kiraystuhu kuu keeno nidaamku ma qaado, mana geliyo **Cash & Bank** ama buugga shirkadda. Adiga ayaa gacantaada ama mobile money-gaaga ku qaada; nidaamku wuxuu keliya xusuustaa in **Bill**-kaas la bixiyay.
 
 Waxaad aragtaa oo keliya adeegyada adiga laguu xilsaaray iyo dhismayaasha adeeggaas loo qoondeeyay. Akoonkaaga waxaa kuu furay maamulaha shirkadda (**Admin**); haddii shaashaddu ku tiraahdo "No service providers assigned", isaga la xiriir.

[screen]
## Dashboard
shot: 01-dashboard
purpose: Shaashadda ugu horreysa ee aad aragto marka aad gasho. Waxay ku tusaysaa adeegyada laguu xilsaaray, inta **Bill** ee la sameeyay, inta weli lama bixin, iyo kuwii ugu dambeeyay.
fields:
- **Period** — muddada tirooyinku ka hadlayaan: **All time**, **Month**, **Year** ama **Custom**. Marka aad gasho waxay taagan tahay **Month**, oo ah bishan. Marka aad beddesho tirooyinku isla markiiba way is beddelaan. **Custom** wuxuu ku weydiinayaa **Start date** iyo **End date**.
- **New bill**, **Settings**, **View all bills** — saddex batoon oo degdeg ah oo ku geeya shaashad kale.
- Digniinta huruudda ah ee "needs billing configuration" — waxay muuqataa oo keliya marka adeeg aan weli qiime loo dejin. **Configure** wuxuu ku geynayaa **Settings** (shaashadda 2). Ilaa aad qiimaha dejiso, **Bill** lama samayn karo.
- **Your services** — hal kaar adeeg kasta oo laguu xilsaaray: magaciisa, nooca (**Electricity**, **Water** ama **Waste**) iyo qiimihiisa ("Rate … / KW" ama "Fixed fee …"). Kaarka gudihiisa: **Bills** (tirada), **Outstanding**, **Unpaid**, **Paid**, ka dibna **Usage** (ama **Collections** haddii ay qashin tahay) iyo **Collected**. Batoonka **Bill** wuxuu furayaa foomka adeeggaas; **Settings** wuxuu ku geynayaa qiimihiisa.
- **Occupied units** — degan: tirada cutubyada hadda heshiis socda leh ee ku yaal dhismayaasha laguu qoondeeyay. Tani waa tirada maanta, muddada aad dooratay ma raacdo.
- **Total bills** — tirada **Bill** ee muddadaas. Ogow: tiradan waxaa ku jira kuwa la baabi'iyay, halka **Total bills** ee shaashadda **Bills** (shaashadda 3) aanay ku jirin. Labada tiro sidaas ayay ku kala duwanaan karaan.
- **Outstanding** — wadarta **Total**-ka **Bill** kasta oo weli lama bixin. Ogow: **Total**-ka **Bill** cusub waxaa horeba ugu jira **Previous balance**, oo ah wixii **Bill**-yadii hore ee cutubkaas laga bixin. Sidaas darteed cutub laba **Bill** oo aan la bixin leh, deyntiisii hore halkan laba jeer ayaa lagu tiriyaa. Inta dhabta ah ee cutub lagu leeyahay ka eeg **Bill**-kiisa ugu dambeeya.
- **Unpaid** — tirada **Bill** ee weli lama bixin. Waxaa ku jira kuwa aan weli kiraystaha loo dirin.
- **Paid** — tirada **Bill** ee la bixiyay.
- **Usage & collections** — adeeg kasta: isticmaalka, **Billed** (inta la dalbaday), **Collected** (inta la bixiyay) iyo **Outstanding**. Tirooyinkani waxay tiriyaan kharashka isticmaalka oo keliya, **Previous balance** kuma jiro.
- **Recent bills** — siddeedii **Bill** ee ugu dambeeyay ee muddadaas: **Bill**, **Type**, **Unit**, **Date**, **Amount** iyo **Status**. Riix lambarka si aad u furto. **View all →** wuxuu ku geynayaa liiska oo dhan.
button: Shaashaddani waxba ma qorto oo lacag kama dhaqaajiso. **Apply** tirooyinka ayuu dib u soo qaadaa; **Reset** wuxuu **Period** ku celiyaa bishan. Batoonnada kale oo dhan waxay ku geynayaan shaashad kale, ee waxba ma beddelaan.
undone: none

[screen]
## Billing settings
shot: 02-billing-settings
purpose: Halkan ayaad ku dejisaa qiimaha adeeg kasta. Tani waa shaqada ugu horreysa: ilaa qiimaha la dejiyo, nidaamku **Bill** kuuma samaynayo. Waxaad ka heli kartaa liiska bidix: **Settings**, ka dibna **General**.
fields:
- Kaar adeeg kasta oo laguu xilsaaray — magaca, nooca, iyo "Metered rate configuration" (koronto iyo biyo: mitir ayaa la akhriyaa) ama "Fixed fee per billing period" (qashin: lacag go'an).
- **Rate per unit** — qiimaha halkiiba: inta la qaado hal KW oo koronto ah ama hal m³ oo biyo ah. **Waa waajib** koronto iyo biyo. Tusaale: 0.33.
- **Unit of measure** — waxa mitirku ku tiriyo: KW korontada, m³ biyaha. **Waa waajib.** Sida aad halkan ugu qorto ayuu **Bill** kasta ugu soo muuqanayaa.
- **Fixed amount per period** — qashinka oo keliya: lacagta go'an ee muddo kasta laga qaado cutub kasta. **Waa waajib** qashinka. Qashinku mitir ma laha; shaashaddu waxay ku leedahay "Waste bills are a flat fee. Meter readings are not used."
- **Payment instructions** — sida kiraystuhu lacagta kuugu soo dirayo: lambarka mobile money-ga ama xisaabta bangiga. Shaashaddu waxay leedahay "Shown on bills and receipts": **Bill** kasta iyo **Receipt** kasta ayay ku soo baxdaa. Ikhtiyaari, laakiin la'aanteed kiraystuhu ma oga meesha uu lacagta geeyo.
- **Unsaved changes** / **Saved** — calaamadda hoose ee kaarka: mid huruud ah marka aad wax beddeshay oo aadan kaydin, mid cagaaran marka la kaydiyay.
button: **Save billing** wuxuu kaydiyaa qiimaha adeeggaas keliya — kaar kasta batoonkiisa ayuu leeyahay — wuxuuna ku tusayaa "Billing settings saved". Lacag ma dhaqaaqdo. Wixii hadda ka dambeeya **Bill** kasta oo cusub qiimahan ayaa lagu xisaabinayaa. **Bill**-yadii hore sidoodii ayay ahaanayaan, ilaa mid ka mid ah aad **Edit** ku furto oo aad kaydiso.
undone: Qiimihii hore nidaamku ma hayo: marka aad **Save billing** riixdo, kan cusub ayaa meeshiisa galaya, kii horena meelna kuma qorna. Haddii aad u baahan tahay, qor ka hor inta aadan beddelin. Ogow sidoo kale: **Bill** hore oo koronto ama biyo ah oo aad **Edit** ku furto oo aad kaydiso, waxaa dib loogu xisaabinayaa qiimaha maanta halkan ku qoran, ma aha kii lagu sameeyay.

[screen]
## Bills
shot: 03-bills
purpose: Liiska **Bill** kasta oo socda, adeegyadaada oo dhan. Halkan ayaad ka bilowdaa shaqo kasta: mid cusub samee, mid hore fur, dir, ama calaamadi in la bixiyay.
fields:
- **Bulk bill** iyo **New bill** — labada batoon ee sare. **New bill** wuxuu furayaa foomka hal cutub (shaashadda 4); **Bulk bill** wuxuu furayaa kan cutubyo badan (shaashadda 5).
- **Total bills** — tirada **Bill** ee socda. Kuwa la baabi'iyay kuma jiraan.
- **Outstanding** — wadarta **Total**-ka kuwa weli lama bixin. Isla digniintii shaashadda 1: **Previous balance** ayaa ku jira, sidaas darteed deyn hore laba jeer ayaa la tirin karaa.
- **Unpaid** — tirada kuwa weli lama bixin.
- **Paid** — tirada kuwa la bixiyay, iyo boqolkiiba inta la ururiyay.
- **All** / **Unpaid** / **Paid** — saddexda tab. **Bill** aan weli la dirin iyo mid la diray labaduba waxay ku qoran yihiin **Unpaid**; liiskani kala ma saaro.
- **Search tenant, unit, bill #...** — ku raadi magaca kiraystaha, cutubka, dhismaha ama lambarka.
- **All months**, **Service type**, **Due date** — shaandhaynta: bisha **Bill**-ka la sameeyay, nooca adeegga, iyo taariikhda dhammaadka (**From** iyo **To**).
- Safka **Bill** kasta — **Bill #** (iyo magaca adeegga), **Type**, **Unit** (dhismaha, cutubka, kiraystaha iyo dabaqa), **Date**, **Total** iyo **Status**. Riix safka si aad u furto.
- Astaamaha safka dhammaadkiisa — **View bill**, **Edit bill**, **Send bill** (ama **Resend bill** haddii hore loo diray), **Record payment**, **Download invoice** iyo **Delete bill**. **Download invoice** wuxuu soo dejinayaa **Bill**-ka oo PDF ah; magaca ayaa "invoice" ah, laakiin waa **Bill**-kii.
button: Shaashaddani lafteedu waxba ma qorto. Astaamaha safka ayaa wax beddela, mid kastana wuxuu marka hore furayaa sanduuq xaqiijin ah: **Send bill** (shaashadda 7), **Record payment** (shaashadda 8) iyo **Delete bill** (shaashadda 9). **Edit bill** wuxuu furayaa shaashadda 10.
undone: none

[screen]
## Create bill
shot: 04-create-bill
purpose: Halkan ayaad **Bill** uga sameysaa hal cutub oo degan. Tabka **Single** ayaa u taagan; tabka **Bulk** waa shaashadda 5.
fields:
- **Service type** — dooro adeegga aad lacagtiisa dalbanayso: **Electricity**, **Water** ama **Waste**. Waxaa muuqda oo keliya kuwa laguu xilsaaray. Hoosteeda waxaa ku soo baxaya "Billing as" iyo magaca adeegga.
- **Service provider** — waxay muuqataa oo keliya haddii laba adeeg oo isku nooc ah laguu xilsaaray; dooro midka. **Waa waajib** markaas.
- **Occupied unit** — cutubka. **Waa waajib.** Ku raadi lambarka cutubka, magaca dhismaha ama kiraystaha. Liiska waxaa ku jira oo keliya cutubyada **Occupied** ah — kuwa heshiis socda leh — ee ku yaal dhismayaasha adeeggan loo qoondeeyay. Cutub **Vacant** ah kuma jiro.
- **Period start** iyo **Period end** — muddada **Bill**-ku ka hadlayo. Nidaamku wuxuu kuu soo buuxiyaa bishan bilowgeeda iyo dhammaadkeeda.
- **Due date** — taariikhda dhammaadka. Nidaamku wuxuu kuu soo buuxiyaa maalinta 5-aad ee isla bishan; haddii maalintaasi horeba tagtay, beddel.
- **Previous reading** — akhriskii hore ee mitirka. Nidaamku wuxuu ka soo qaadaa **Bill**-kii ugu dambeeyay ee cutubkan oo aan la baabi'in. Waad beddeli kartaa haddii uu khaldan yahay. Cutub aan weligii **Bill** lahayn waa 0.
- **Current reading** — akhriska hadda: tirada mitirku maanta marayo. **Waa waajib** koronto iyo biyo. Kama yaraan karo **Previous reading**.
- **Fixed amount** — qashinka oo keliya: lacagta go'an. **Waa waajib** qashinka. Wuxuu ka yimaadaa **Settings**; halkan waad ka beddeli kartaa **Bill**-kan keliya.
- **Previous balance** — inta kiraystaha hadda cutubka deggan uu weli ka bixin **Bill**-yadiisii hore ee adeeggan. Nidaamku isagaa soo buuxiya. Deyntii kirayste hore u degganaa kuma soo darto kan cusub.
- **Total due** — nidaamku isagaa xisaabiya: isticmaalka (**Current reading** oo laga jaray **Previous reading**) oo lagu dhuftay qiimaha halkiiba, lagu daray **Previous balance**. Qashinka: **Fixed amount** lagu daray **Previous balance**.
- **Notes** — wixii lagu xusayo. Ikhtiyaari. Shaashaddu waxay leedahay "visible on the bill": kiraystuhu wuu arkayaa.
button: **Save bill** wuxuu **Bill**-ka siinayaa lambar (sida Bill-26-0417), wuxuu ku tusayaa "Bill created", wuxuuna ku geynayaa boggiisa (shaashadda 6). Lacag ma dhaqaaqdo, buugga shirkaddana waxba ma galaan. **Bill**-ku wuxuu noqonayaa **Unpaid**, laakiin **kiraystuhu weli ma arko**: boggiisa kuma soo baxayo ilaa aad dirto (shaashadda 7). Haddii nidaamku diido, sababta ayuu kuu sheegayaa — tusaale "Current reading cannot be less than previous reading".
undone: **Bill** la kaydiyay lama tirtiri karo; waxa keliya ee jira waa in la baabi'iyo (shaashadda 9), baabi'intaasna dib looma celin karo. Cutubka, muddada, **Due date** iyo **Notes** shaashadda **Edit bill** kama beddeli kartid — haddii midkood khaldan yahay, **Bill**-ka baabi'i oo mid cusub samee. Nidaamku kaama hor istaagayo in aad isla cutubka iyo isla muddada laba **Bill** u sameyso; adiga ayaa hubinaya in aadan mid hore u samayn.

[screen]
## Bulk bill
shot: 05-bulk-bill
purpose: Isla foomkii **Create bill**, tabka **Bulk**: cutubyo badan hal mar ayaad **Bill** uga sameysaa, hal adeeg iyo hal muddo. Waxaad ka furi kartaa batoonka **Bulk bill** ee shaashadda **Bills**.
fields:
- **Service type** — sidii shaashadda 4: hal adeeg ayaa la dooranayaa dhammaan safafka.
- **Period start**, **Period end** iyo **Due date** — hal mar ayaa la qorayaa, cutub kasta oo liiska ku jirana way u wada dhigmayaan.
- **Line items** — saf kasta waa hal cutub, wuxuuna noqonayaa **Bill** gooni ah.
- **Unit** — cutubka safkaas. Cutub liiska horeba ugu jira mar labaad lama dooran karo; nidaamku wuxuu ku oranayaa "is already in this batch".
- **Previous** iyo **Current** — akhriskii hore iyo akhriska hadda ee cutubkaas. **Current** waa waajib, kamana yaraan karo **Previous**. Qashinka halkoodii waxaa ku jira **Fixed amount**.
- **Balance** — **Previous balance**-ka cutubkaas; nidaamku isagaa soo buuxiya.
- **Total** — wadarta safkaas, nidaamku isagaa xisaabiya.
- **Add row** — saf cusub ayuu ku darayaa; astaanta safka dhammaadkiisa ayaa saf saarta. Ugu badnaan boqol saf hal mar.
- Sadarka hoose — tirada **Bill** ee la samaynayo iyo wadartooda, tusaale "12 bills · $184.50".
- **Notes** — foomka wuu ku yaal, laakiin tabka **Bulk** qoraalkaas lama kaydiyo. Haddii **Bill** qoraal u baahan yahay, **Single** ku samee.
button: **Save bills** wuxuu saf kasta u sameeyaa **Bill** gooni ah oo lambar leh, mid mid, siday u kala horreeyaan. Marka uu dhammeeyo wuxuu ku tusayaa "12 bills created", wuxuuna ku celinayaa liiska **Bills**. Lacag ma dhaqaaqdo. Midkoodna kiraystaha looma dirin: mid kasta gooni ayaa loo dirayaa (shaashadda 7).
undone: Haddii saf nidaamku diido, **safafkii ka horreeyay horeba waa la kaydiyay**, kuwa ka dambeeyana lama samayn. Fariinta diidmadu cutubka magaciisa kuma sheegto ee waxay ku qoran tahay lambar gudaha ah. Sidaas darteed **ha riixin Save bills mar labaad**: marka hore tag liiska **Bills**, eeg kuwa la sameeyay, ka dibna foomka ka saar safafkaas. Haddii kale isla cutubyadaas laba **Bill** ayay yeelanayaan, nidaamkuna kaama hor istaagayo. **Bill** kasta oo la kaydiyay lama tirtiri karo, waa la baabi'in karaa oo keliya.

[screen]
## View bill
shot: 06-view-bill
purpose: Bogga hal **Bill**. Cinwaankiisu waa lambarka **Bill**-ka; liiska waxaad kaga furtaa astaanta **View bill** ama riixidda safka. Halkan ayaad ka aragtaa wax kasta oo ku saabsan, shaqo kasta oo lagu samayn karana halkan ayay ka bilaabataa.
fields:
- Madaxa — xaaladda (**Unpaid** ama **Paid**), nooca adeegga, lambarka **Bill**-ka, magaca kiraystaha iyo cutubka, iyo magaca adeegga.
- **Amount due** — inta weli la leeyahay. Marka **Bill**-ka la bixiyo waxay noqonaysaa 0.
- **Total** — wadarta **Bill**-ka.
- **Usage** — isticmaalka: inta mitirku tiriyay muddadaas. Qashinka waxay ku qoran tahay "Fixed fee".
- **Due date** — taariikhda dhammaadka, hoosteedana muddada **Bill**-ku ka hadlayo.
- **Customer & Location** — **Customer** (kiraystaha), **House / ID** (lambarka cutubka), **Area**, **Unit** iyo **Floor**.
- **Billing details** — **Issue date** (maalinta la sameeyay), **Billing period**, **Previous reading**, **Current reading**, **Units used** (isticmaalka), **Rate** (qiimaha halkiiba), **Usage cost** (isticmaalka oo qiimaha lagu dhuftay), **Previous balance**, **Total**, **Notes**, iyo **Paid on** marka la bixiyo.
- **Quick actions** — isla batoonnada sare oo liis ah, iyo **All bills** oo kugu celinaya liiska.
- **Bill preview** — **Bill**-ka sida uu warqadda ugu soo baxayo.
button: **View PDF**, **Download PDF** iyo **Print** waxay soo saaraan warqadda; waxba ma beddelaan. **Edit** wuxuu furayaa shaashadda 10. **Send** — ama **Resend** haddii hore loo diray — wuxuu furayaa shaashadda 7. **Remind** wuxuu muuqdaa oo keliya marka **Bill**-ka la diray weli lama bixin; hagahan qaybtiisa koowaad kuma jiro. **Record payment** wuxuu furayaa shaashadda 8. **Delete** wuxuu furayaa shaashadda 9. Saddexdan dambe midkoodna waxba ma sameeyo ilaa aad sanduuqiisa ka xaqiijiso.
undone: none

[screen]
## Send bill to tenant
shot: 07-send-bill
purpose: Sanduuqan ayaa soo baxa marka aad **Send** riixdo. Halkan ayaad **Bill**-ka ugu dirtaa kiraystaha fariin ahaan — SMS, WhatsApp ama iimayl. Diristani waa waxa **Bill**-ka ka dhiga mid kiraystuhu boggiisa ka arki karo.
fields:
- Kaarka sare — magaca kiraystaha, taleefankiisa iyo iimaylkiisa ("No phone" ama "No email" haddii aanay jirin), lambarka **Bill**-ka, dhismaha iyo cutubka, lacagta, iyo **Due date**.
- **Delivery channels** — dooro hal ama in ka badan: **SMS (Text Message)**, **WhatsApp Message**, **Email**. Mid aan weli la habayn lama dooran karo; marka aad dul istaagto wuxuu ku oranayaa meesha laga habeeyo, tusaale "Configure SMS in Settings → Integrations".
- **Phone (SMS & WhatsApp)** — lambarka fariintu u socoto. Nidaamku wuxuu soo buuxiyaa kan kiraystaha; waad beddeli kartaa. **Waa waajib** haddii aad SMS ama WhatsApp doorato.
- **Email** — cinwaanka iimaylka. **Waa waajib** haddii aad **Email** doorato.
- **Message** — qoraalka fariinta, mid kanaal kasta. Nidaamku wuxuu kuu soo diyaariyaa mid; waad beddeli kartaa. **Reset** wuxuu ku celiyaa kii nidaamka. Erayada ku jira qaansooyinka, sida {tenantName} iyo {amount}, ha taaban: nidaamka ayaa magaca iyo lacagta dhabta ah geliya.
- **Email subject** — cinwaanka iimaylka, haddii **Email** la doortay.
- **Attach bill PDF to email and WhatsApp** — **Bill**-ka oo PDF ah ayaa fariinta lagu lifaaqayaa. SMS lifaaq ma qaado.
- **Cancel** — wax ma dhacaan.
- **Send bill** — wuxuu furayaa su'aal labaad oo xaqiijin ah; **Yes, send bill** ayaa dhab ahaan dira.
button: **Yes, send bill** fariimaha isla markiiba ayuu diraa. Haddii ugu yaraan hal kanaal ku guulaysto, **Bill**-ka waxaa lagu calaamadiyaa in la diray, wixii hadda ka dambeeyana kiraystuhu boggiisa ayuu ka arkayaa. Shaashaddu waxay ku tusaysaa kanaalka guulaystay, tusaale "Bill sent via SMS", iyo midka fashilmay iyo sababtiisa. Haddii dhammaan fashilmaan — "Send failed" — **Bill**-ku sidiisii ayuu ahaanayaa oo kiraystuhu ma arko. Lacag ma dhaqaaqdo.
undone: Fariin la diray dib looma soo celin karo. **Bill** la diray dib looma qarin karo: kiraystuhu boggiisa wuu ka arkayaa ilaa la baabi'iyo. Sidaas darteed lacagta iyo lambarka taleefanka ka hubi kaarka sare inta aadan **Yes, send bill** riixin. Haddii **Bill**-ka wax ka khaldan yihiin, marka hore sax (shaashadda 10), ka dibna dir.

[screen]
## Record payment
shot: 08-record-payment
purpose: Sanduuqan ayaa soo baxa marka aad **Record payment** riixdo. Halkan ayaad ku qortaa lacagta kiraystuhu keenay: inta ah, siday u timid, iyo lambarka haddii mid jiro. Samee oo keliya marka lacagtu gacantaada ama xisaabtaada soo gashay.
fields:
- **Bill** — lambarka **Bill**-ka, cinwaanka sanduuqa ku qoran.
- **Amount received** — inta la qaatay. Nidaamku wuxuu kuu soo buuxiyaa **Total**-ka oo dhan, waana inta ay badanaa noqoto. **Waa waajib.**
- **This bill asks …** — **Total**-ka **Bill**-ka, hoos ka qoran si aad u barbar dhigto. Lama beddeli karo.
- **How it arrived** — **Cash**, **Bank** ama **Mobile money**. **Waa waajib**; **Cash** ayuu horeba u taagan yahay.
- **Reference** — lambarka wareejinta ama rasiidka. Ka tag marka lacagtu gacan tahay.
- **Cancel** — wax ma dhacaan.
- **Record payment** — lacagta waxaa lagu qoraa **Bill**-ka, **Bill**-kana waxaa laga dhigaa **Paid**.
button: **Record payment** wuxuu ku qoraa **Bill**-ka inta la qaatay, siday u timid, lambarkii aad gelisay, iyo maalinta maanta ah (**Paid on**) — maalinta aad riixday, ma aha maalinta lacagta lagu siiyay, taariikh kalena lama dooran karo. Kadibna **Bill**-ka wuxuu noqonayaa **Paid**. **Nidaamku weli lacag ma dhaqaajiyo**: waxba ma galaan **Cash & Bank**, buugga shirkaddana waxba kuma qormaan — adeeg-bixiyuhu buug xisaabeed kuma laha nidaamkan. Habka lacag-bixinta wuxuu ku qornaanayaa **Bill**-ka, xisaab lagu darayo ma jirto. Kiraystuhu boggiisa wuxuu ka arkayaa in la bixiyay. **Previous balance**-ka **Bill**-ka xiga ee cutubkan wuu ka yaraanayaa inta **Bill**-kani ahaa.
undone: **Paid** dib looguma celin karo **Unpaid**: batoon sidaas sameeya ma jiro. Lacagta la qortayna lama saxi karo oo lama tirtiri karo. Markay **Bill**-ku **Paid** noqdo, **Edit bill**-na ma shaqaynayo mar dambe: lama beddeli karo lacagta **Bill**-ku weydiisanayo kadib markii la bixiyay. Haddii aad khalad ku calaamadisay, waddada keliya waa in **Bill**-ka la baabi'iyo (shaashadda 9) oo mid cusub la sameeyo — lambar cusub ayuu qaadanayaa, dibna waa in loo diro. Sidaas darteed **Amount received** iyo cinwaanka **Bill**-ka labadaba akhri inta aadan riixin, lacagtuna ha kuu soo gasho marka hore. Haddii qof kale isla daqiiqaddaas isla **Bill**-kaas qoray, kayga ayaa diidmo soo saaraya: tii hore way sii joogaysaa, taydana lama qorayo.

[screen]
## Cancel bill
shot: 09-cancel-bill
purpose: Sanduuqan ayaa soo baxa marka aad **Delete** ama **Delete bill** riixdo. Batoonku wuxuu yiraahdaa "Delete", laakiin **Bill**-ka lama tirtiro: waa la baabi'iyaa — wuu joogsanayaa, diiwaankana wuu ku sii jirayaa.
fields:
- Cinwaanka — "Cancel bill #…?" haddii **Bill**-ka aan weli la dirin; "Cancel unpaid bill?" haddii la diray; "Cancel paid bill?" haddii la bixiyay.
- Qoraalka — "will be marked as cancelled". Haddii **Bill**-ka la diray ama la bixiyay, digniin huruud ah ayaa raacda: "Cancelling may affect records and tenant history."
- **Keep bill** — wax ma dhacaan; **Bill**-ku sidiisii ayuu ahaanayaa.
- **Cancel bill** — **Bill**-ka waa la baabi'inayaa. Ogow: halkan **Cancel bill** waa batoonka wax baabi'iya, ma aha kan ka noqoshada; kan ka noqoshadu waa **Keep bill**.
- Sabab lagaama weydiiyo, meel lagu qorana ma jirto.
button: **Cancel bill** wuxuu **Bill**-ka ku calaamadiyaa in la baabi'iyay, wuxuu ku tusayaa "Bill cancelled", wuxuuna ku celinayaa liiska. Lacag ma dhaqaaqdo. Wixii ka dambeeya: **Bill**-ku liiska **Bills** kama muuqdo, kiraystuhuna boggiisa kama arko; **Outstanding** iyo **Previous balance**-ka cutubkaas way ka yaraanayaan; **Bill**-ka xiga ee cutubkaas **Previous reading**-kiisa waxaa laga soo qaadayaa kii ka horreeyay kan la baabi'iyay. **Total bills** ee **Dashboard**-ka se weli wuu ku tirinayaa.
undone: Baabi'in dib looma celin karo: batoon **Bill** la baabi'iyay soo celiya ma jiro, shaashad aad ka aragtana ma lihid — liiska **Bills** kuma jiro tab kuwa la baabi'iyay. **Bill** la bixiyay xataa waa la baabi'in karaa, nidaamkuna kaama hor istaagayo; haddii aad sidaas samayso, lacagtii aad qaadatay diiwaan kuma laha nidaamka. Haddii **Bill**-ka hore loo diray, fariintii kiraystaha gaartay way sii jirtaa; adiga ayaa u sheegaya in la baabi'iyay.

[screen]
## Edit bill
shot: 10-edit-bill
purpose: Halkan ayaad ku saxdaa akhriska ama lacagta **Bill** hore loo sameeyay. Cinwaanku waa "Edit bill #" iyo lambarka. Waxaa la beddeli karaa oo keliya tirooyinka; cutubka, kiraystaha, muddada iyo **Due date** halkan lagama beddelo.
fields:
- **Bill details** — dhismaha iyo cutubka, dabaqa, iyo magaca kiraystaha. Waa akhris oo keliya.
- Sadarka buluugga ah — "Unit:" iyo "Rate": waxa mitirku ku tiriyo iyo qiimaha halkiiba ee **Bill**-kan lagu sameeyay.
- **Previous reading (Akhris Hore)** — akhriskii hore ee mitirka.
- **Current reading (Akhris Danbe)** — akhriska hadda. **Waa waajib.** Kama yaraan karo **Previous reading**.
- **Fixed amount** — qashinka oo keliya, halkii labada akhris. **Waa waajib**, waana in uu eber ka weyn yahay.
- **Previous balance (Rest)** — inta hore looga lahaa. Hoosteeda waxaa ku qoran "Outstanding amount carried forward".
- **Total amount** — nidaamku isagaa xisaabiya marka aad tirooyinka beddesho.
- **Cancel** — waxba lama kaydiyo; waxaad ku noqonaysaa bogga **Bill**-ka.
button: Batoonka waxaa ku qoran **Save & send**, laakiin **wuu kaydiyaa oo keliya, ma diro**: wuxuu ku tusayaa "Bill saved", wuxuuna ku celinayaa bogga **Bill**-ka. Fariin kiraystaha uma tagto. Haddii **Bill**-ka hore loo diray oo aad lacagtiisa beddeshay, kiraystuhu boggiisa tirada cusub ayuu ka arkayaa, laakiin fariintii hore tii hore ayay sidday — **Resend** adiga ayaa riixaya (shaashadda 7). Ogow sidoo kale: koronto iyo biyo, nidaamku wuxuu dib ugu xisaabiyaa qiimaha maanta ku qoran **Settings**. Haddii qiimuhu is beddelay tan iyo markii **Bill**-ka la sameeyay, wadarta la kaydiyay way ka duwanaan kartaa **Total amount**-kii foomku ku tusay. Lacag ma dhaqaaqdo.
undone: Tirooyinkii hore meelna laguma kaydiyo: marka aad kaydiso, kuwa cusub ayaa meeshooda galaya, nidaamkuna ma qoro yaa beddelay iyo goorma. **Bill** la bixiyay xataa waa la beddeli karaa — wuxuu ahaanayaa **Paid**, laakiin **Total**-kiisu wuu is beddelayaa, lacagtii aad dhab ahaan qaadatayna diiwaan kale kuma laha. Sidaas darteed **Bill** la bixiyay ha beddelin haddii aanad hubin, tirooyinka horena qor inta aadan kaydin.

[screen]
## Units
shot: 11-units
purpose: Halkan ayaad hal cutub ka raadisaa oo aad ka aragtaa dhammaan **Bill**-yadiisa weli lama bixin — koronto, biyo iyo qashin — oo hal warbixin (**Statement**) ah. Waa shaashadda aad furto marka kirayste ku weydiiyo "immisa ayaa la igu leeyahay?"
fields:
- **Search unit** — ku raadi lambarka cutubka, dhismaha ama kiraystaha. Liiska waxaa ku jira cutubyada **Occupied** ah ee dhismayaasha adeegyadaada oo dhan loo qoondeeyay. Ilaa aad mid doorato, shaashaddu waxay leedahay "Select a unit to open its service statement".
- Madaxa cutubka — xaaladdiisa, tirada **Bill** ee sugaya ("2 pending bills"), lambarka cutubka, dhismaha, iyo magaca kiraystaha.
- **Total due** — wadarta **Total**-ka dhammaan **Bill**-yada cutubkan ee weli lama bixin. Isla digniintii **Outstanding**: haddii cutubku laba **Bill** oo isku adeeg ah oo aan la bixin leeyahay, kan dambe **Previous balance**-kiisa waxaa horeba ugu jira kii hore, sidaas darteed wadartani way ka badnaan kartaa inta dhabta ah. Barbar dhig **Total**-ka **Bill**-ka ugu dambeeya ee adeeg kasta.
- **Electricity**, **Water**, **Waste** — wadarta nooc kasta, haddii uu **Bill** sugaya leeyahay.
- **Unit profile** — **Building**, **Unit number**, **Floor**, **Type**, **Size**, **Rooms**, **Bathrooms**, **Address**, **Tenant**, **Phone** iyo **Email**. Waa akhris oo keliya; halkan lagama beddelo.
- Liiska **Bill**-yada — mid kasta lambarkiisa, **Unpaid**, muddadiisa, isticmaalkiisa, lacagtiisa iyo "Due" iyo taariikhda dhammaadka. Riix lambarka si aad u furto **Bill**-ka (shaashadda 6). Haddii aanay jirin: "This unit has no pending service bills."
- **Statement preview** — warbixinta sida ay warqadda ugu soo baxayso.
button: Shaashaddani waxba ma qorto oo lacag kama dhaqaajiso. **Download PDF** iyo **Print** waxay soo saaraan warbixinta. **Send reminder** wuxuu furayaa sanduuq kiraystaha loogu diro warbixinta oo dhan; hagahan qaybtiisa koowaad kuma jiro. Lacag-bixin halkan lagama qoro: fur **Bill**-ka, ka dibna **Record payment**.
undone: none

[cannot]
## Waxa aadan samayn karin, iyo sababta
body: Qaybtan waxay joojinaysaa in aad u malayso nidaamku inuu khaldan yahay marka uu wax kaa diido. Mid kasta oo hoos ku qoran waa sida nidaamka loo dhisay, ee ma aha cilad.
- **Bill** uma samayn kartid cutub aan **Occupied** ahayn. Cutub **Vacant** ah liiska raadinta kuma jiro. Waayo: **Bill**-ku wuxuu ku socdaa kiraystaha hadda cutubka deggan; cutub aan heshiis socda (**Lease**) lahayn qof lacagta laga dalbado ma leh. Nidaamku wuxuu oranayaa "Unit is not occupied or not available for billing" ama "Unit has no current tenant to bill".
- **Bill** uma samayn kartid cutub ku yaal dhisme aan adeeggaaga loo qoondayn: "This unit's building is not assigned to your service provider". Dhismayaasha maamulaha shirkadda (**Admin**) ayaa kuu qoondeeya.
- **Bill** ma samayn kartid ilaa qiimaha la dejiyo: "Configure rate per unit in Settings before creating bills", ama qashinka "Configure a fixed waste amount in Settings before creating bills". Marka hore shaashadda 2.
- **Current reading** kama yaraan karo **Previous reading**. Mitirku dib uma socdo; haddii akhriskii hore khaldanaa, kaas sax.
- Haddii adeeggu yahay mid shirkaddu iyadu leedahay, halkan **Bill** lagama sameeyo. Nidaamku wuxuu ku oranayaa in adeegyada noocaas ah uu maamulaha shirkaddu ka dalbado dhinaciisa: "Property Management → Rent & charges → Service Bills".
- **Bill** ma diri kartid haddii aan hal kanaal fariimeed la habayn. Batoonka **Send bill** wuu xirnaanayaa. Ilaa la habeeyo (**Settings**, ka dibna **Integrations**), **Bill**-ku wuxuu ku qoran yahay **Unpaid** laakiin kiraystuhu boggiisa kama arko.
- Qayb la bixiyay ma qori kartid. **Record payment** wuxuu **Bill**-ka oo dhan ka dhigaa **Paid**; lacag ka yar **Total**-ka lama geliyo.
- Lacag nidaamka kuma qaadan kartid, **Cash & Bank**-na ma lihid. Kiraystuhu boggiisa **Bill**-ka wuu ka arkaa, laakiin halkaas kagama bixin karo; adiga ayuu lacagta kuu keenaa sida **Payment instructions** ku qoran.
- **Paid** dib ugama dhigi kartid **Unpaid**, **Bill** la baabi'iyayna dib uma soo celin kartid. Labadaba batoon ma leh.
- Isla cutubka laba jeer hal **Bulk** kuma dari kartid, boqol saf in ka badanna hal mar ma kaydin kartid.
- Kirada, **Invoice**-yada kirada, diiwaanka kiraystayaasha iyo buugga shirkadda ma arki kartid. Waayo: kuwaasi waa shaqada maamulaha shirkadda (**Admin**). Adiga waxaa lagaa rabaa adeegga oo keliya.
- **Bill**-yada adeeg aan laguu xilsaarin ma arki kartid. Adeeg cusub naftaada kuma dari kartid; maamulaha shirkadda ayaa kugu xilsaara.
- Haddii akoonka shirkaddu ku jiro xaalad akhris-keliya ah, wax kasta oo wax beddelaya waa lagaa diidayaa, fariintuna waxay kuu sheegaysaa in aad maamulaha la xiriirto. Akhrisku wuu sii shaqaynayaa.

[later]
## Qaybtan kuma jiraan
body: Shaashadahan iyo sanduuqyadani way dhisan yihiin maamulaha adeegguna wuu gaari karaa, laakiin qaybta koowaad ee hagahan kuma jiraan; sawir halkan kuma laha, lagumana sharxin.
- **Settings**, **Integrations** — habaynta SMS, WhatsApp iyo iimaylka. La'aanteed **Send bill** ma shaqeeyo; qaybta labaad.
- **Settings**, **PDF documents** — muuqaalka warqadda **Bill**-ka; qaybta labaad.
- **Remind** (bogga **Bill**-ka) iyo **Send reminder** (shaashadda **Units**) — xasuusinta kiraystaha; qaybta labaad.

[glossary]
## Erayada shaashadda ku qoran
body: Eraygu wuxuu ku qoran yahay Ingiriisi sida uu shaashadda ugu qoran yahay, macnihiisuna wuxuu ku xiga Af Soomaali. Erayadan waa kuwa milkiiluhu dhigay, mana jiro mid la maleeyay.
- **Tenant** — Kirayste. Shaashadaha qaarkood waxay u yaqaanaan **Customer**.
- **Unit** — Cutub kireysi: guri, qol ama dukaan la kireeyo. (**Unit of measure** iyo **Units used** wax kale ayay ka hadlayaan: waxa mitirku tiriyo.)
- **Lease** — Heshiis kiro: qandaraas muddo iyo qiime leh.
- **Invoice** — Qaansheegad: warqad sheegaysa lacag la leeyahay. Tan kirada waxaa sameeya maamulaha shirkadda; **Bill**-ka adeeggu ma aha.
- **Receipt** — Rasiid: caddaynta lacag la qaatay.
- **Payment** — Lacag-bixin: lacag la bixiyay oo la diiwaan geliyay.
- **Payment method** — Habka lacag-bixinta: lacag gacan, bangi, ama mobile. **Record payment** markaad qorayso waa lagaa weydiinayaa, wuxuuna ku qornaanayaa **Bill**-ka; xisaab lagu darayo ma jirto.
- **Cash & Bank** — Lacagta iyo bangiga: xisaabta lacagtu gashay. Shaashadahaaga kuma jirto.
- **Due date** — Taariikhda dhammaadka: maalinta ugu dambaysa ee lacagtu la rabo.
- **Cancel** (**Bill**) — Baabi'in: **Bill**-ku wuu joogsaday, lamana tirtirin.
- **Outstanding** — Lacag weli la leeyahay.
- **Service charge** — Kharashka adeegga: korontada, biyaha, qashinka iyo kuwa la mid ah.
- **Occupied** — Degan: ka soo horjeedka **Vacant**, madhan.
- **Vacant** — Madhan: cutub aan la kireyn.
- **Statement** — Warbixin xisaabeed: wax kasta oo dhacay muddo gudaheed.
- **Dashboard** — Bogga guud.
- **Period / Payment month** — Muddada / bisha lacag-bixinta.
- **Tariff** — Qiimaha halkiiba. Shaashadahaagu waxay u yaqaanaan **Rate per unit** ama **Rate**.
- **Current reading** — Akhriska hadda. Shaashadda **Edit bill** waxay ku ag qortaa "Akhris Danbe".
- **Consumption** — Isticmaalka. Shaashadahaagu waxay u yaqaanaan **Units used** ama **Usage**.
- **Admin** — Maamulaha Shirkadda.
