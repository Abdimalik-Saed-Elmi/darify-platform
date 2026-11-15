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
- **Occupied** — cutubyada hadda la kireeyay.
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
## Create Invoice
shot: 03-create-invoice
purpose: Halkan ayaad ku sameysaa **Invoice** — warqad sheegaysa lacag kiraystaha laga leeyahay. Hal **Invoice** waxaa isku geli kara kiro, **Security deposit** iyo **Service charge**; saddex tallaabo ayaa shaashadda ku qoran: **Who**, **What to bill**, **Details**.
fields:
- **Tenant** — kiraystaha lagu weydiinayo. **Waa waajib.**
- **Unit** — cutubka lacagtu ka timaadayso. **Waa waajib.** Nidaamku wuxuu kuu soo bandhigaa oo keliya cutubyada kiraystahaas heshiis ku leeyahay; haddii aad mid kale rabto, heshiiska marka hore eeg.
- **What to bill** — dooro waxa aad dalbanayso: kiro, **Security deposit**, biyo, koronto ama qashin. Mid ama in ka badan, hal qaansheegad ayay wada gelayaan.
- **Rent amount** — qiimaha kirada. **Waa waajib** marka kiro la dalbanayo. Nidaamku wuxuu ka soo qaataa **Lease**; waad beddeli kartaa haddii bishan wax ka duwan yahay.
- **Rent period** — bisha ama muddada kiradu ka hadlayso. **Waa waajib.**
- **Reading date** iyo **Current reading** — biyaha iyo korontada: maalinta mitirka la akhriyay iyo akhriska cusub. **Waa waajib** marka adeeggaas la dalbanayo; nidaamku wuxuu xisaabiyaa inta la isticmaalay iyo qiimaha.
- **Period start** iyo **Period end** — muddada adeegga (sida qashinka) ka hadlayo.
- **Due date** — maalinta uu lacagtu dhammaanayo. **Waa waajib.** Ka dib maalintaas, lacagtu waxay noqonaysaa **Arrears**.
- **Notes** — wixii lagu xusayo; kiraystuhuna wuu arki karaa.
button: **Create Invoice** wuxuu diiwaanka ku dhejiyaa lacag kiraystaha laga leeyahay. Shirkaddu hadda way leedahay lacagtaas: waxay ku darantaa **Outstanding**, waxayna u muuqataa kiraystaha. Lacag dhab ah ma dhaqaaqdo ilaa aad **Record Payment** samayso.
undone: Qaansheegad la sameeyay lama tirtiri karo. Waxa keliya ee la samayn karaa waa **Cancel**: way sii muuqanaysaa, waxaana lagu calaamadinayaa in la joojiyay. **Oo nidaamku kuma weydiinayo sababta** — ma jirto meel sababta lagu qoro, sidaas darteed cidna ma ogaan doonto maxay u joogsatay. Hubi **Tenant**, **Unit**, **Rent amount** iyo **Due date** ka hor inta aanad riixin.

[screen]
## Record Payment
shot: 04-record-payment
purpose: Halkan ayaad ku qortaa lacagta kiraystuhu keenay. Tani waa shaqada ugu muhiimsan ee maalintaada: lacag aan la qorin waa lacag aan la helin sida nidaamku u arko. Shaashaddan waxaad ka timaaddaa **Invoice**-ka lacagtu ka hadlayso, sidaas darteedna magaca kiraystaha iyo lambarka qaansheegadda horeba way u taagan yihiin.
fields:
- **Payment amount** — inta la qaatay. **Waa waajib.** Waxay noqon kartaa lacagta oo dhan ama qayb ka mid ah; nidaamku wuxuu kuu soo buuxiyaa inta weli lagu leeyahay.
- **Billed amount** — inta qaansheegaddu ahayd. Lama beddeli karo; waa si aad u barbar dhigto.
- **Payment method** — sida lacagtu u timid: **Cash**, bangi ama mobile money (sida EVC Plus). **Waa waajib.**
- **Receive into (Cash & Bank)** — xisaabta lacagtu gashay. **Waa waajib.** Tani waa meesha lacagtu ku kordhayso, ee ma aha oo keliya magac.
- **Discount** iyo **Discount value** — haddii qayb laga dhimay. Ka tag marka aanay jirin.
- **Payment month** — bisha lacagtan lagu xisaabtamayo. **Waa waajib.**
- **Payment date** — maalinta dhabta ah ee lacagta la qaatay, ee ma aha maalinta aad qorayso. **Waa waajib.**
- **Payment period** — muddada lacagtu ka hadlayso, sida "Jun 1 - Jun 30, 2026". Ikhtiyaari.
- **Notes** — wixii lagu xusayo.
button: **Record Payment** ma qorto wax isla markiiba: wuxuu furayaa su'aal xaqiijin ah (shaashadda xigta). Lacagtu waxay dhaqaaqaysaa marka aad xaqiijiso.
undone: none

[screen]
## Are you sure? (xaqiijinta lacagta)
shot: 05-confirm-payment
purpose: Sanduuqan ayaa shaashadda ka soo muuqda marka aad **Record Payment** riixdo. Waa fursaddaada ugu dambeysa ee aad wax u saxdo: wuxuu kuu soo celinayaa **Amount**, **Method** iyo **Cash & Bank** si aad u hubiso.
fields:
- **Amount** — lacagta la qorayo. Barbar dhig warqadda ama fariinta mobile money-ga ee gacanta kugu haysa.
- **Method** — sida lacagtu u timid, sidii aad dooratay.
- **Cash & Bank** — xisaabta lacagtu gelayso. Haddii tani khaldan tahay, lacagtu waxay ku kordhaysaa meel aan ahayn meesheedii.
- **Cancel** — wax ma dhacaan; waxaad ku noqonaysaa foomkii.
- **Yes, record payment** — lacagtu way dhaqaaqaysaa.
button: **Yes, record payment** wuxuu saddex shay isku mar sameeyaa: lacagta ayuu ku daraa **Cash & Bank** xisaabta aad dooratay, qaansheegadda ayuu ka dhimaa inta la bixiyay — haddii qayb la bixiyo waxay noqonaysaa **PARTIALLY_PAID**, haddii dhammaantiina **PAID**, **Receipt** lambar leh ayuuna sameeyaa oo aad kiraystaha siin karto. Haddii cutubku **Owner** leeyahay, qaybta milkiilaha iyo kharashka shirkadda isla markaas ayay kala baxayaan.
undone: Lacagta la qoray si aamusnaan ah looma tirtiri karo: haddii ay khalad tahay, waxaa jira **Cancel** oo **sabab qoraal ah lagaa weydiinayo** — diiwaanku wuu sii jiraa, buugga xisaabtana waa laga celiyaa, labaduna way muuqanayaan weligood. Laakiin **Receipt**-ka aad kiraystaha siisay dib looma celin karo, joojintaasuna warbixinta way ka muuqanaysaa. Sidaas darteed **Payment amount**, **Payment date** iyo **Receive into (Cash & Bank)** si fiican u hubi inta aanad riixin.
