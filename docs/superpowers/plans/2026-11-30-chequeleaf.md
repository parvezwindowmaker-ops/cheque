# ChequeLeaf Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local web app that prints payment details onto a real bank cheque leaf through the browser's print dialog, with a cheque register filled either by typing or by uploading an Excel list, per-bank layouts and reports.

**Architecture:** One npm workspace with three packages. `shared` holds pure TypeScript (amount and date formatting, the types, and the function that turns a cheque plus a layout into positioned print items). `server` is a Fastify API over one SQLite file and an uploads folder, and also serves the built front end. `web` is an Angular app that draws the same print items on screen (over the cheque picture) and on the print page (without it).

**Tech Stack:** Node 24, TypeScript, Fastify 5, `node:sqlite`, zod, exceljs, csv-parse, vitest, Angular 22 (standalone, signals, Angular CDK).

**Spec:** `docs/superpowers/specs/2026-11-30-cheque-printing-app-design.md`

## Global Constraints

- Nothing is reused from the reference workbook: no "MoneyFlex" or "ChequePrint" names, images, wording or files. The product name is "ChequeLeaf".
- Before writing or changing Angular code, load the `angular22` skill. Create the app with Angular 22 (`npx @angular/cli@22`); do not downgrade.
- Node 24. Target browsers: desktop Chrome and Edge. No phone layout.
- The uploaded cheque picture is shown on screen only. It must never be part of what is printed.
- Money is stored and passed as whole paise (integer). Allowed range: 100 to 999999999999 paise (₹1.00 to ₹9,99,99,99,999.99).
- Every table row belongs to an account. Every API route except `/api/auth/*` requires a session, and a request for another account's row answers 404.
- Passwords: minimum 8 characters, stored hashed with scrypt and a per-password salt.
- Session: 12 hours of inactivity. Login lockout: 5 failures for a username, then a 60 second wait.
- The server listens on `127.0.0.1` by default.
- Picture uploads: JPEG or PNG only, checked by content, 10 MB cap. List uploads: `.xlsx` or CSV only, 5 MB and 5,000 rows.
- Cheques enter the register two ways, typed (Task 8) or uploaded as a list (Tasks 9 and 10). Both produce the same `Cheque` rows.
- Dates travel as `YYYY-MM-DD` strings.
- API errors have the shape `{ "error": { "code": string, "message": string } }`.
- The folder is not yet a git repository. Task 1 runs `git init`; commits stay local and nothing is pushed.

## Review Focus

Inputs the spec does not mention that a user will meet. Each has a test in the task named.

1. A party name too long for the payee box: the preview warns (`payee_overflow`) and printing stays allowed. Task 2.
2. A list file with blank rows, a UTF-8 byte-order mark, and amounts typed as `₹ 10,54,908.00`: blank rows are skipped silently and the amount is read as 105490800 paise. Task 9.
3. The same party typed as `HP Power ` and `hp power`: one party, not two. Task 7.
4. Deleting a layout that cheques still point to: refused with 409, nothing orphaned. Task 7.
5. The session expiring while a screen is open: the next request's 401 sends the user to the login screen. Task 5.

---

## File Structure

```
package.json                 workspaces, scripts: dev, build, start, test
.gitignore                   node_modules, dist, data
shared/src/amount.ts         paise parsing, figures, words
shared/src/date.ts           date digits, post-dated label
shared/src/types.ts          Layout, FieldBox, Cheque, Party, Settings, PrintItem
shared/src/defaults.ts       default settings, default field positions, sample cheque, font list
shared/src/render.ts         buildPrintItems, breakWords, dateBoxes
shared/src/index.ts          re-exports
server/src/config.ts         loadConfig
server/src/db.ts             open database, run migrations
server/src/app.ts            buildApp
server/src/main.ts           start listening
server/src/http.ts           error helper, zod validation helper
server/src/auth/*.ts         password.ts, sessions.ts, lockout.ts, routes.ts, guard.ts
server/src/settings/routes.ts
server/src/layouts/routes.ts, images.ts
server/src/parties/routes.ts
server/src/cheques/routes.ts
server/src/imports/parse.ts, routes.ts
server/src/reports/routes.ts
server/test/helpers.ts       makeApp, registerAndLogin
web/src/app/core/            session.store.ts, api.interceptor.ts, auth.guard.ts
web/src/app/auth/            setup, login, change-password
web/src/app/shell/           navigation frame
web/src/app/print/           cheque-canvas, print-sheet, print.service, text-measure.service, print screen
web/src/app/layouts/         list, crop, editor
web/src/app/register/        list, form
web/src/app/upload/           list upload
web/src/app/settings/, web/src/app/reports/
```

---

### Task 1: Workspace and amount/date formatting

**Files:**
- Create: `package.json`, `.gitignore`, `shared/package.json`, `shared/tsconfig.json`, `shared/src/amount.ts`, `shared/src/date.ts`, `shared/src/index.ts`
- Test: `shared/src/amount.test.ts`, `shared/src/date.test.ts`

**Interfaces:**
- Produces:
  - `MIN_PAISE = 100`, `MAX_PAISE = 999999999999`
  - `parseAmountToPaise(input: string | number): number | null`
  - `formatFigures(paise: number): string`
  - `amountToWords(paise: number): string`
  - `dateDigits(isoDate: string): string[]`
  - `isValidIsoDate(s: string): boolean`
  - `postDated(isoDate: string, todayIso: string): { label: '' | 'Today' | 'Post-dated'; daysLeft: number | null }`

- [ ] **Step 1: Set up the workspace.** Run `git init`. Root `package.json` is private with `"workspaces": ["shared", "server", "web"]` and script `"test": "npm test --workspaces --if-present"`. `shared/package.json` is named `@chequeleaf/shared`, `"type": "module"`, builds with `tsc` to `dist`, tests with `vitest run`. `.gitignore` lists `node_modules`, `dist`, `data`.

- [ ] **Step 2: Write the failing tests**

