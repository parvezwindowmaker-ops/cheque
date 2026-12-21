# ChequeLeaf: cheque printing web app design

Date: 2026-11-30
Status: approved by the owner with changes on 2026-11-30 (print setup simplified, name chosen, cheques entered either by typing or by uploading an Excel list)

"ChequeLeaf" is a working name picked by the designer. It has not been checked against existing trademarks or domains.

## 1. Intent

Build a web app that prints payment details onto a real, pre-printed bank cheque leaf using an ordinary office printer, and keeps a register of every cheque issued.

It replaces an Excel workbook (`CHEQUE-PRINT.xlsm`, a third-party tool) that the owner studied as the reference for behaviour. The workbook works, but it has one fixed cheque layout, a 3,000-row limit, bugs in amount-in-words, and no proper storage. The owner wants to turn the idea into their own product. For now it runs on a local machine, not on the internet. Licensing comes later.

The app must be built from the behaviour described here. Nothing from the workbook is reused: not its name ("MoneyFlex", "ChequePrint"), images, wording or file.

## 2. What the owner decided

- It is a web app with a backend, because cheque images and data must be stored.
- The user uploads a picture of their own cheque.
- The details are **printed on the real paper cheque by the printer**. There is no "download the filled cheque" feature.
- It is not going online for now. Some security is still wanted.
- Licensing is a future addition. Keep the first version simple.
- Build it the fastest way.
- Cheques can be entered two ways: typed into the app one by one, or uploaded as an Excel list. Both are kept. Selecting a different entry shows and prints that entry's cheque.
- Paper size and how the leaf is fed are handled by the user in the printer's own settings. The app does not manage them.
- The designer picks the product name.

Everything else in this document is the designer's call, marked "(call)" where it matters, and open to correction.

## 3. Goals

1. A user can set up their bank's cheque once, by uploading its picture and placing the fields on it.
2. A user can record a cheque and print its details onto the paper leaf, aligned with the pre-printed boxes and lines.
3. Alignment can be checked on plain paper before a real leaf is used, and corrected without redoing the layout.
4. The register holds every cheque with search, post-dated flags and simple reports.
5. Only a logged-in user can see or change anything.

## 4. Non-goals for this version

- Licensing, trials, subscriptions.
- Hosting on the internet, HTTPS certificates, email, password reset by email.
- Downloading the filled cheque as an image or PDF.
- Reading the uploaded cheque automatically (finding fields, reading bank name or MICR).
- Straightening a skewed photo. The user uploads a flat scan and crops it.
- Importing from accounting software, or reading the reference workbook's own file layout. (Uploading a plain list is in scope, see 7.5.)
- Managing paper size, tray or feed direction. The user sets those in the printer dialog.
- Printing the cheque number, MICR line or signature.
- Phone-sized screens. The app targets a desktop browser (Chrome or Edge).
- Several staff logins sharing one business's data (see section 8).

## 5. Anti-goals

These would make the product a failure even if it technically works:

- Printing that lands off the boxes on a real cheque, wasting leaves.
- The uploaded cheque picture being printed onto the paper cheque.
- A wrong amount in words or figures.
- One account being able to read another account's cheques or images.

## 6. Approaches

### How the cheque gets printed

| | Approach | Trade-off |
|---|---|---|
| A | **Browser print.** The app opens a print-only page laid out in millimetres and calls the browser's print dialog. | Fastest to build, works with any installed printer, no extra software. The user must print at 100% scale with no margins; the app says so and offers a test print. |
| B | Server builds a PDF at exact size; the user prints the PDF. | Slightly more predictable sizing, but an extra step for the user and a PDF library to maintain. The owner said no download. |
| C | The server sends the job straight to the printer with no dialog. | One click, but tied to one machine's printer drivers, hard to support, and breaks when the app later goes online. |

**Chosen: A** (call). The owner asked for the fastest route and for printing rather than downloading. The print page is a separate screen fed by the same layout data, so B can be added later without touching the rest.

### How the app is built

| | Approach | Trade-off |
|---|---|---|
| A | **Angular front end + one small Node server + one SQLite file**, images in a folder. One process serves both the screens and the API. | Nothing to install besides Node. One command starts it. One language (TypeScript) throughout. Moves online later by changing the database and adding HTTPS. |
| B | Angular + .NET API + SQL Server. | Sturdier for a large hosted product, but slower to build and needs a database server on every machine. |
| C | No backend, everything in the browser's storage. | Fastest of all, but images and data live in one browser profile and vanish if it is cleared. The owner ruled it out. |

