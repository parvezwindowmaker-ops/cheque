# ChequeLeaf

ChequeLeaf prints payment details onto your own pre-printed bank cheques with an ordinary office printer, and keeps a register of every cheque you issue.

- Set up each kind of cheque once: upload a picture of it and drag the fields (payee, date, amount in words, amount in figures, A/c Payee crossing) to where they belong.
- Record cheques by typing them in, or by uploading an Excel or CSV list.
- Pick a cheque, check the preview, and print. Only the details are printed, never the picture.
- Print RTGS/NEFT beneficiary details on the back of a cheque.
- See totals by party and by month, and export printed cheques and their parties to Excel (`.xlsx`).

It runs on your own computer. Nothing is sent anywhere else.

## Install it on a Windows PC in one step

On the PC that will print the cheques, open **PowerShell** (Start menu → type `PowerShell`) and paste:

```powershell
irm https://raw.githubusercontent.com/parvezwindowmaker-ops/cheque/HEAD/windows/install.ps1 | iex
```

Or download [`windows/install.cmd`](windows/install.cmd) and double-click it. Windows asks once for administrator permission. The first install takes about 5 to 10 minutes and needs an internet connection; after that ChequeLeaf works offline.

The setup:

- downloads its own copy of Node.js into `C:\Program Files\ChequeLeaf` (any other Node.js on the PC is left alone), then downloads ChequeLeaf from GitHub and builds it;
- runs ChequeLeaf as a hidden background task, **ChequeLeaf** in Task Scheduler. It starts with Windows, before anyone logs in, and no window opens. If ChequeLeaf ever stops, the task starts it again within 5 minutes;
- keeps it on `127.0.0.1:4300`, so only that PC can open it;
- puts a **ChequeLeaf** icon on the desktop and in the Start menu, and opens it in the browser so you can create your account.

| What | Where |
|---|---|
| The program | `C:\Program Files\ChequeLeaf` |
| Your data (register, layouts, pictures) | `C:\ProgramData\ChequeLeaf\data`, which only administrators can open |
| Backups, made before each update (the last five are kept) | `C:\ProgramData\ChequeLeaf\backups` |
| Logs | `C:\ProgramData\ChequeLeaf\logs` (`server.log`, `install.log`) |
| Settings (port and the rest of the table below) | `C:\ProgramData\ChequeLeaf\chequeleaf.env` |

**To update**, run the same command again. It fetches the newest code, backs up the data, switches over and checks that the new version answers. If it does not, the previous version is put back. **To remove ChequeLeaf**, go to Settings → Apps, find ChequeLeaf and choose Uninstall. Your data folder is kept.

Options, for `install.cmd` or `windows\install.ps1`: `-Port 4301` (use another port if 4300 is taken; remembered for later runs), `-Uninstall`, `-Force` (rebuild even if nothing changed), `-NoBrowser`, `-Source <folder>` (install from a copy of the code on that PC instead of downloading it).

## Or run it by hand

You need Node.js 24 or newer, and Chrome or Edge on a desktop or laptop. In this folder:

```
npm install
npm start
```

`npm start` builds the app and then runs it. When it prints `ChequeLeaf is running at http://127.0.0.1:4300`, open that address in your browser. The first time, it asks you to create an account.

To stop it, press Ctrl+C in the window where it is running.

## First steps

1. **Create your account**: business name, username and a password of at least 8 characters.
2. **Cheque layouts.** Every account starts with a ready-made layout, "Standard cheque (CTS-2010)", at the standard Indian cheque size of 202 × 92 mm with every field placed. Open it (or add another with **Add layout**, one per bank or account), upload a flat scan or photo of your cheque, crop it to the cheque's edges, drag each box onto its place and save. The field positions are a starting point, not a measurement of any one bank's cheque. When you add a layout you can instead start from positions measured on a sample SBI, HDFC Bank or ICICI Bank leaf (**Start from**). Those are good to about 2 mm, because leaves differ a little between print runs, so always do the test print below before printing on a real cheque. Until you upload a picture, the screen draws the printed lines of the chosen leaf (pay line, Rupees lines, ₹ box, date boxes) behind the fields, so you can see where each detail lands; pick another under **Cheque design shown behind**, or none. The drawing is never printed.
3. **Test print on plain paper** from the layout screen, hold the page against a real cheque, and use the fine adjustment arrows until it lines up. The steps are in [docs/print-check.md](docs/print-check.md).
4. **Register → New cheque**, or **Upload a list**.
5. **Print cheques**: select an entry, look at the preview, print, and answer "Did it print correctly?". If a detail sits in the wrong place, choose **Adjust position** on the same screen: upload or replace the picture of your cheque, drag each detail onto its place (arrow keys move it 0.5 mm), shift the whole print if your printer lands a little off, and **Save positions**. The new positions are saved to the layout, so every cheque printed with it follows.

### Printing