```ts
// shared/src/amount.test.ts
const words: [number, string][] = [
  [100, 'One Only'], [2100, 'Twenty One Only'], [9900, 'Ninety Nine Only'],
  [10000, 'One Hundred Only'], [10100, 'One Hundred One Only'],
  [100000, 'One Thousand Only'], [10000000, 'One Lakh Only'], [1000000000, 'One Crore Only'],
  [105490800, 'Ten Lakh Fifty Four Thousand Nine Hundred Eight Only'],
  [18000000000, 'Eighteen Crore Only'],
  [125000000000, 'One Hundred Twenty Five Crore Only'],
  [105490850, 'Ten Lakh Fifty Four Thousand Nine Hundred Eight And Fifty Paise Only'],
  [100005, 'One Thousand And Five Paise Only'],
  [999999999999, 'Nine Hundred Ninety Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine And Ninety Nine Paise Only'],
];
it.each(words)('amountToWords(%i)', (p, w) => expect(amountToWords(p)).toBe(w));

it('names 1 to 20 and every tens value', () => {
  const names = ['One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve',
    'Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen','Twenty'];
  names.forEach((n, i) => expect(amountToWords((i + 1) * 100)).toBe(`${n} Only`));
  ['Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety']
    .forEach((n, i) => expect(amountToWords((i + 3) * 1000)).toBe(`${n} Only`));
});
it('never leaves double spaces, for every paise value', () => {
  for (let p = 1; p <= 99; p++) expect(amountToWords(100000 + p)).toMatch(/^One Thousand And [A-Z][a-z]+( [A-Z][a-z]+)? Paise Only$/);
});

const figures: [number, string][] = [
  [105490800, '10,54,908'], [105490850, '10,54,908.50'], [50000, '500'], [100005, '1,000.05'],
  [125000000000, '1,25,00,00,000'], [999999999999, '9,99,99,99,999.99'],
];
it.each(figures)('formatFigures(%i)', (p, f) => expect(formatFigures(p)).toBe(f));

const parsed: [string | number, number | null][] = [
  ['10,54,908.50', 105490850], ['500', 50000], [1054908, 105490800], ['₹ 1,000', 100000],
  [1054908.4999999, 105490850], ['9999999999.99', 999999999999],
  ['0.50', null], ['0', null], ['', null], ['abc', null], ['-5', null], ['12.345', null], ['10000000000', null],
];
it.each(parsed)('parseAmountToPaise(%s)', (i, p) => expect(parseAmountToPaise(i)).toBe(p));
```

```ts
// shared/src/date.test.ts
expect(dateDigits('2026-01-05')).toEqual(['0','5','0','1','2','0','2','6']);
expect(isValidIsoDate('2026-02-30')).toBe(false);
expect(isValidIsoDate('2026-02-28')).toBe(true);
expect(postDated('2026-11-30', '2026-11-30')).toEqual({ label: 'Today', daysLeft: 0 });
expect(postDated('2026-12-05', '2026-11-30')).toEqual({ label: 'Post-dated', daysLeft: 5 });
expect(postDated('2026-11-01', '2026-11-30')).toEqual({ label: '', daysLeft: null });
```

- [ ] **Step 3: Run `npm test -w shared`.** Expected: FAIL, functions not defined.

- [ ] **Step 4: Implement `amount.ts` and `date.ts`.** `parseAmountToPaise` strips `₹`, commas and spaces from strings and rejects more than two decimals; a number input is rounded to the nearest paise. Results outside `MIN_PAISE..MAX_PAISE` are `null`. Words use Crore, Lakh, Thousand, Hundred; the crore part may itself run to hundreds. No "Rupees" word.

- [ ] **Step 5: Run `npm test -w shared`.** Expected: PASS.

- [ ] **Step 6: Commit** `feat(shared): amount and date formatting`.

---

### Task 2: Types and print items

**Files:**
- Create: `shared/src/types.ts`, `shared/src/defaults.ts`, `shared/src/render.ts`; modify `shared/src/index.ts`
- Test: `shared/src/render.test.ts`, `shared/src/defaults.test.ts`

**Interfaces:**
- Consumes: Task 1 functions.
- Produces (in `types.ts`):

```ts
export type FrontKey = 'payee' | 'dateFirst' | 'dateLast' | 'words1' | 'words2' | 'figures' | 'crossing';
export type BackKey = 'benName' | 'benAccountNo' | 'benAccountType' | 'benBank' | 'benIfsc' | 'benMobile' | 'billNo';
export interface FieldBox { key: FrontKey | BackKey; xMm: number; yMm: number; wMm: number; hMm: number;
  fontPt: number; bold: boolean; align: 'left' | 'center' | 'right'; enabled: boolean; rotationDeg: number }
export interface Layout { id: number; name: string; isDefault: boolean; widthMm: number; heightMm: number; font: string;
  offsetXMm: number; offsetYMm: number; front: FieldBox[]; back: FieldBox[]; hasFrontImage: boolean; hasBackImage: boolean }
export interface Settings { businessName: string; payeeStart: string; payeeEnd: string; figuresStart: string; figuresEnd: string;
  wordsStart: string; wordsEnd: string; textCase: 'normal' | 'upper'; selfText: string }
export type AccountType = '' | 'Saving' | 'Current' | 'OD' | 'CC' | 'Loan';
export interface Beneficiary { name: string; accountNo: string; accountType: AccountType; bankName: string; ifsc: string; mobile: string }
export interface ChequeInput { date: string; partyName: string; amountPaise: number; chequeNo: string; crossing: 'ac_payee' | 'none';
  purpose: string; isRtgs: boolean; billNo: string; beneficiary: Beneficiary; layoutId: number | null }
export interface Cheque extends ChequeInput { id: number; status: 'not_printed' | 'printed' | 'cancelled'; printedAt: string | null; importId: number | null }
export interface Party { id: number; name: string; beneficiary: Beneficiary }
export interface PrintItem { key: string; kind: 'text' | 'crossing'; text: string; xMm: number; yMm: number; wMm: number; hMm: number;
  fontPt: number; bold: boolean; align: 'left' | 'center' | 'right'; rotationDeg: number }
export type PrintWarning = 'payee_overflow' | 'words_overflow' | 'figures_overflow';
export type MeasureMm = (text: string, fontPt: number, bold: boolean) => number;
```

  - In `defaults.ts`: `FONTS = ['Arial', 'Calibri', 'Times New Roman', 'Courier New', 'Verdana']`, `defaultSettings(businessName: string): Settings`, `defaultFields(widthMm: number, heightMm: number): { front: FieldBox[]; back: FieldBox[] }`, `emptyBeneficiary(): Beneficiary`, `sampleCheque(): Cheque`.
  - In `render.ts`: `dateBoxes(first: FieldBox, last: FieldBox): { xMm: number; yMm: number; wMm: number; hMm: number }[]`, `breakWords(text: string, line1Mm: number, line2Mm: number | null, measure: (s: string) => number): { line1: string; line2: string; fits: boolean }`, `buildPrintItems(input: { cheque: ChequeInput; layout: Layout; settings: Settings; side: 'front' | 'back'; measureMm: MeasureMm }): { items: PrintItem[]; warnings: PrintWarning[]; blocked: boolean }`.
  - A layout with `layoutId: null` on a cheque means "the account's default layout at print time".

- [ ] **Step 1: Write the failing tests.** Fixtures: `layout` = id 1, 202 × 92, font Arial, offsets 0, fields from the table in Step 3 with `words1.wMm = 60`, `words2.wMm = 50`, `dateFirst` at x 150 w 5, `dateLast` at x 185 w 5; `settings = defaultSettings('Test')`; `cheque` = date `2026-01-05`, party `HP Power Pvt Ltd.`, 105490800 paise, crossing `ac_payee`, not RTGS; `measureMm = (t) => t.length * 2`.