**Chosen: A** (call). The machine already has Node 24 and the Angular CLI.

## 7. How it works for the user

### 7.1 First run and login

- On first start there are no accounts. The app shows a "create your account" screen: business name, username, password.
- After that, the login screen. A session lasts until logout or 12 hours of inactivity (call).
- A logged-in user can change their password by entering the old one.
- Creating further accounts is allowed from the login screen for now (call). Each account is a separate business with its own data. Once the first account exists, further accounts can be created only on the computer the app runs on, not from other computers on the office network. (Changed 5 December 2026.)

### 7.2 Cheque layouts

A layout describes one kind of cheque leaf, for example "HDFC current account". An account can have several and marks one as default.

Every account starts with one ready-made layout, "Standard cheque (CTS-2010)": 202 × 92 mm with every field placed at a starting position, and set as the default. It is an ordinary layout the owner can rename, adjust or delete, and it is not recreated once deleted. Its positions are a starting point, not a measurement of any one bank's cheque. The layout list shows a small preview of each layout with sample details drawn on it. (Added 1 December 2026.)

A new layout can start from the standard positions or from ready-made positions for a State Bank of India, HDFC Bank or ICICI Bank leaf. Banks publish no field positions, so these were measured from sample cheque pictures and are good to about 2 mm; the list says so and asks for one test print on plain paper first. Only banks with a clear, flat sample were added; more can be measured from the owner's own scans. Only the front positions differ; the back starts at the standard positions. (Added 5 December 2026.)

While a layout has no picture of the front, the screen (layout list, layout editor, print preview and Adjust position) draws a plain line drawing of the leaf behind the fields: the pay line, the two Rupees lines, the ₹ box, the eight date boxes, and the account number box, signature line and MICR band where they usually are. Each ready-made layout brings its own drawing, made from the same measurements; the owner can pick another or none in the layout editor. It is our own drawing, with no bank's artwork, and it is never printed. A picture, once uploaded, takes its place. Layouts made before this show the standard drawing. (Added 6 December 2026.)

Setting up a layout:

1. **Upload** a scan or photo of the cheque front (JPEG or PNG, up to 10 MB).
2. **Crop** it to the cheque's edges by dragging a rectangle. The cropped picture is what is stored.
3. **Size.** Enter the leaf's real width and height in millimetres. Default 202 × 92 mm, the standard Indian cheque size.
4. **Place the fields** by dragging and resizing boxes on the picture:
   - Payee name
   - Date: one resizable eight-cell strip (DDMMYYYY) divided evenly into eight digit boxes. (Changed 21 December 2026 from separate first- and last-digit boxes.)
   - Amount in words, line 1
   - Amount in words, line 2
   - Amount in figures
   - "A/c Payee" crossing (text between two lines, rotated; angle adjustable, default about −30°)
5. Each field has font size, bold on/off and alignment. Each field can be switched off. One font for the whole layout, chosen from a short list of common fonts (call).
6. **Back side (optional).** A second picture with its own fields for RTGS/NEFT details: beneficiary name, account number, account type, bank name, IFSC, mobile, bill number. Same placing method.

Positions are stored in millimetres from the cheque's top-left corner, so they do not depend on the picture's resolution.

The picture is a guide on screen only. It is never part of what is printed.

```
┌ Layout: HDFC current ──────────────────────────────────────┐
│  ┌──────────────── cheque picture ────────────────────┐    │
│  │                 [A/c Payee]       [D][D][M][M][Y][Y][Y][Y] │
│  │ Pay [ payee name                              ]     │    │
│  │ Rupees [ amount in words line 1               ]     │    │
│  │ [ amount in words line 2      ]   [ ₹ figures ]     │    │
│  └─────────────────────────────────────────────────────┘    │
│  Selected: Payee name   Size 12pt  Bold ☑  Align left       │
│  Adjust: ← 0.5mm →  ↑ 0.5mm ↓   [ Test print ]  [ Save ]     │
└─────────────────────────────────────────────────────────────┘
```

### 7.3 Print setup and alignment