In the browser's print dialog, set **Scale to 100%** (or "Actual size") and **Margins to None**. Choose the paper size and the tray in the same dialog or in your printer's settings; ChequeLeaf does not control how the leaf is fed.

### Uploading a list

The file is an Excel workbook (`.xlsx`) or a CSV file, up to 5 MB and 5,000 rows. The first row holds the headings. Only **Name** and **Amount** are required. A sample file can be downloaded from the upload screen.

| Column | Headings accepted |
|---|---|
| Party name | Name, Name of Party, Party, Payee |
| Amount | Amount |
| Cheque date | Date, Cheque Date (blank means today; typed dates are day/month/year) |
| Cheque number | Cheque No, Cheque No., Cheque Number |
| Cheque type | Cheque Type, Crossing ("A/c Payee" or "No") |
| Purpose | Purpose, Purpose of Payment, Remarks |
| RTGS/NEFT details | Beneficiary Name, A/c Type, Beneficiary A/c No., Mobile No., Bank Name, IFSC Code, Bill No. |

You see every row, with any problems explained, before anything is added to the register.

## Your data and backups

Everything is kept in the `data` folder: `C:\ProgramData\ChequeLeaf\data` when installed with the one-step setup, otherwise next to this file:

- `data/chequeleaf.db`: accounts, layouts, the register and settings
- `data/uploads/`: the cheque pictures

**To back up, stop ChequeLeaf and copy the whole `data` folder.** To restore, put the copy back. With the one-step setup, stop it with `Stop-ScheduledTask ChequeLeaf` in an administrator PowerShell and start it again with `Start-ScheduledTask ChequeLeaf`; the setup also makes a backup by itself before every update.

## Settings for the person who installs it

These are environment variables, set before `npm start`:

| Variable | Default | Meaning |
|---|---|---|
| `CHEQUELEAF_PORT` | `4300` | The port the app listens on |
| `CHEQUELEAF_HOST` | `127.0.0.1` | `127.0.0.1` keeps the app on this computer. `0.0.0.0` lets other computers on the office network open it |
| `CHEQUELEAF_DATA` | `./data` | Where the database and pictures are kept |
| `CHEQUELEAF_CLIENT_IP_HEADER` | none | Behind a proxy, the header holding the visitor's address (`cf-connecting-ip` for a Cloudflare tunnel). Also means every account, the first included, is made on the server itself |
| `CHEQUELEAF_HTTPS` | off | `1` when people reach ChequeLeaf over HTTPS, so the login cookie travels encrypted only |

Opening the app to the network (`CHEQUELEAF_HOST=0.0.0.0`) sends logins and data over the network unencrypted. Do it only on a network you trust, and never expose it to the internet as it is.

## Running it on a server with a domain

To reach ChequeLeaf from anywhere over HTTPS, run it in Docker on a server that has a Cloudflare tunnel (cloudflared):

1. Copy this folder to the server and run `docker compose up -d --build` there. `compose.yaml` keeps the app on the server's `127.0.0.1:4300`, reads visitor addresses from Cloudflare, marks the cookie HTTPS-only and keeps the data in `./data` next to it.
2. Create your account before the domain goes live. From your own computer open an SSH tunnel, `ssh -L 4300:127.0.0.1:4300 <server>`, and go to `http://localhost:4300`. Accounts can be created only this way: visitors through the domain can only log in.
3. In Cloudflare, add a public hostname to the tunnel (for example `cheque.example.com`) pointing to `http://localhost:4300`.

To update, copy the new code over the old (keep `data`) and run `docker compose up -d --build` again. To back up, run `docker compose stop`, copy `data`, then `docker compose start`.

## Security, in short

- Every screen needs a login. Passwords are stored only as salted scrypt hashes.
- Five wrong passwords lock a username for one minute on the computer they were typed on, so guesses made on another computer cannot lock you out. A session ends after 12 idle hours.
- Once the first account exists, further accounts can be created only on the computer ChequeLeaf runs on (open it there through `localhost`), never from another computer on the network. Behind a proxy on the internet this holds for the first account too.
- Each account sees only its own layouts, cheques and pictures.
- Uploaded pictures must really be JPEG or PNG (the content is checked, not the file name) and are limited to 10 MB.
- Uploaded lists are read as data only; formulas and macros are never run, and the file is not kept.

There is no "forgot password" yet. Keep the password somewhere safe.

## For developers

```
npm run dev     # server on 4300 and the Angular dev server on 4200, both reloading on change
npm test        # all tests: shared, server, web
npm run build   # build everything
```

The code is one npm workspace:

- `shared/`: amount in words, Indian number formatting, and the function that turns a cheque plus a layout into positioned print items. Used by both sides.
- `server/`: Fastify API over one SQLite file (`node:sqlite`).
- `web/`: Angular 22 app.

The design and build plan are in `docs/superpowers/`.