```ts
const get = (r, key) => r.items.find(i => i.key === key);
it('front items', () => {
  const r = buildPrintItems({ cheque, layout, settings, side: 'front', measureMm });
  expect(get(r, 'payee').text).toBe('**HP Power Pvt Ltd.**');
  expect(get(r, 'figures').text).toBe('**10,54,908/-');
  expect(get(r, 'words1').text).toBe('**Ten Lakh Fifty Four Thousand');
  expect(get(r, 'words2').text).toBe('Nine Hundred Eight Only/-');
  expect([0,1,2,3,4,5,6,7].map(n => get(r, `date${n}`).text)).toEqual(['0','5','0','1','2','0','2','6']);
  expect([0,1,2,3,4,5,6,7].map(n => get(r, `date${n}`).xMm)).toEqual([150,155,160,165,170,175,180,185]);
  expect(get(r, 'crossing')).toMatchObject({ kind: 'crossing', text: 'A/c Payee', rotationDeg: -30 });
  expect(r.blocked).toBe(false);
});
it('no crossing when crossing is none', ...)                 // get(r,'crossing') undefined
it('upper case applies to payee and words only', ...)        // textCase 'upper' → '**HP POWER PVT LTD.**', words1 '**TEN LAKH FIFTY FOUR THOUSAND', figures unchanged
it('RTGS prints the self text as payee', ...)                // isRtgs true → '**Yourself**'
it('a disabled field is left out', ...)                      // figures.enabled=false → undefined
it('offsets move every item', ...)                           // offsetXMm 1.5, offsetYMm -0.5 → payee.xMm = base+1.5, yMm = base-0.5
it('words that do not fit both lines block printing', ...)   // words2.wMm 40 → warnings contains 'words_overflow', blocked true
it('words that need line 2 while it is off block printing', ...) // words2.enabled=false → blocked true
it('long payee warns but does not block', ...)               // 120-char name → warnings contains 'payee_overflow', blocked false
it('back side prints filled beneficiary fields only', ...)   // beneficiary name+ifsc set, rest '' , billNo 'B-12' → keys ['benName','benIfsc','billNo']
it('breakWords keeps one line when it fits', ...)            // ('One Only', 60, 50, len*2) → { line1:'One Only', line2:'', fits:true }
```

```ts
// defaults.test.ts
expect(defaultSettings('X')).toEqual({ businessName:'X', payeeStart:'**', payeeEnd:'**', figuresStart:'**', figuresEnd:'/-',
  wordsStart:'**', wordsEnd:'/-', textCase:'normal', selfText:'Yourself' });
const d = defaultFields(202, 92);
expect(d.front.map(f => f.key)).toEqual(['payee','dateFirst','dateLast','words1','words2','figures','crossing']);
expect(d.back.map(f => f.key)).toEqual(['benName','benAccountNo','benAccountType','benBank','benIfsc','benMobile','billNo']);
expect(d.front.every(f => f.xMm >= 0 && f.xMm + f.wMm <= 202 && f.yMm >= 0 && f.yMm + f.hMm <= 92)).toBe(true);
expect(defaultFields(101, 46).front[0].xMm).toBe(d.front[0].xMm / 2);
```

- [ ] **Step 2: Run `npm test -w shared`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Default front fields for 202 × 92, all 12 pt, bold, left aligned, enabled, rotation 0 except crossing; other sizes scale in proportion:

| key | x | y | w | h |
|---|---|---|---|---|
| payee | 22 | 20 | 150 | 7 |
| dateFirst | 152 | 8 | 5 | 6 |
| dateLast | 190 | 8 | 5 | 6 |
| words1 | 30 | 29 | 120 | 7 |
| words2 | 12 | 37 | 110 | 7 |
| figures | 158 | 34 | 38 | 8 |
| crossing | 75 | 3 | 35 | 12 (centre aligned, rotation −30) |

  Back fields: x 60, w 120, h 7, y = 10 + 10 × index. Date digits are centre aligned in their boxes. The words string is `wordsStart + words + wordsEnd`, upper-cased when asked, then broken at a space so line 1 is as full as it can be.

- [ ] **Step 4: Run `npm test -w shared`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(shared): types, defaults and print items`.

---

### Task 3: Server, accounts, login and security

**Files:**
- Create: `server/package.json`, `server/tsconfig.json`, `server/src/config.ts`, `db.ts`, `http.ts`, `app.ts`, `main.ts`, `auth/password.ts`, `auth/sessions.ts`, `auth/lockout.ts`, `auth/guard.ts`, `auth/routes.ts`, `server/test/helpers.ts`
- Test: `server/test/auth.test.ts`, `server/test/config.test.ts`

**Interfaces:**
- Consumes: `@chequeleaf/shared` (workspace dependency; server imports the built package).
- Produces:
  - `loadConfig(env: Record<string, string | undefined>): Config` with `Config { port: number; host: string; dataDir: string; webDir: string | null }`. Env names `CHEQUELEAF_PORT` (default 4300), `CHEQUELEAF_HOST` (default `127.0.0.1`), `CHEQUELEAF_DATA` (default `./data`).
  - `buildApp(opts: { config: Config; now?: () => number }): Promise<FastifyInstance>`. The instance is decorated with `db` (a `node:sqlite` `DatabaseSync`).
  - `registerMigration(sql: string)` pattern in `db.ts`: an ordered `migrations: string[]` array that later tasks append to; applied once each, tracked in a `schema_version` table.
  - `request.accountId: number` on every guarded route.
  - `fail(reply, status, code, message)` and `parseBody(schema, request)` in `http.ts`; a zod failure answers 400 with code `invalid`.
  - Test helpers: `makeApp(opts?: { now?: () => number }): Promise<{ app: FastifyInstance; dataDir: string; close(): Promise<void> }>` (temporary data folder), `registerAndLogin(app, username?: string): Promise<{ cookie: string; csrf: string }>`, `authHeaders(session)` returning headers `{ cookie, 'x-csrf-token': csrf }`.
  - Routes: `GET /api/auth/state` → `{ hasAccounts: boolean; account: { id; businessName; username } | null; csrfToken: string | null }`; `POST /api/auth/register { businessName, username, password }` → 201 and logged in; `POST /api/auth/login { username, password }`; `POST /api/auth/logout`; `POST /api/auth/password { oldPassword, newPassword }`.
  - Cookie `cl_session`: `HttpOnly`, `SameSite=Strict`, `Path=/`. Every `POST`, `PUT`, `PATCH`, `DELETE` made with a session must carry header `X-CSRF-Token` equal to the session's token, else 403 code `csrf`.

- [ ] **Step 1: Write the failing tests** (`app.inject`, one `it` each):

```ts
// config.test.ts
expect(loadConfig({})).toMatchObject({ port: 4300, host: '127.0.0.1' });
expect(loadConfig({ CHEQUELEAF_HOST: '0.0.0.0', CHEQUELEAF_PORT: '5000' })).toMatchObject({ port: 5000, host: '0.0.0.0' });