The print page is the size of the cheque leaf, with the fields at their saved positions. The user chooses the paper size, tray and feed direction in the printer dialog; the app does not manage them (owner's decision).

The app keeps two small aids, because they are cheap and save cheque leaves (call):

- **Fine adjustment:** move everything right/left and down/up in steps of 0.5 mm, saved per layout.
- **Test print:** prints sample text and thin outlines of every field on plain paper, to hold against a real cheque.

The app reminds the user to print at 100% ("Actual size") with margins set to none.

### 7.4 The register

One row per cheque:

| Field | Notes |
|---|---|
| Cheque date | Required |
| Party name | Required. Suggestions from saved parties as the user types |
| Amount | Required. From ₹1.00 up to ₹9,99,99,99,999.99 (call), two decimals. Amounts under one rupee are rejected (call) |
| Cheque number | Optional. Six digits. Warns, without blocking, if the number already exists in this account |
| Crossing | "A/c Payee" or none |
| Purpose of payment | Free text, with previously used purposes suggested |
| RTGS/NEFT cheque | Yes/No. See 7.7 |
| Bill number | Optional free text, asked only when RTGS/NEFT is Yes. Printed on the back side (call: the reference workbook keeps it as its own column, separate from purpose) |
| Layout | Which cheque layout to print with. Defaults to the account's default |
| Status | Not printed, Printed (with date and time), Cancelled |

The list shows the newest first, with search by party or cheque number, and filters for date range and status. A cheque dated today shows "Today". A cheque dated in the future shows "Post-dated" and the days left. There is no row limit.

For typing several cheques in a row, the entry form has "Save and add another", which keeps the form open with the date kept and the other fields cleared (call).

A printed cheque can still be edited and reprinted. A cheque can be cancelled but not deleted once printed (call); an unprinted one can be deleted.

### 7.5 Uploading a list

Besides typing cheques one by one, the user can upload a list. Each row becomes a cheque in the register with status "Not printed". Both ways of entering end up in the same register and print the same way.

- **File types:** Excel (`.xlsx`) or CSV, up to 5 MB and 5,000 rows (call). The first sheet is read; the first row holds the column headings.
- **Sample file:** the upload screen offers a sample file with the expected headings.
- **Columns** are matched by heading, ignoring case and extra spaces (call):

  | Column | Headings accepted | Rule |
  |---|---|---|
  | Party name | Name, Name of Party, Party, Payee | Required |
  | Amount | Amount | Required, same limits as 7.4 |
  | Cheque date | Date, Cheque Date | Optional. Blank means the day of upload. Text dates are read as day/month/year |
  | Cheque number | Cheque No, Cheque No., Cheque Number | Optional |
  | Crossing | Cheque Type, Crossing | "A/c Payee" or "No". Blank means A/c Payee |
  | Purpose | Purpose, Purpose of Payment, Remarks | Optional |
  | Beneficiary name, A/c type, A/c number, Mobile, Bank name, IFSC, Bill number | Same words | Optional. If any is filled, the row is an RTGS/NEFT cheque |

  Unknown columns are ignored.
- **Check before saving:** after upload the app shows every row, marks the ones with problems (missing name, bad amount, unreadable date) and says why. The user confirms; good rows are added and bad rows are skipped and listed. Nothing is saved before the user confirms.
- **Layout:** all rows get the account's default layout, changeable on the confirm screen.
- **Undo:** each upload is remembered with its file name, time and row count. The register can be filtered to one upload, and an upload's unprinted cheques can be removed in one step.
- Parties are saved from the list automatically, as in 7.6.

### 7.6 Parties

A party is saved automatically the first time its name is used. A party can also hold beneficiary details for RTGS/NEFT: beneficiary name, account number, account type (Saving, Current, OD, CC, Loan), bank name, IFSC, mobile. These fill in on the cheque when the party is picked, so they are typed once.

### 7.7 Printing a cheque

The print screen has the list of cheques on one side and the cheque preview on the other. Selecting a different entry changes the preview at once (owner's decision). Next and previous buttons step through the list.

```
┌ Print ───────────────────────────────────────────────────────────┐
│ Search [          ]     │  ┌────────── cheque preview ─────────┐ │
│ ▸ HP Power Pvt Ltd.     │  │        A/c Payee    0 5 0 1 2 0 2 6 │ │
│   Rajesh Collection     │  │ Pay **HP Power Pvt Ltd.**          │ │
│   Manoj Singh           │  │ **Ten Lakh Fifty Four Thousand...  │ │
│   Bang & Olufsen        │  │              **10,54,908/-         │ │
│   ...                   │  └────────────────────────────────────┘ │
│ [◂ Prev] [Next ▸]       │  [ Print ]  [ Print back ]              │
└──────────────────────────────────────────────────────────────────┘
```

1. The user selects a cheque, from the register or on the print screen.
2. The preview shows the details drawn over the cheque picture, exactly where they will print.
3. Print opens the browser's print dialog with a page that contains the details only.
4. Afterwards the app asks "Did it print correctly?" Yes marks the cheque as Printed and moves to the next unprinted entry.
5. If the cheque is an RTGS/NEFT cheque and the layout has a back side, the user can then print the back the same way.

Several unprinted cheques that use the same layout can be selected and printed in one job, one cheque per page, in cheque-number order (call).

**Adjusting the position while printing** (owner's request, added 2 December 2026). The print screen has an "Adjust position" button, so the owner does not have to leave for the layout screen:

- The selected cheque's own details are shown on the uploaded picture of the leaf, each with a handle. Dragging a handle, or pressing the arrow keys on it (0.5 mm a press), moves that detail. The date moves as one eight-cell strip and its corner can also be dragged here to match the spacing of the leaf's eight date boxes; every field's font size and style stay on the layout screen. (Updated 21 December 2026.)
- A picture of the cheque can be uploaded or replaced here, with the same crop step as on the layout screen. When the layout has no picture, the print screen says so and offers to add one.
- Arrows shift the whole print for a printer that lands a little off. This is the layout's fine adjustment (7.3): it moves what reaches paper, not what is drawn over the picture.
- "Save positions" saves to the layout, so every cheque printed with that layout follows; there is no per-cheque position (call). Printing is held until the changes are saved or cancelled, so what is printed is always what is saved.
- The moved positions stay on screen when another cheque of the same layout is selected, so a long name can be checked. Choosing a cheque on another layout, or leaving the screen, asks first when positions are unsaved.

Approaches considered: a link to the layout screen (already there, and what the owner found too far away); positions per cheque (rejected: a leaf's boxes are the same for every cheque in the book, so a correction made once must hold for the next cheque); saving on every drag (rejected: an accidental drag would silently change every later print).

What is printed:

- **Payee:** the party name, wrapped in the account's start and end marks. Default `**Name**`.
- **Date:** eight digits, one per box.
- **Amount in words:** see 7.8. If it does not fit in line 1 at the chosen font size, it breaks at a word boundary and continues on line 2. If it does not fit in both lines, the preview shows a warning and printing is blocked until the font size is reduced. With line 1 switched off, line 2 alone carries all the words, with the same warning and block when they do not fit. (Added 5 December 2026.)
- **Amount in figures:** see 7.8.
- **Crossing:** only when the cheque's crossing is "A/c Payee".
- **RTGS/NEFT cheque:** the payee line prints the account's "self" text (default "Yourself") instead of the party name, and the back side carries the beneficiary's details.

### 7.8 Amount rules

Indian numbering throughout.

Figures: Indian comma grouping, wrapped in the account's marks. Paise shown only when not zero.

| Amount | Figures |
|---|---|
| 1054908 | `**10,54,908/-` |
| 1054908.50 | `**10,54,908.50/-` |
| 500 | `**500/-` |
| 1250000000 | `**1,25,00,00,000/-` |
| 9999999999.99 | `**9,99,99,99,999.99/-` |

Grouping is strict Indian style at every size: the last three digits, then pairs (call).

Words: each word capitalised, units of Crore, Lakh, Thousand, Hundred, ending in "Only". Paise, when present, are added as "And … Paise". The word "Rupees" is not printed, because the cheque already has it.

| Amount | Words |
|---|---|
| 1054908 | Ten Lakh Fifty Four Thousand Nine Hundred Eight Only |
| 180000000 | Eighteen Crore Only |
| 1054908.50 | Ten Lakh Fifty Four Thousand Nine Hundred Eight And Fifty Paise Only |
| 100 | One Hundred Only |
| 1250000000 | One Hundred Twenty Five Crore Only |

The words are also wrapped in the account's marks. Default `**…Only/-`.

### 7.9 Settings (per account)

- Start and end marks for payee, for amount in figures, and for amount in words.
- Text style: normal or all capitals, applied to payee and amount in words.
- "Self" text for RTGS/NEFT cheques.
- Business name.

### 7.10 Reports

- **By party:** each party with total amount and number of cheques, plus grand totals, for a chosen date range. Cancelled cheques are left out.
- **By month:** twelve monthly totals starting from a chosen month and year, plus the sum.

Both can be printed from the browser.

## 8. Accounts and security

- **One account = one business** (call). Every layout, party, cheque and setting belongs to an account, and every request is checked against the logged-in account. This costs little now and is what an online, licensed version will need. Several staff sharing one business is left for later.
- Passwords are stored hashed with a slow, salted algorithm. Minimum length 8.
- Login uses a session cookie that scripts cannot read, sent only to this site. Sessions are stored on the server and removed on logout.
- Repeated failed logins for a username are slowed down: after 5 failures, a 1-minute wait (call). Failures are counted per username and computer, so guesses on one computer cannot lock the owner out on another. (Changed 5 December 2026.)
- Requests that change data are protected against cross-site forgery.
- The server listens on the local machine only by default. A setting opens it to the office network.
- It can also run in Docker on a server, reached from the internet over HTTPS through a Cloudflare tunnel. There the visitor's address comes from Cloudflare's header, the login cookie is sent over HTTPS only, and every account, the first included, is created on the server itself (through an SSH tunnel). (Added 5 December 2026.)
- Picture uploads: only JPEG and PNG are accepted, checked by content and not by file name; size capped at 10 MB; stored under a generated name outside the folder that serves the screens; served only to the owning account.
- List uploads: only `.xlsx` and CSV, capped at 5 MB and 5,000 rows, read on the server as data only (formulas and macros are never run) and not kept after the rows are saved.
- All database access uses parameterised queries. All input is validated on the server.

## 9. Technical shape

Calls by the designer; the builder may change details that do not alter behaviour.

- **Front end:** Angular 22, standalone components, signals. Drag and resize for field placement with the Angular CDK. Plain hand-written styles, no large UI kit.
- **Server:** Node 24, TypeScript, Fastify. Serves the built front end and a JSON API under `/api`.
- **Storage:** one SQLite file plus an `uploads` folder, both under a `data` folder that is easy to back up by copying.
- **Print page:** a route that renders only the fields, absolutely positioned in millimetres, with a print stylesheet that sets the page size and zero margins.
- **Start-up:** one command builds and starts everything; the app opens at `http://localhost:<port>`.

Data, in outline:

- `accounts`: business name, username, password hash, settings.
- `sessions`: token, account, expiry.
- `layouts`: account, name, default flag, front picture, back picture, width and height in mm, font, field list (position, size, font size, bold, alignment, enabled, rotation), fine adjustment right/left and down/up in mm.
- `parties`: account, name, beneficiary details.
- `uploads_of_lists`: account, file name, time, row count.
- `cheques`: account, date, party, amount (stored as whole paise), cheque number, crossing, purpose, RTGS flag, bill number, beneficiary details as printed, layout, status, printed time, the list upload it came from (if any).

## 10. Testing

- Automated tests for amount in words and amount in figures, covering every row in 7.8 plus: 1 to 20, every tens value, 99, 101, 1,000, 1,00,000, 1,00,00,000, the maximum amount, amounts with 1 to 99 paise.
- Automated tests for date digits, line breaking of amount in words, and even spacing of date boxes.
- Automated tests for the API: login, wrong password, lockout, and one account being refused another account's layouts, cheques and images.
- Automated tests for picture upload checks: wrong type, oversize.
- Automated tests for list upload: an Excel file and a CSV file with every accepted heading; rows with a missing name, a bad amount and an unreadable date being reported and skipped; blank date and blank crossing taking their defaults; nothing saved before confirmation; removing an upload's unprinted cheques without touching typed ones.
- A manual print check by the owner: test print on plain paper held against a real cheque. This does not block the rest of the build (owner's decision that the printer side is theirs to adjust). If browser printing cannot be made to align, the fallback is approach B in section 6.

## 11. Build order

1. Server skeleton, accounts, login, security.
2. Amount and date formatting, with tests.
3. Layouts: upload, crop, size, field placement.
4. Print page, fine adjustment, test print.
5. Register and parties (typed entry).
6. Uploading a list.
7. Print screen: select an entry, preview, print, single then several.
8. Settings.
9. Back side for RTGS/NEFT.
10. Reports.

## 12. Left to the builder

- Screen design and visual style.
- Exact API routes and table columns.
- Choice of SQLite library, spreadsheet-reading library and password-hashing function, within the rules in section 8.
- The font list.
- How the crop tool works in detail.

## 13. Open for the owner

Nothing at present.