// auth.test.ts
'fresh install'            GET state → { hasAccounts:false, account:null, csrfToken:null }
'register logs in'         POST register → 201; set-cookie matches /cl_session=.+HttpOnly/ and /SameSite=Strict/; state.account.username === 'owner'
'short password'           password 'abc1234' (7) → 400
'duplicate username'       second register same username (any case) → 409 code 'username_taken'
'hash is not the password' row.password_hash starts with 'scrypt$' and does not contain the password
'wrong password'           login → 401 code 'bad_login'
'lockout'                  5 wrong logins, then the right password → 429 with a Retry-After header; advance now() by 61_000 → 200
'guard'                    POST /api/auth/password without cookie → 401
'csrf'                     POST /api/auth/password with cookie, no X-CSRF-Token → 403 code 'csrf'
'change password'          wrong oldPassword → 400 code 'bad_password'; right one → 200; login with the new password → 200
'logout'                   POST logout → 200; state.account === null with the old cookie
'idle expiry'              advance now() by 12h + 1s → guarded route 401; a request at 11h keeps the session alive at 23h
```

- [ ] **Step 2: Run `npm test -w server`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Tables: `accounts` (business name, username unique without regard to case, password hash, settings as JSON text), `sessions` (random 32-byte token, csrf token, account, last-seen time), `login_failures` (username, count, last failure time). Hash format `scrypt$<salt hex>$<hash hex>` using `crypto.scrypt` and `timingSafeEqual`. All SQL uses bound parameters. `main.ts` creates the data folder, starts the app on `config.host:config.port` and logs the address.

- [ ] **Step 4: Run `npm test -w server`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): accounts, sessions and request guards`.

---

### Task 4: Settings, layouts and cheque pictures

**Files:**
- Create: `server/src/settings/routes.ts`, `server/src/layouts/routes.ts`, `server/src/layouts/images.ts`; modify `server/src/app.ts`, `server/src/db.ts`
- Test: `server/test/settings.test.ts`, `server/test/layouts.test.ts`

**Interfaces:**
- Consumes: Task 3 helpers; `Layout`, `Settings`, `defaultSettings`, `defaultFields`, `FONTS` from shared.
- Produces:
  - `GET /api/settings` → `Settings`; `PUT /api/settings` (full `Settings` body) → `Settings`. Each mark is at most 5 characters; `selfText` 1 to 60.
  - `GET /api/layouts` → `Layout[]`; `POST /api/layouts { name, widthMm?, heightMm? }` → 201 `Layout` (defaults 202 × 92, fields from `defaultFields`, font `Arial`; the account's first layout is the default); `GET /api/layouts/:id`; `PUT /api/layouts/:id` (body: `name, widthMm, heightMm, font, offsetXMm, offsetYMm, front, back`); `POST /api/layouts/:id/default`; `DELETE /api/layouts/:id` → 204.
  - `PUT /api/layouts/:id/image/:side` (multipart, one file, `side` is `front` or `back`) → 204; `GET /api/layouts/:id/image/:side` → the bytes with their content type and `Cache-Control: private, no-store`.
  - `sniffImage(buf: Buffer): 'image/jpeg' | 'image/png' | null` in `images.ts`.
  - Limits: width 50 to 400 mm, height 30 to 300 mm, `fontPt` 6 to 36, offsets −20 to 20, `font` in `FONTS`, `front` and `back` must contain exactly the keys from `defaultFields`.

- [ ] **Step 1: Write the failing tests**

```ts
'settings default'      GET → defaultSettings(businessName given at register)
'settings save'         PUT { ...s, payeeStart:'#', textCase:'upper' } → GET returns the same
'settings validation'   payeeStart of 6 chars → 400
'create layout'         POST {name:'HDFC'} → 201, widthMm 202, heightMm 92, isDefault true, front.length 7, back.length 7, hasFrontImage false
'second not default'    second POST → isDefault false; POST /:id/default → it is true and the first is false
'update'                PUT with payee.xMm 25.5 and offsetXMm 1.5 → GET returns them
'validation'            widthMm 10 → 400; fontPt 40 → 400; front missing 'figures' → 400; font 'Comic Sans MS' → 400
'delete default'        delete the default of two → 204 and the remaining one isDefault true
'upload png'            PUT image/front with a real 1×1 PNG → 204; GET returns identical bytes, content-type image/png; layout.hasFrontImage true
'upload jpeg'           same with a JPEG → image/jpeg
'wrong content'         a text file named cheque.png → 415 code 'not_an_image'
'too large'             10 MB + 1 byte → 413
'bad side'              image/left → 400
'no image yet'          GET image/back → 404
'other account'         account B on A's layout: GET, PUT, DELETE, default, image GET and PUT all → 404
'not logged in'         GET /api/layouts → 401
```

- [ ] **Step 2: Run `npm test -w server`.** Expected: FAIL.

- [ ] **Step 3: Implement.** `layouts` table keeps `front` and `back` as JSON text. Pictures are written to `<dataDir>/uploads/<random hex>.<png|jpg>`; the stored name is never taken from the upload, and replacing or deleting removes the old file. Register `@fastify/multipart` with a 10 MB file limit.

- [ ] **Step 4: Run `npm test -w server`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): settings, layouts and cheque pictures`.

---

### Task 5: Web app, shell, login screens and one-command start

**Files:**
- Create: `web/` (Angular 22 app, CSS, routing, no SSR), `web/proxy.conf.json`, `web/src/app/core/session.store.ts`, `core/api.interceptor.ts`, `core/auth.guard.ts`, `auth/setup.component.ts`, `auth/login.component.ts`, `auth/change-password.component.ts`, `shell/shell.component.ts`, `app.routes.ts`
- Modify: root `package.json` (scripts), `server/src/app.ts` (serve the built web app)
- Test: `web/src/app/core/api.interceptor.spec.ts`, `core/session.store.spec.ts`, `core/auth.guard.spec.ts`, `server/test/static.test.ts`

**Interfaces:**
- Consumes: Task 3 auth routes. `@chequeleaf/shared` through a tsconfig path alias to `../shared/src/index.ts`.
- Produces:
  - `SessionStore` (root service): signals `account`, `csrfToken`, `hasAccounts`; `load(): Promise<void>` (calls `/api/auth/state`), `clear(): void`.
  - `apiInterceptor`: adds `X-CSRF-Token` to non-GET requests; on a 401 from any `/api/` URL other than `/api/auth/login` it calls `SessionStore.clear()` and navigates to `/login`.
  - `authGuard`: no accounts → `/setup`; not logged in → `/login`.
  - Routes: `/setup`, `/login`, and inside the shell `/register` (default), `/print`, `/upload`, `/layouts`, `/layouts/:id`, `/reports`, `/settings`. Later tasks fill the shell routes; until then each shows its title.
  - Root scripts: `npm run dev` (server with `tsx watch` plus `ng serve` with the proxy), `npm run build` (shared, server, web), `npm start` (build, then `node server/dist/main.js`, which serves `web/dist/web/browser` and falls back to `index.html` for non-`/api` paths).

- [ ] **Step 1: Create the Angular app.** `npx @angular/cli@22 new web --style=css --routing --ssr=false --skip-git`, add `@angular/cdk`. `proxy.conf.json` sends `/api` to `http://127.0.0.1:4300`.

- [ ] **Step 2: Write the failing tests**

```ts
// api.interceptor.spec.ts
'adds the token to POST'       request has header X-CSRF-Token === store.csrfToken()
'does not add it to GET'
'401 sends the user to login'  flush 401 on GET /api/cheques → store.account() === null and router.url === '/login'
'401 on login stays put'       flush 401 on POST /api/auth/login → no navigation
// auth.guard.spec.ts
'no accounts → /setup'; 'accounts but no session → /login'; 'session → true'
// server/test/static.test.ts  (webDir pointing at a temp folder holding index.html)
GET /register → 200 with that index.html;  GET /api/nope → 404 JSON, not index.html
```

- [ ] **Step 3: Run `npm test -w web` and `npm test -w server`.** Expected: FAIL.

- [ ] **Step 4: Implement** the store, interceptor, guard, the three auth screens (setup asks business name, username, password; login shows the server's lockout message with the wait and has a "Create another account" link to the setup screen; change password asks old and new) and the shell with a left navigation, the business name and a logout button.

- [ ] **Step 5: Run both test commands.** Expected: PASS.

- [ ] **Step 6: Verify by hand.** `npm start`, open `http://127.0.0.1:4300`: the setup screen appears, creating an account lands on Register, logout returns to Login.

- [ ] **Step 7: Commit** `feat(web): app shell and login`.

---

### Task 6: Layout screens, cheque drawing and test print

**Files:**
- Create: `web/src/app/print/cheque-canvas.component.ts`, `print/print-sheet.component.ts`, `print/print.service.ts`, `print/text-measure.service.ts`, `layouts/layout-list.component.ts`, `layouts/crop.component.ts`, `layouts/crop.ts`, `layouts/layout-editor.component.ts`, `layouts/geometry.ts`, `layouts/layouts.api.ts`; modify `app.component.ts` (host `cl-print-sheet`)
- Test: `layouts/geometry.spec.ts`, `layouts/crop.spec.ts`, `print/print.service.spec.ts`, `print/cheque-canvas.component.spec.ts`, `print/text-measure.service.spec.ts`

**Interfaces:**
- Consumes: Task 4 routes; `buildPrintItems`, `sampleCheque`, `FONTS`, `PrintItem`, `Layout` from shared.
- Produces:
  - `<cl-cheque-canvas [widthMm] [heightMm] [items] [font] [imageUrl] [unit] [outlines]>`: every length is written as `calc(var(--u) * <mm>)` with `--u` set from `unit` (`'1mm'` by default, a pixel value such as `'4px'` on screen). `imageUrl` is drawn as a background only when given. A `crossing` item draws its text between a line above and a line below, rotated about its centre.
  - `PrintPage { widthMm: number; heightMm: number; font: string; items: PrintItem[]; outlines: boolean }`.
  - `PrintService.print(pages: PrintPage[]): Promise<void>`: publishes the pages to `cl-print-sheet`, sets a `<style id="cl-page">@page { size: <w>mm <h>mm; margin: 0 }</style>`, waits a frame, calls `window.print()`, resolves on `afterprint` and clears the pages.
  - `<cl-print-sheet>`: hidden on screen; under `@media print` it is the only thing visible, one `cl-cheque-canvas` per page with `unit='1mm'`, no `imageUrl`, a page break after each.
  - `TextMeasureService.measureFor(font: string): MeasureMm` (canvas `measureText`; 1 pt = 0.3528 mm).
  - `snapMm(px: number, pxPerMm: number): number` (nearest 0.5 mm), `clampBox(box, widthMm, heightMm)` in `geometry.ts`.
  - `cropToBlob(image: CanvasImageSource, rect: { x: number; y: number; w: number; h: number }, mime: 'image/jpeg' | 'image/png'): Promise<Blob>` (output's long edge at most 2000 px) and `scaledSize(w: number, h: number, max: number): { w: number; h: number }`.
  - `LayoutsApi`: `list()`, `get(id)`, `create(name)`, `save(layout)`, `setDefault(id)`, `remove(id)`, `uploadImage(id, side, blob)`, `imageUrl(id, side)`.

- [ ] **Step 1: Write the failing tests**

```ts
// geometry.spec.ts
expect(snapMm(101, 4)).toBe(25.5);  expect(snapMm(99, 4)).toBe(25);
expect(clampBox({ xMm: 200, yMm: -3, wMm: 10, hMm: 5 }, 202, 92)).toMatchObject({ xMm: 192, yMm: 0 });
// crop.spec.ts
expect(scaledSize(4000, 1800, 2000)).toEqual({ w: 2000, h: 900 });  expect(scaledSize(800, 400, 2000)).toEqual({ w: 800, h: 400 });
// print.service.spec.ts  (window.print mocked; it dispatches 'afterprint')
'sets the page size'      document.getElementById('cl-page').textContent contains 'size: 202mm 92mm' and 'margin: 0'
'publishes then clears'   pages() has 1 entry while window.print runs, [] after the promise resolves
// cheque-canvas.component.spec.ts
'positions in mm'         item { xMm: 22, yMm: 20 } → element style left 'calc(var(--u) * 22)', top 'calc(var(--u) * 20)'
'no picture unless given' imageUrl null → no background image and no <img> in the DOM
'outlines'                outlines true → every item element has class 'outlined'
// text-measure.service.spec.ts
measure('WWWW', 12, false) > measure('W', 12, false);  measure('W', 24, false) > measure('W', 12, false)
```

- [ ] **Step 2: Run `npm test -w web`.** Expected: FAIL.

- [ ] **Step 3: Implement the drawing and print pieces** named in Produces.

- [ ] **Step 4: Implement the layout screens.**
  - List: name, size, default mark; add, open, set default, delete (the server's 409 message is shown as is).
  - Editor steps on one screen: upload a picture (front, optional back) → crop by dragging a rectangle, then upload the cropped result → width and height in mm → fields.
  - Fields are boxes over the picture, moved with the CDK drag directive and resized from a corner handle; both snap with `snapMm` and stay inside the leaf with `clampBox`. Arrow keys move the selected box 0.5 mm. The date is shown as its first and last box with the six between drawn from `dateBoxes`.
  - Side panel for the selected field: font size, bold, alignment, on/off, and angle for the crossing. Layout-wide: font from `FONTS`, front/back switch.
  - Fine adjustment: four buttons changing `offsetXMm` / `offsetYMm` by 0.5.
  - A "Show sample" switch draws `buildPrintItems` of `sampleCheque()` over the picture.
  - "Test print" calls `PrintService.print` with the sample items and `outlines: true`, after a notice: "Print at 100% (Actual size) with margins set to None."

- [ ] **Step 5: Run `npm test -w web`.** Expected: PASS.

- [ ] **Step 6: Verify by hand.** Create a layout, upload and crop a picture, drag the payee box, save, reload: the box is where it was left. Test print: the browser's preview shows the sample text and outlines and no cheque picture, on a 202 × 92 mm page.

- [ ] **Step 7: Commit** `feat(web): cheque layouts and test print`. From here the owner can run the paper check in `docs/print-check.md` (written in Task 13) at any time; it does not hold up later tasks.

---

### Task 7: Parties and cheques API

**Files:**
- Create: `server/src/parties/routes.ts`, `server/src/cheques/routes.ts`, `server/src/cheques/schema.ts`; modify `app.ts`, `db.ts`, `layouts/routes.ts` (in-use check)
- Test: `server/test/cheques.test.ts`, `server/test/parties.test.ts`

**Interfaces:**
- Consumes: Tasks 3 and 4; `ChequeInput`, `Cheque`, `Party`, `isValidIsoDate`, `MIN_PAISE`, `MAX_PAISE` from shared.
- Produces:
  - `chequeInputSchema` (zod) in `cheques/schema.ts`, and `insertCheque(db, accountId: number, input: ChequeInput, importId: number | null): Cheque`, both reused by Task 9.
  - `GET /api/cheques?q=&from=&to=&status=&importId=&page=` → `{ items: Cheque[]; total: number }`, 50 per page, newest date first then newest id. `q` matches party name or cheque number.
  - `POST /api/cheques` (`ChequeInput`) → 201 `{ cheque: Cheque; duplicateChequeNo: boolean }`; `PUT /api/cheques/:id` → same shape; `DELETE /api/cheques/:id` → 204; `POST /api/cheques/:id/cancel` → `Cheque`; `POST /api/cheques/printed { ids: number[] }` → `Cheque[]`.
  - `GET /api/cheques/purposes` → `string[]` (distinct, most recently used first, at most 20).
  - `GET /api/parties?q=` → `Party[]` (at most 20, name contains `q` without regard to case); `PUT /api/parties/:id { beneficiary }` → `Party`.
  - Rules: `chequeNo` is `''` or exactly six digits; `partyName` 1 to 120 after trimming; `purpose` and `billNo` up to 120; `layoutId` is `null` or one of the account's layouts.

- [ ] **Step 1: Write the failing tests**

```ts
'create'                 POST valid → 201, status 'not_printed', printedAt null, importId null, duplicateChequeNo false
'party is saved once'    POST 'HP Power ' then 'hp  power' → GET /api/parties?q=hp returns 1 party named 'HP Power'
'beneficiary remembered' POST isRtgs with beneficiary → party.beneficiary equals it; a later non-RTGS cheque does not wipe it
'amount limits'          99 → 400; 100 → 201; 999999999999 → 201; 1000000000000 → 400; 100.5 → 400
'cheque number'          '12345' → 400; '1234567' → 400; '12a456' → 400; '' → 201
'date'                   '2026-02-30' → 400
'duplicate warns'        second POST with chequeNo '124578' → 201 and duplicateChequeNo true
'layout must be mine'    layoutId of another account → 400 code 'bad_layout'
'order and paging'       60 cheques → page 1 has 50, total 60, first item has the latest date
'filters'                q='rajesh', q='124578', from/to, status='printed', importId each return only matching rows
'mark printed'           POST printed {ids:[a,b]} → both 'printed' with printedAt set
'edit after print'       PUT on a printed cheque → 200 and status stays 'printed'
'delete rules'           DELETE printed → 409 code 'printed'; DELETE not_printed → 204
'cancel'                 POST cancel → 'cancelled'; POST printed on it → 409 code 'cancelled'
'purposes'               three cheques 'Rent','Salary','Rent' → ['Rent','Salary']
'layout in use'          DELETE /api/layouts/:id that a cheque points to → 409 code 'layout_in_use'
'other account'          B on A's cheque: PUT, DELETE, cancel → 404; printed {ids:[A's]} → 404; B's list and parties are empty
```

- [ ] **Step 2: Run `npm test -w server`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Parties are matched on the name lower-cased with runs of spaces collapsed; the first spelling is kept for display.

- [ ] **Step 4: Run `npm test -w server`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): parties and cheque register`.

---

### Task 8: Register screen

**Files:**
- Create: `web/src/app/register/register.component.ts`, `register/cheque-form.component.ts`, `register/cheques.api.ts`, `register/amount-input.ts`
- Test: `register/amount-input.spec.ts`, `register/cheque-form.component.spec.ts`

**Interfaces:**
- Consumes: Task 7 routes; `parseAmountToPaise`, `formatFigures`, `amountToWords`, `postDated`, `emptyBeneficiary` from shared.
- Produces: `ChequesApi` with `list(filter)`, `create(input)`, `update(id, input)`, `remove(id)`, `cancel(id)`, `markPrinted(ids)`, `purposes()`, `parties(q)`; reused by Tasks 10 and 11. `todayIso(): string` in `amount-input.ts` (local date).

- [ ] **Step 1: Write the failing tests**

```ts
// cheque-form.component.spec.ts
'shows the amount in words as typed'   typing '1054908' → hint text 'Ten Lakh Fifty Four Thousand Nine Hundred Eight Only'
'rejects a bad amount'                 '0.50' → form invalid, message 'Enter an amount from ₹1 to ₹9,99,99,99,999.99'
'RTGS section'                         beneficiary and bill number inputs appear only when RTGS is ticked
'picking a party fills beneficiary'    selecting a party that has beneficiary details fills those inputs
'duplicate warning'                    server answers duplicateChequeNo true → notice 'Cheque number 124578 is already in the register'
'save and add another'                 clicking it posts the cheque, keeps the form open with the same date, and clears party, amount, cheque number and purpose
// amount-input.spec.ts
expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
```

- [ ] **Step 2: Run `npm test -w web`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Table columns: date, party, amount (Indian grouping), crossing, cheque number, purpose, status, and a badge from `postDated` ("Today", or "Post-dated · N days"). Above it: search box, date range, status filter, upload filter (filled in by Task 10), "New cheque". Row actions: edit, print (links to `/print?id=<id>`), cancel, delete (delete hidden for printed rows). The form uses `<datalist>` suggestions for party and purpose; date defaults to today; buttons "Save" and "Save and add another"; layout select offers "Default layout" (null) plus the account's layouts.

- [ ] **Step 4: Run `npm test -w web`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(web): cheque register`.

---

### Task 9: List upload API

**Files:**
- Create: `server/src/imports/parse.ts`, `server/src/imports/routes.ts`; modify `app.ts`, `db.ts`
- Test: `server/test/import-parse.test.ts`, `server/test/imports.test.ts`

**Interfaces:**
- Consumes: `chequeInputSchema`, `insertCheque` (Task 7); `parseAmountToPaise`, `isValidIsoDate` from shared.
- Produces:
  - `type ImportError = 'missing_name' | 'bad_amount' | 'bad_date' | 'bad_cheque_no' | 'bad_crossing' | 'bad_account_type'`
  - `interface ImportRow { rowNumber: number; raw: { name: string; amount: string; date: string; chequeNo: string }; input: ChequeInput | null; errors: ImportError[] }`
  - `interface ImportPreview { fileName: string; rows: ImportRow[]; validCount: number; errorCount: number }`
  - `parseListFile(buf: Buffer, fileName: string, todayIso: string): Promise<ImportPreview>`; throws `ListFileError` with code `unsupported_type`, `missing_columns` or `too_many_rows`.
  - `POST /api/imports/preview` (multipart) → `ImportPreview`, saves nothing. `POST /api/imports { fileName, layoutId, rows: ChequeInput[] }` → 201 `{ importId: number; added: number }`. `GET /api/imports` → `{ id; fileName; createdAt; rowCount; unprintedCount }[]`, newest first. `DELETE /api/imports/:id/unprinted` → `{ removed: number }`. `GET /api/imports/sample.csv` → the heading line below plus one example row.
  - Sample heading line, exactly: `Cheque Date,Name of Party,Amount,Cheque Type,Cheque No.,Purpose of Payment,Beneficiary Name,A/c Type,Beneficiary A/c No.,Mobile No.,Bank Name,IFSC Code,Bill No.`
  - Accepted headings (case and extra spaces ignored): party `Name | Name of Party | Party | Payee`; amount `Amount`; date `Date | Cheque Date`; cheque number `Cheque No | Cheque No. | Cheque Number`; crossing `Cheque Type | Crossing`; purpose `Purpose | Purpose of Payment | Remarks`; beneficiary `Beneficiary Name`, `A/c Type`, `Beneficiary A/c No. | A/c Number | Account Number`, `Mobile | Mobile No.`, `Bank Name`, `IFSC | IFSC Code`, `Bill No. | Bill Number`.

- [ ] **Step 1: Write the failing tests** (xlsx files are built inside the test with exceljs; `today = '2026-11-30'`)

```ts
// import-parse.test.ts
'csv, all sample headings'     the sample file → 1 row, errors [], input.partyName set
'xlsx, short headings'         Name, Amount only → input.date '2026-11-30', crossing 'ac_payee', chequeNo '', isRtgs false
'heading case and spaces'      ' name of PARTY ' and 'AMOUNT' are matched
'excel date cell'              a Date cell 5 Jan 2026 → '2026-01-05'
'text date is day/month/year'  '05/01/2026' and '5-1-2026' → '2026-01-05'
'bad date'                     '31/02/2026' → errors ['bad_date'], input null
'amount as text'               '₹ 10,54,908.00' → 105490800;  'ten' → ['bad_amount'];  '0.50' → ['bad_amount']
'missing name'                 name cell blank, amount present → ['missing_name']
'two problems'                 blank name and 'ten' → ['missing_name','bad_amount']
'crossing'                     'No' → 'none'; 'A/c Payee' and '' → 'ac_payee'; 'maybe' → ['bad_crossing']
'cheque number'                '12345' → ['bad_cheque_no']; numeric cell 124578 → '124578'; numeric 4578 → '004578'
'beneficiary makes it RTGS'    IFSC filled → isRtgs true, beneficiary.ifsc set; A/c Type 'Gold' → ['bad_account_type']
'blank rows are skipped'       rows 2 and 4 filled, 3 and 5..20 empty → rows.length 2, rowNumber 2 and 4
'byte-order mark'              CSV starting with ﻿ still matches the first heading
'formula cell'                 an xlsx amount cell holding formula =A1*2 with cached result 500 → 50000
'unknown columns ignored'      extra column 'Notes' → no error
'no name column'               headings Amount only → throws code 'missing_columns'
'too many rows'                5001 data rows → throws code 'too_many_rows'
'file type'                    'list.xls', 'list.xlsm', 'list.txt' → throws code 'unsupported_type'
// imports.test.ts
'preview saves nothing'        POST preview → 200; GET /api/cheques total 0; GET /api/imports []
'preview too large'            5 MB + 1 → 413;  .txt → 415
'confirm'                      POST imports with 3 rows → 201 { added: 3 }; cheques total 3, each importId set and status 'not_printed'; parties created
'confirm re-checks'            one row with amountPaise 50 → 400 and cheques total stays 0
'list'                         GET imports → [{ fileName, rowCount: 3, unprintedCount: 3 }]
'remove unprinted'             mark 1 printed, DELETE unprinted → { removed: 2 }; cheques total 1
'sample'                       GET sample.csv → text/csv, first line equals the heading line above
'typed cheques are untouched'  a cheque typed through POST /api/cheques has importId null and survives DELETE unprinted
'other account'                B: DELETE A's import → 404; B's GET imports → []
```

- [ ] **Step 2: Run `npm test -w server`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Read `.xlsx` with exceljs (first sheet, cell results only, nothing evaluated) and CSV with csv-parse. The uploaded file is held in memory and never written to disk. Confirm runs in one transaction.

- [ ] **Step 4: Run `npm test -w server`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(server): list upload`.

---

### Task 10: List upload screen

**Files:**
- Create: `web/src/app/upload/upload.component.ts`, `upload/imports.api.ts`, `upload/import-errors.ts`; modify `register/register.component.ts` (upload filter options, "Upload a list" button)
- Test: `upload/upload.component.spec.ts`, `upload/import-errors.spec.ts`

**Interfaces:**
- Consumes: Task 9 routes and types; `LayoutsApi.list()`.
- Produces: `errorText(e: ImportError): string` with `missing_name` → "Name is missing", `bad_amount` → "Amount is not valid", `bad_date` → "Date could not be read", `bad_cheque_no` → "Cheque number must be six digits", `bad_crossing` → "Cheque type must be A/c Payee or No", `bad_account_type` → "A/c type is not one of Saving, Current, OD, CC, Loan".

- [ ] **Step 1: Write the failing tests**

```ts
'preview table'            a preview with 2 good rows and 1 bad → 3 rows shown; the bad row has class 'has-error' and the text 'Amount is not valid'
'summary line'             '2 rows will be added, 1 will be skipped'
'confirm sends good rows'  clicking Add posts rows.length 2, the file name and the chosen layoutId
'nothing to add'           0 good rows → Add button disabled
'server refusal'           preview answers 400 missing_columns → 'The file needs a Name column and an Amount column'
```

- [ ] **Step 2: Run `npm test -w web`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Screen: file picker (`.xlsx,.csv`), "Download sample file" link, the preview table, a layout select defaulting to "Default layout", Add and Cancel. After adding, go to `/register?importId=<id>`. Below: past uploads with file name, time, row count, unprinted count, and "Remove unprinted cheques" with a confirm step. The register screen shows "New cheque" and "Upload a list" side by side.

- [ ] **Step 4: Run `npm test -w web`.** Expected: PASS.

- [ ] **Step 5: Commit** `feat(web): list upload`.

---

### Task 11: Print screen

**Files:**
- Create: `web/src/app/print/print-screen.component.ts`, `print/print-job.ts`
- Test: `print/print-job.spec.ts`, `print/print-screen.component.spec.ts`

**Interfaces:**
- Consumes: `ChequesApi` (Task 8), `LayoutsApi`, `PrintService`, `TextMeasureService`, `cl-cheque-canvas` (Task 6), `GET /api/settings`, `buildPrintItems` from shared.
- Produces:
  - `resolveLayout(cheque: Cheque, layouts: Layout[]): Layout | null` (the cheque's own layout, else the default, else null).
  - `batchOrder(cheques: Cheque[]): Cheque[]` (cheque number ascending, blanks last, then id).
  - `canPrintBack(cheque: Cheque, layout: Layout): boolean` (`isRtgs && layout.hasBackImage`).
  - `nextUnprinted(list: Cheque[], afterId: number): Cheque | null`.

- [ ] **Step 1: Write the failing tests**

```ts
// print-job.spec.ts
'own layout wins'       cheque.layoutId 2 → layout 2;  null → the isDefault one;  no layouts → null
'batch order'           chequeNo ['000300','', '000100'] → ['000100','000300','']
'back side'             isRtgs true & hasBackImage true → true; either false → false
'next unprinted'        list [1 printed, 2 not, 3 not], afterId 2 → 3; afterId 3 → null
// print-screen.component.spec.ts
'selecting changes the preview'  click the second entry → canvas items contain that party's payee text
'opens on ?id='                  /print?id=7 → entry 7 selected
'blocked'                        words overflow → Print disabled and 'Amount in words does not fit. Reduce its font size in the layout.' shown
'warning only'                   payee overflow → Print enabled and 'Payee name may run past its box.' shown
'no layout'                      no layouts → Print disabled and a link 'Create a cheque layout first'
'layout without a picture'       hasFrontImage false → canvas imageUrl is null, items are still drawn, Print enabled
'prints details only'            Print → PrintService.print called with 1 page, outlines false; the page object has no image property
'confirm marks printed'          after print, answering Yes posts printed {ids:[id]} and selects the next unprinted entry
'answering No changes nothing'   no request, same entry stays selected
'batch'                          tick 3 entries on one layout → print called with 3 pages in batchOrder; Yes posts all 3 ids
'batch across layouts'           ticked entries on two layouts → 'Select cheques that use the same layout' and Print selected disabled
```

- [ ] **Step 2: Run `npm test -w web`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Left: search, a "Not printed only" switch (on by default), the list with tick boxes, Previous and Next. Right: the preview (`cl-cheque-canvas` with the front picture, a pixel `unit`, items from `buildPrintItems`), warnings, "Print", "Print back" (shown when `canPrintBack`; previews and prints the back items), "Print selected (n)". After the print dialog closes, ask "Did it print correctly?" with Yes and No. Cancelled cheques are listed only when the switch is off and cannot be printed.

- [ ] **Step 4: Run `npm test -w web`.** Expected: PASS.

- [ ] **Step 5: Verify by hand.** Add two cheques, open Print, click each: the preview changes. Print: the browser preview shows text only on a cheque-sized page.

- [ ] **Step 6: Commit** `feat(web): print screen`.

---

### Task 12: Settings screen and reports

**Files:**
- Create: `server/src/reports/routes.ts`, `web/src/app/settings/settings.component.ts`, `web/src/app/reports/reports.component.ts`; modify `server/src/app.ts`
- Test: `server/test/reports.test.ts`, `web/src/app/settings/settings.component.spec.ts`

**Interfaces:**
- Consumes: Task 4 settings routes, Task 7 tables, `formatFigures`.
- Produces:
  - `GET /api/reports/by-party?from=&to=` → `{ rows: { partyName: string; totalPaise: number; count: number }[]; totalPaise: number; count: number }`, largest total first.
  - `GET /api/reports/by-month?month=<1-12>&year=<yyyy>` → `{ months: { month: string; totalPaise: number }[]; totalPaise: number }`, twelve entries starting at the given month, `month` as `YYYY-MM`.
  - Cancelled cheques are left out of both.

- [ ] **Step 1: Write the failing tests**

```ts
// reports.test.ts  (seed: Rajesh 1836000.00 on 2026-01-01 and 2210948.00 on 2026-01-04; Manoj 45000.00 on 2026-02-05; one cancelled Manoj 99.00 on 2026-02-06)
'by party'        → rows [{ 'Rajesh…', 404694800, 2 }, { 'Manoj…', 4500000, 1 }], totalPaise 409194800, count 3
'by party range'  from=2026-02-01&to=2026-02-28 → only Manoj
'by month'        month=1&year=2026 → months.length 12, months[0] { month:'2026-01', totalPaise 404694800 }, months[1].totalPaise 4500000, months[11].month '2026-12'
'wraps the year'  month=11&year=2026 → months[2].month '2027-01'
'validation'      month=13 → 400
'other account'   B sees rows [] and all months 0
// settings.component.spec.ts
'live example'    changing payee start to '#' updates the example line to '#HP Power Pvt Ltd.**'
'saves'           Save sends PUT /api/settings with the edited values
```

- [ ] **Step 2: Run `npm test -w server` and `npm test -w web`.** Expected: FAIL.

- [ ] **Step 3: Implement.** Settings screen: business name, the six marks, text style, self text, a live example of payee, figures and words, and a link to change password. Reports screen: two tabs. By party has a date range and a table with a totals row. By month has month and year selects and a twelve-row table with a total. Both have a "Print" button that prints the table with the browser (ordinary page, not `PrintService`).

- [ ] **Step 4: Run both test commands.** Expected: PASS.

- [ ] **Step 5: Commit** `feat: settings screen and reports`.

---

### Task 13: Run instructions, paper check and full pass

**Files:**
- Create: `README.md`, `docs/print-check.md`

- [ ] **Step 1: Write `README.md`.** What ChequeLeaf is; requirements (Node 24); `npm install`, `npm start`, the address to open; where data lives (`data/chequeleaf.db`, `data/uploads/`) and that copying the `data` folder is the backup; `CHEQUELEAF_HOST=0.0.0.0` to allow other machines on the office network, with a note that traffic is not encrypted; the three env names.

- [ ] **Step 2: Write `docs/print-check.md`**, the owner's paper check: create a layout from a scan; Test print on plain paper at 100% with margins None; hold it against a real cheque to the light; use the fine adjustment and repeat; then print one real cancelled leaf. Include a table to note printer model, paper setting used and the final offsets.

- [ ] **Step 3: Run `npm test` at the root.** Expected: every workspace passes.

- [ ] **Step 4: Run `npm start` and walk the whole path:** set up an account, create a layout, type three cheques with "Save and add another", upload the sample list, open Print, select each entry, print one to the browser's "Save as PDF" and confirm the PDF page is 202 × 92 mm with text only, mark it printed, open both reports.

- [ ] **Step 5: Commit** `docs: run instructions and print check`.
