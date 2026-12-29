# Repair shop queue app: specification of version 1

Status: draft.

## 1. Problem

A motorcycle repair shop keeps its queue on paper. Three mechanics repair about 25 motorcycles a day. Only a person beside the paper can see the queue. Customers must ask the front desk when their motorcycle is ready. The count of the repairs at the end of the day is manual work.

## 2. Solution

One web app replaces the paper queue. Staff see the same list on their phones and on the front desk laptop. A TV in the waiting room shows the plate number and the status of each motorcycle. Each customer gets a private link by QR code. The owner of the shop sees a daily report.

All screens are in Indonesian. The time zone is `Asia/Jakarta` (UTC+7, no summer time).

### Not in version 1

- Prices and invoices. This is the first item for a later version.
- Spare parts stock.
- WhatsApp or other messages to customers.
- Bookings.
- An estimated time for the customer.
- Work without an internet connection. Staff use mobile data when the Wi-Fi stops.

## 3. Glossary

| Word            | Meaning                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Job             | One visit of one motorcycle to the shop. The same plate can have many jobs over time.                                                    |
| Status          | One of the five states of a job: waiting, in repair, waiting for parts, ready, collected.                                                |
| Cancelled       | The end of a job that the shop does not complete. It is not one of the five statuses. The front desk can return the job on the same day. |
| Open job        | A job that is not collected and not cancelled.                                                                                           |
| Closed job      | A job that is collected or cancelled.                                                                                                    |
| Named mechanic  | The mechanic that the front desk gives a job to, for example because the customer asked for them. A job can have no named mechanic.      |
| Repair mechanic | The mechanic who does the repair. The job gets this name when a mechanic takes it.                                                       |
| Queue order     | The order in which the server saved the jobs. The clock of a phone has no effect.                                                        |
| Number in front | The number of older waiting jobs that can make this job wait longer. See section 5.2.                                                    |
| Completed job   | A job that is ready or collected. See section 5.6.                                                                                       |
| Customer link   | A private address that shows one job.                                                                                                    |
| TV address      | A private address that shows the TV page.                                                                                                |
| Job history     | The list of changes to a job: who, what and when.                                                                                        |

"Named mechanic" and "repair mechanic" are two different fields. The queue rule uses the first one. The report uses the second one. With one field, a correction from "in repair" to "waiting" would lose the mechanic that the customer asked for. See [the decision](../adr/0005-two-fields-for-the-mechanic.md).

## 4. Users and roles

| Role       | Can do                                                                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner      | All that the front desk can do. Also: read the daily report, manage staff, stop a sign-in, make a new TV address.                                     |
| Front desk | Add, correct, cancel and return a job. Give a job to a named mechanic. Mark a job as collected. Show the QR code. Search old jobs.                    |
| Mechanic   | See the queue. Take the next job. Change the status of a job of which they are the repair mechanic. Undo "ready" on such a job until it is collected. |
| TV         | Read plate numbers and statuses. No sign-in.                                                                                                          |
| Customer   | Read one job through the customer link. No sign-in.                                                                                                   |

One staff member can have more than one role. The server checks the role at each request. To hide a button is not a check.

### User stories

1. As front desk staff, I add a motorcycle in less than 30 seconds, so that the customer does not wait.
2. As front desk staff, I see a warning when the plate already has an open job, so that I do not add it two times.
3. As front desk staff, I give a job to the mechanic that the customer asked for.
4. As front desk staff, I correct a mistake or cancel a job, so that the list is always true.
5. As a mechanic, I press one button to get the next motorcycle, so that I do not walk to the front desk.
6. As a mechanic, I change the status with one tap.
7. As a customer, I see on the TV or on my phone when my motorcycle is ready.
8. As a customer, I see how many motorcycles can make mine wait longer.
9. As the owner, I see each day how many repairs are done, in total and for each mechanic.
10. As the owner or front desk staff, I find an old job by its plate number.
11. As the owner, I stop the sign-in of a staff member immediately when a phone is lost or a person leaves.

## 5. Rules

### 5.1 Status flow

```
              mechanic takes            repair done         customer collects
  WAITING ---------------> IN REPAIR ---------------> READY ---------------> COLLECTED
                            |     ^
               part missing |     | part arrives
                            v     |
                        WAITING FOR PARTS

  Front desk: each open job -> CANCELLED
  Front desk, same day only: CANCELLED -> the status before the cancellation
  Repair mechanic, with "undo": READY -> IN REPAIR
```

Normal changes:

| From              | To                | Who                               | Effect                                          |
| ----------------- | ----------------- | --------------------------------- | ----------------------------------------------- |
| (new)             | Waiting           | Front desk                        | The job gets the next place in the queue order. |
| Waiting           | In repair         | Mechanic, with "take next" only   | The mechanic becomes the repair mechanic.       |
| In repair         | Waiting for parts | Repair mechanic, front desk       | The repair mechanic does not change.            |
| Waiting for parts | In repair         | Repair mechanic, front desk       | The job does not go back into the queue.        |
| In repair         | Ready             | Repair mechanic, front desk       | The server saves the ready time.                |
| Ready             | In repair         | Repair mechanic, with "undo"      | The server removes the ready time.              |
| Ready             | Collected         | Front desk                        | The server saves the closing time.              |
| Each open status  | Cancelled         | Front desk, after "Are you sure?" | The server saves the closing time.              |

Corrections by the front desk:

- The front desk can set an open job to waiting, in repair, waiting for parts or ready.
- In repair, waiting for parts and ready each need a repair mechanic. If the job has none, the app asks for the name.
- A correction to waiting removes the repair mechanic. The named mechanic and the place in the queue order stay the same.
- A correction from ready to an earlier status removes the ready time.
- If the front desk corrects a ready job to in repair or waiting for parts and its repair mechanic was removed, the app asks for another repair mechanic. If a correction to waiting finds that the named mechanic was removed, the app asks for another one or "Siapa saja".
- The front desk can correct collected to ready for 24 hours. The ready time stays the same. If the plate has another open job, the app asks first, as for the return of a cancelled job. After 24 hours, the job is final.
- The front desk can return a cancelled job until the end of the day of the cancellation in `Asia/Jakarta`. After that, the job is final, and the front desk adds the motorcycle again if necessary.
- The front desk can correct the plate number, the customer name, the problem and the named mechanic of an open job.
- The front desk can change the repair mechanic of an open job, for example when a mechanic goes home.
- The form shows the current mechanics of the job, also when their sign-in is stopped or they are removed. The job can keep them, except in the cases of the rule above. A new mechanic must be an available mechanic.
- The form keeps the data that it had when it opened. If another person changes the job before the front desk saves the form, the server refuses the correction, and the page of the job shows the new data.

Rules for the return of a cancelled job:

- The job gets the status that it had before the cancellation. The named mechanic, the repair mechanic, the ready time and the place in the queue order stay the same. The closing time is removed.
- If the repair mechanic has another job in repair, both jobs stay in repair. The app does not ask.
- If the job needs a mechanic who was removed after the cancellation, the app asks for another one. For a waiting job, "Siapa saja" (no named mechanic) is also possible.
- If the plate has another open job, the app shows that job and asks if the front desk wants to continue. It does not block. This is the same rule as in section 5.4.
- The front desk can cancel the job again. The time limit then starts again.
- The job history shows who cancelled the job, who returned it, and when.
- The server checks the time limit with its own clock. A request at 00:00 or later is refused, also from a page that was open before. The page then says "Motor ini tidak bisa dikembalikan lagi. Tambahkan motor ini sekali lagi." It also says this if the time ends while the page is open.

### 5.2 Queue rule and number in front

**Queue rule.** "Take next" gives a mechanic the oldest waiting job that has their name as named mechanic, or that has no named mechanic. "Oldest" uses the queue order. A mechanic cannot select a different job.

**Number in front.** For a waiting job J, count waiting jobs that are earlier in the queue order:

- If J has no named mechanic, count all of them.
- If J has a named mechanic, count the jobs with the same named mechanic and the jobs with no named mechanic.

Example, when all six jobs wait:

| Queue order | Named mechanic | Number in front | Jobs in front |
| ----------- | -------------- | --------------- | ------------- |
| 1           | none           | 0               | none          |
| 2           | Budi           | 1               | 1             |
| 3           | none           | 2               | 1, 2          |
| 4           | Andi           | 2               | 1, 3          |
| 5           | Budi           | 3               | 1, 2, 3       |
| 6           | none           | 5               | 1, 2, 3, 4, 5 |

The number can be too high, but it is never too low. For a job with a named mechanic, only the work of this mechanic is important. A mechanic with no older job of their own can take J before a different mechanic takes the jobs with their name. In the example, a third mechanic takes jobs 1, 3 and 6, so job 6 can start after two jobs and not after five.

These statements must always be true:

- The number is never too low. If nobody corrects, returns or moves a job, at most this number of jobs starts before J. For a job with a named mechanic, this counts only the jobs that this mechanic starts.
- "Take next" starts a job with a number in front that is more than 0 only if this job has no named mechanic, and no job in front is for the mechanic who takes it.
- A new job never changes the number of an earlier job.
- The number of a job goes up only after a correction by the front desk, a change of a named mechanic, or the return of a cancelled job. One change of a named mechanic changes the number of each other job by one or not at all, and it never changes the number of an earlier job.
- Only waiting jobs have a number in front.

**Rejected rule:** a mechanic first takes all jobs with their own name. With that rule, a later customer can start before a customer who sees 0.

**Rejected rule:** a job with no named mechanic counts only the earlier jobs with no named mechanic. With that rule, a customer can see 0 while all mechanics at work take their own earlier jobs first.

### 5.3 "Take next" and "continue" in special cases

- **Two mechanics press at the same time.** Each one gets a different job. If only one job is left, the second mechanic sees that no job waits for them.
- **The mechanic takes a job.** The page moves to the card of the new job, also when the mechanic already has many cards. For 10 seconds, a message shows its plate: "B 1234 XYZ sekarang Anda kerjakan." The message lies above the page, so no button moves when it comes or goes. It goes away earlier when the job is not in repair with this mechanic any more, when the mechanic tries to take one more job, or when the mechanic opens a different screen.
- **The mechanic still has a job in repair.** The app shows the plate of that job and asks "Are you sure?": "B 1234 XYZ masih Anda kerjakan. Yakin mau mengerjakan motor lain juga?" With two or more jobs in repair, it shows their number and not the plates: "2 motor masih Anda kerjakan. Yakin mau mengerjakan motor lain juga?" The number comes from the server, because the list on the phone can be some seconds old. The mechanic can then take one more job. A job with status waiting for parts does not cause this question, because the mechanic is free.
- **The mechanic continues a job that waited for parts, and has another job in repair.** The app shows the plates of both jobs and asks "Are you sure?": "B 1234 XYZ masih Anda kerjakan. Yakin mau melanjutkan D 1234 ABC juga?" The first plate is the job in repair. With two or more jobs in repair, the app shows their number: "3 motor masih Anda kerjakan. Yakin mau melanjutkan D 1234 ABC juga?" The job that the mechanic continues is not in this number. The mechanic can then continue. If another person changes the job first, the question goes away. Only the mechanic gets this question, not the front desk. An "undo" of ready does not cause it.
- **No permitted job waits.** The app says so. It also says how many jobs wait for other mechanics.
- **The mechanic taps two times.** After a change or a new question, the page ignores all taps for 1 second. Without this rule, the second tap can press what is now at the same place, for example a button of a different motorcycle.
- **The answer is lost.** The app says that nothing is saved. While the page stays open, the next tap sends the same request again, also with the same answer to the question. So the mechanic does not get a second job. If the list shows the new job before the next tap, that tap is a new request. The page then moves to the new job and shows its plate, as after a normal answer. If a different screen is open, this happens when the mechanic comes back to "Pekerjaan saya".

### 5.4 Add a job

- The plate number is necessary. The customer name and the problem are necessary. The name has 100 characters or fewer, and the problem has 500 or fewer.
- The server removes spaces and other signs from the plate and changes it to capital letters, for example `d 1234-abc` becomes `D1234ABC`. The screens show `D 1234 ABC`.
- A plate has 2 to 12 letters and digits. If it does not have the usual Indonesian shape, the app shows a note, but it accepts the plate. New motorcycles can have a temporary number.
- If the plate already has an open job, the app shows that job and asks if the front desk wants to continue. It does not block. The server makes this check, because the list on a phone can be some seconds old.
- The front desk can select a named mechanic. The first option is "Siapa saja" (no named mechanic). The list has only the available mechanics: those who are active and can sign in. If the owner stops or removes the selected mechanic before the front desk saves the job, the form keeps the name, and the server refuses it: "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain." The form never changes to "Siapa saja" without a word.
- After the job is saved, the laptop shows the QR code of the customer link.

### 5.5 Changes that must not get lost or happen two times

- The app says "saved" only after the server confirms the change.
- If the connection fails, the app says that the change is not saved. It keeps the text in the form. A request without an answer after 15 seconds is a failed connection.
- While the app saves, the form stays on the screen and its text cannot change. The "back" button works again after the answer. Thus a failed save is always visible.
- Each change has a request number that the phone makes. If the phone sends the same request again, the server does the change one time and gives the same answer. After a failed try, the same text keeps its number. A different text gets a new number. If an earlier try of the same form is already saved, the app shows that job and asks before it adds a second one, also when the plate is different. It also says that the job has the first text: "Motor ini sudah tersimpan dengan data yang Anda kirim pertama kali. Periksa lagi datanya."
- Each job has a version number. If another person changed the job first, the server refuses the change, and the app shows the new data.
- A change and its row in the job history are saved together, or not at all.

### 5.6 Daily report

For one selected day in `Asia/Jakarta`, the report shows:

- **Repairs done:** jobs with a ready time on that day that are not cancelled.
- **Collected:** jobs with status collected and a closing time on that day.
- **Repairs for each mechanic:** the repairs done, divided by repair mechanic. The sum is equal to "repairs done".

A job counts one time, on the last day on which it reached ready, and only for the repair mechanic at that time. If one mechanic starts a repair and another one completes it after a removal, it counts for the second one. If the front desk corrects a job from ready to an earlier status, or the repair mechanic undoes "ready", the job does not count until it is ready again. The report of the earlier day goes down by one. The report shows a removed staff member with their name.

If the front desk cancels a job that is ready, the job does not count. If it returns the job, the job counts again on the day on which it reached ready. The report of an earlier day can thus go down and up again.

### 5.7 Old jobs

- The owner and the front desk search by plate number, or by a part of it with 3 or more characters. The newest job is first. Mechanics cannot search. Only the owner can read the daily report.
- The result shows the dates, the status, the problem, the mechanic, the customer name and the job history.
- The app keeps all jobs. One year after the closing time, a daily task deletes the customer name. The search then shows that the name is deleted.
- The job history never contains a customer name. When the front desk corrects a name, the history says only that the name changed. If it kept the old value, the deletion would not be complete.
- When the front desk corrects a plate number, the history shows the old and the new number.
- The daily task runs at 01:00 WIB (18:00 UTC). If a run fails, the next run deletes all names that are due.

## 6. Access

### 6.1 Sign-in

- Staff sign in with a name and a PIN of 6 digits. The owner sets the PIN. The app refuses easy PINs such as `000000` and `123456`.
- The staff member types the name. The page does not show a list of names, because all people on the internet can open it. The phone remembers the last name. The letters A to Z can be capital or small.
- A sign-in stays valid for 30 days on that phone, counted from the sign-in. Then the page asks for the name and the PIN again.
- A person can sign out with the button "Keluar". Thus two people can use one device one after the other.
- If the connection fails, the page says "Anda belum masuk. Periksa koneksi internet, lalu coba lagi." or "Anda belum keluar. Periksa koneksi internet, lalu coba lagi."
- After the sign-in, a mechanic sees "Pekerjaan saya" first. Each other person sees the queue.
- Five wrong PINs in sequence lock the name for 15 minutes. The page shows the time of the next try. Phones that are already signed in continue to work. A sequence ends one day after its first wrong PIN.
- The app gives the same answer for a wrong PIN and for an unknown name.
- When the owner sets a new PIN for a person, the lock of that name opens immediately, and the count of its wrong PINs starts again at zero.
- There is also a limit on wrong tries from one internet address, because an attacker can try one PIN on many names. All devices of the shop share one address, so this limit is higher: 30 wrong tries in 15 minutes lock the address for 15 minutes. The time starts at the first wrong try. All IPv6 addresses with the same first 64 bits count as one address.
- A new PIN does not open the lock of an internet address, because this lock protects all names. The server also does not know which address the person uses. Thus the page has a different message for this lock: "Terlalu banyak percobaan yang salah dari jaringan internet ini. Coba lagi setelah pukul 10.15, atau pakai jaringan lain, misalnya data seluler." With mobile data, the person can sign in immediately. If the name is locked too, the page shows the message for the name, because a different network does not help.

### 6.2 Staff

- The owner adds a staff member with a name, one or more roles and a PIN. Two active staff members cannot have the same name. Capital and small letters from A to Z make no difference. A person is active until the owner removes them, also when their sign-in is stopped.
- **Stop sign-in.** The app asks "Are you sure?" first. Then all sign-ins of that person end and the PIN does not work any more. The next request from each of their phones fails. A list that is on the screen goes away at the next update, in about 10 seconds.
- **Set a new PIN.** This also ends all sign-ins of that person. A person whose sign-in is stopped gets the access back. An owner who sets their own PIN stays signed in on the phone that they use.
- **Remove.** The app asks "Are you sure?" first. Then the access stops immediately, in the same way as "stop sign-in", and the name leaves all lists of active staff. The app shows the jobs that still need this mechanic: waiting jobs with their name, and jobs in repair or waiting for parts. The removal is complete when no such job is left. The owner cannot undo a removal, but can add the person again. Old jobs and reports keep the name.
- **A removal that is not complete.** The staff page shows it under its own title, above the active staff, until it is complete. The app does not save this state. It finds the jobs again at each request.
- **Jobs of a stopped or removed mechanic.** The owner sees these jobs on the page of that person. The owner and the front desk also see a notice on the queue screen. They give each waiting job to another mechanic or to "Siapa saja" (no named mechanic). The job keeps its place in the queue order. A job in repair or waiting for parts keeps its status and needs another repair mechanic. A ready job keeps its mechanic, because the repair is done. The jobs of a stopped mechanic can also stay until the mechanic gets a new PIN.
- **Move a job.** Below each of these jobs, the owner selects a person at "Pindahkan ke" and presses "Pindahkan". The same form is on the page of the job, for the front desk and the owner. There it also gives a name to a waiting job, or removes the name. The list has only the available mechanics, without the mechanic that the job already has. "Siapa saja" is in the list only for a waiting job that has a name. When the last job of a removed person is moved, the removal is complete, without one more tap.
- **What the server refuses.** A job never goes to a stopped or removed person, also not from a page that was open before. The page then says "Mekanik ini tidak bisa dipilih lagi. Pilih mekanik lain." If another person changed the job first, or if its mechanic can sign in again, nothing is saved. The page then shows the new data and says "Perubahan untuk B 1234 XYZ tidak tersimpan, karena datanya baru saja berubah. Periksa lagi di antrean." A job in repair or waiting for parts changes its mechanic in this way only while that mechanic is stopped or removed. For a different reason, the front desk makes a correction. A mechanic cannot change the mechanic of a job.
- **The history of the job** shows each change of the mechanic, with the new name, the time, and the person who made it: "Mekanik yang diminta: Joko" or "Dikerjakan oleh: Joko".
- The last owner cannot be removed. For the last owner, "stop sign-in" is not available. They set a new PIN, which ends all other sign-ins. An owner whose sign-in is stopped does not count, so the shop always has one owner who can sign in.
- **Lost answers.** If the answer to a new person is lost and the owner changes the form, the app adds no second person. It says that the person is already saved with the first text ("Karyawan ini sudah tersimpan dengan data yang Anda kirim pertama kali. Periksa lagi datanya."), and gives a link to the page of that person. If the answer to a new PIN is lost, the app says that the new PIN is possibly saved, because the old one then does not work any more.
- If the sign-in of an owner ends while the server does their change, the server changes nothing.
- **First owner, or a lost owner PIN.** The operator of the hosting account makes a setup code with a command. The code works one time and stops after 24 hours. The owner types it on the page `/#/setup`, together with a name and a new PIN. For a wrong code, the page says "Kode ini salah, sudah dipakai, atau sudah kedaluwarsa (lebih dari 24 jam)." No other page has a link to this page. For an owner who has a PIN, the new PIN ends all sign-ins of that person. The code does not work for the name of a person who is not an owner. If the answer to the code is lost, the page says that the new PIN is possibly saved and gives a link to the sign-in page.

### 6.3 Customer link

- The address is `/s/<code>`. The code has 128 random bits.
- The page shows the plate number, the status and, for a waiting job, the number in front. It does not show the customer name, the problem or a mechanic.
- The link stops 24 hours after the job is closed. If the front desk opens the job again before that, the link continues, and the 24 hours start again at the next closing. When the link has stopped, the page says that the link has ended and shows no job data. An unknown code gives the same page.
- For a cancelled job, the page shows "Dibatalkan" until the link stops or the front desk returns the job. After a return, the page shows the status of the job again.
- A correction of the plate number does not change the link.
- The front desk can show the QR code again from the job.

### 6.4 TV address

- The address is `/tv/<code>`. The code has 12 characters without similar pairs such as `0` and `O`, because a person types it with a remote control.
- The page shows the plate number and the status of all open jobs, and nothing else.
- The owner can make a new TV address. The old address then stops.

### 6.5 Protection

- Each request that changes data must come from the pages of the app. The server checks the origin and the sign-in cookie. Scripts cannot read the cookie.
- Without a valid sign-in, the server refuses each request of a staff page, also a request that only reads.
- A change and a sign-out also say which person the page shows. If a different person signed in on the same browser, the server refuses the request, and the page then shows the new person.
- The database keeps only a hash of the sign-in token and of the setup code. For a wrong try, it keeps a keyed hash of the typed name and of the internet address, and not the text.
- A slow PIN hash does not fit in the CPU time of the free hosting plan. The app uses a keyed hash (HMAC-SHA-256) with a different salt for each person and a secret that is not in the database. A PIN of 6 digits has only one million values. If a person steals the database and the secret, they can find all PINs quickly. The lock protects against tries through the internet. See [the decision](../adr/0004-a-keyed-hash-for-the-pin.md).
- Search engines do not index any page. Pages with a private address send no referrer.
- Logs contain no PIN, no customer name and no private address.

## 7. Screens

| Screen   | Indonesian title  | Users             | Main content                                                                                                                                     |
| -------- | ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign-in  | Masuk             | Staff             | Name, PIN                                                                                                                                        |
| Setup    | Atur PIN pemilik  | Owner             | Setup code, name, new PIN                                                                                                                        |
| Queue    | Antrean           | Staff             | Open jobs in groups by status, with the customer name. Waiting jobs in queue order with the number in front. Front desk: jobs that can come back |
| My work  | Pekerjaan saya    | Mechanic          | The button "take next", and the jobs of this mechanic                                                                                            |
| Add      | Tambah motor      | Front desk        | Plate, name, problem, named mechanic (optional)                                                                                                  |
| Job      | Detail motor      | Staff             | Data, status buttons, job history. Front desk: change the mechanic, correct, cancel, return, QR code                                             |
| TV       | (no title)        | Waiting room      | Plate and status                                                                                                                                 |
| Customer | Status motor Anda | Customer          | Plate, status, number in front                                                                                                                   |
| Report   | Laporan harian    | Owner             | Numbers of one day, buttons for the day before and after                                                                                         |
| Search   | Cari motor        | Owner, front desk | Plate search                                                                                                                                     |
| Staff    | Karyawan          | Owner             | Staff, roles, new PIN, stop sign-in, remove, move jobs, TV address                                                                               |

Status words:

| Status            | Word on all screens  |
| ----------------- | -------------------- |
| Waiting           | Menunggu             |
| In repair         | Dikerjakan           |
| Waiting for parts | Menunggu suku cadang |
| Ready             | Siap diambil         |
| Collected         | Sudah diambil        |
| Cancelled         | Dibatalkan           |

Rules for all screens:

- A status has a word and a color. The color alone never gives the information.
- Buttons are 48 px high or more. Text contrast is 4.5 to 1 or more.
- All Indonesian text is in one file, so that a person can check it without the code.

**Queue.** The groups have the same order as the TV. The cards are small, because the shop has about 25 motorcycles a day. On a phone, the groups are below each other. A button for each status, with the number of its jobs, goes to its group. The buttons are in one row that stays at the top while the list moves. On the laptop, the groups are beside each other and need no buttons.

**Jobs that can come back.** At the bottom of the queue screen, the front desk and the owner see the list "Bisa dikembalikan". It contains the jobs that were cancelled on this day and the jobs that were collected in the last 24 hours. The job that closed last is first. Mechanics do not see this list. If it is empty, it does not show. The page of such a job has the button "Kembalikan ke antrean" for a cancelled job, or "Kembalikan ke Siap diambil" for a collected job.

**My work.** When the page opens, jobs in repair are first, then jobs that wait for parts, then ready jobs. While the page is open, no card moves, changes its height or goes away, also after an update or a change by another person. A new job comes at the end. A ready job has the button "Urungkan" until it is collected. A job that is collected or cancelled keeps its card, without buttons, until the page opens again.

**Fast taps.** After a tap that changes data or opens a question, the page ignores all taps for 1 second. A fast second tap can thus not change the next job, undo the change or answer the question. The page does the same when it opens a job, and when an update changes the buttons of a job, because a different button can then be below the finger. It also does this when a person signs in or signs out. The pause starts again when the page moves to a new card.

**TV.** The page is made for a TV of 32 inches at 1920 x 1080. Ready jobs come first, then in repair, waiting for parts, and waiting in queue order. The plate letters are 5% of the screen height or more. There is always space between a plate and its status, also for the widest plate. If all jobs do not fit, the page shows the next part after 10 seconds. Then it also shows the number of the part and of all parts, for example "1/2".

**Updates.** Staff pages and the TV ask the server for new data each 10 seconds. The customer page asks each 30 seconds. A page that is not visible does not ask. When it becomes visible again, it asks immediately.

**Connection lost.** After two failed updates, the staff pages, the TV and the customer page keep the last data. They show that the connection is lost and the time of the last update. They continue to try.

## 8. Technical design

### 8.1 Parts

- One Cloudflare Worker in TypeScript serves the pages and the API.
- One D1 database (SQLite) stores the data.
- The pages are a small Preact app. The Worker serves them as static files. Requests to static files do not count against the daily limit.
- One Cron Trigger starts the daily task. Cron Triggers use UTC.

There are two separate environments. Each one has its own database and its own secret.

- **Test** runs on the computer of the developer, with `wrangler dev` and a local D1 database. It needs no hosting account. It contains only sample data.
- **Production** runs on Cloudflare. It starts in delivery step 7.

**Links for a test on other devices.** A [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) gives the test environment a temporary public HTTPS address. It needs no account, and visitors see no warning page.

- The address changes each time the tunnel starts. It works only while the computer and the tunnel run. Start the tunnel for a test, and stop it after the test.
- The app must not contain a fixed host name. The QR code uses the address of the current page.
- The tunnel must not give access to the development tools, for example the database viewer or the manual start of the daily task.
- Quick Tunnels permit 200 requests at the same time and do not support server-sent events. The app needs neither more requests nor such events.

Rejected: ngrok on the free plan. It shows a warning page to each new visitor and stops after [20,000 requests a month](https://ngrok.com/docs/pricing-limits/free-plan-limits). Five staff devices use that number in about 11 hours. Rejected: Tailscale Funnel. Its address does not change, but the [free plan](https://tailscale.com/pricing) is only for non-commercial use.

### 8.2 Modules

| Module      | Task                                                                                                                 | Depends on            |
| ----------- | -------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Queue rules | Queue rule, number in front, permitted status changes, report day. Pure functions with no database and no clock.     | Nothing               |
| Job service | Runs each change of a job: checks the role, version and request number, then saves the job and its history together. | Queue rules, database |
| Access      | Sign-in, roles, stop sign-in, private addresses.                                                                     | Database              |
| Reports     | Daily report, search, deletion of old names.                                                                         | Queue rules, database |
| Pages       | The screens of section 7.                                                                                            | API only              |

The queue rule for "take next" also exists as one SQL statement, because two mechanics can press at the same time. A test compares the SQL statement with the pure function on random queues.

### 8.3 Data

| Table             | Main fields                                                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff`           | id, name, roles, PIN hash, PIN salt, removed time, request number (unique)                                                                                                                                                        |
| `session`         | token hash, staff id, start time, end time                                                                                                                                                                                        |
| `sign_in_failure` | key (keyed hash of the name or of the internet address), count, time of the first try, end of the lock                                                                                                                            |
| `setup_code`      | code hash, end time, used time                                                                                                                                                                                                    |
| `job`             | id (gives the queue order), plate, customer name (can be empty after deletion), problem, status, named mechanic, repair mechanic, created time, ready time, closing time, link code, version                                      |
| `job_event`       | id, job id, staff id, time, type of change, new mechanic (for a new job and a change of the mechanic), old plate and new plate (only for a correction of the plate), version of the job after the change, request number (unique) |
| `setting`         | TV code                                                                                                                                                                                                                           |

- All times are stored in UTC. Only the screens and the report use `Asia/Jakarta`.
- D1 runs the statements of one batch in one transaction. An `UPDATE` that changes no row does not cause a rollback. The job service must thus find a version conflict itself, and must not write a history row for a refused change.
- One correction can write more than one history row: one for each changed field. These rows have the same version of the job. The first row has the request number, and each next row has this number with an addition.
- Migrations are numbered SQL files. A released migration never changes.

### 8.4 Public interface

These parts can break users when they change: the customer link, the TV address, and the stored data. The API between the pages and the Worker is internal, but an old page can stay open on a phone after an update. The server tells such a page to load again.

### 8.5 Limits of the free plan (checked on 28 December 2026)

| Limit           | Value                                            | Source                                                                         |
| --------------- | ------------------------------------------------ | ------------------------------------------------------------------------------ |
| Worker requests | 100,000 a day, reset at 00:00 UTC (07:00 WIB)    | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)   |
| CPU time        | 10 ms for each request and for each Cron Trigger | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)   |
| Rows            | 5 million read and 100,000 written a day         | [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) |
| Database size   | 500 MB                                           | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)             |
| Restore         | To any minute in the last 7 days                 | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)             |

If the shop goes past the daily request limit, the Worker returns an error page until the reset. The route uses "fail closed".

## 9. Quality targets

| Target                 | Value                                                                                                                                                           | How we measure it                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Load of one busy day   | 35,000 Worker requests or fewer: 5 staff devices and 1 TV for 9 hours, and 25 customers for 4 hours each                                                        | A script that simulates the day                                                                    |
| CPU time               | 5 ms or less for 95% of requests, and never more than 10 ms                                                                                                     | A profile on the development computer for each step. Worker metrics in production before the trial |
| Speed of updates       | A change shows on another staff screen or the TV in 12 seconds or less                                                                                          | Browser test                                                                                       |
| First load             | Usable in 3 seconds or less on a cheap Android phone with slow 4G                                                                                               | Lighthouse with a fixed profile                                                                    |
| Size                   | 60 KB or less of compressed JavaScript for the staff pages, 20 KB or less for the TV and customer pages                                                         | A CI check                                                                                         |
| Data size              | 20 MB or less after one year (about 7,800 jobs)                                                                                                                 | A test with generated data                                                                         |
| Browsers for staff     | Chrome 109 and later, on Android 9 and later and on Windows 10. Chrome 138 is the last version for Android 9, and a phone without updates can have an older one | Browser test, and one test on a real Android 9 phone                                               |
| Browsers for customers | Chrome 109 and later, and Safari 16 and later                                                                                                                   | Browser test                                                                                       |

## 10. Tests

Tests use only these three seams:

1. **Queue rules**, as pure functions. Property tests make random queues and check the statements of section 5.2.
2. **The HTTP API of the Worker**, with a local D1 database and a fake clock. Most tests are here: status flow, roles, sign-in, lock, repeated requests, version conflicts, report and deletion of names.
3. **The browser**, with a small number of tests: add a job and see it on a second device, take next, lost connection, TV and customer link.

Necessary cases that are easy to miss:

- Two "take next" requests at the same time, with one job and with two jobs.
- Two owners who stop each other at the same time.
- The same "add" request two times.
- The same "return" request two times.
- The return of a cancelled job at 23:59 and at 00:00 in `Asia/Jakarta`, for each of the four statuses before the cancellation.
- The return of a job at the same moment as the owner removes its mechanic.
- A stopped staff member who sends a change from an open page.
- A job that goes to a mechanic at the same moment as the owner removes this mechanic.
- A change of the named mechanic at the same time as "take next".
- A repair that is ready at 23:59 and at 00:01 in `Asia/Jakarta`.
- A job that is ready, goes back to repair, and is ready again on the next day.
- An "undo" of ready on the next day, and a new "ready" after it: the job counts one time, on the day of the new "ready".
- An "undo" at the same time as "collected".
- Two fast taps at the same position on each button that changes a status or opens a question.
- A customer link 24 hours after the job is closed, one second before and one second after.
- A name correction, and then a check that no customer name is in the history or in the logs.

## 11. Confirmed points

The shop confirmed these points. No question is open.

| No. | Point                                                     | Answer                                                                                                                      |
| --- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | A mechanic takes one more job while a job is in repair    | Permitted, after the question "Are you sure?"                                                                               |
| 2   | The customer page after a cancellation                    | The word "Dibatalkan" for 24 hours, or until the front desk returns the job                                                 |
| 3   | Access to the daily report                                | Only the owner                                                                                                              |
| 4   | Access to the search of old jobs                          | The owner and the front desk                                                                                                |
| 5   | Oldest devices of the shop                                | A phone with Android 9, and a laptop with Windows 10 and Google Chrome                                                      |
| 6   | A mechanic made a job ready by mistake                    | The mechanic can undo it until the job is collected. The report does not count the job until it is ready again              |
| 7   | A mechanic continues a job while another job is in repair | Permitted, after the question "Are you sure?"                                                                               |
| 8   | The jobs of a mechanic whom the owner removes             | The access stops immediately. The removal is complete when each job has another mechanic or, if it waits, no named mechanic |
| 9   | The return of a cancelled job                             | The front desk can return it until the end of the same day, to its old place and its old status                             |
| 10  | The history after a correction of the plate number        | It shows the old and the new number                                                                                         |
| 11  | The list of the jobs that can come back                   | It also shows the jobs that were collected in the last 24 hours. Only the front desk and the owner see it                   |

## 12. Delivery steps

Each step ends with something that the shop can try.

| Step                 | Content                                                                                                  | Finished when                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1. First screens     | The main screens with sample data. The app saves nothing that the shop enters in them.                   | The shop can tap through all main screens on a phone.      |
| 2. The queue         | Add a job, take next, status flow, number in front. Sample staff, no sign-in.                            | A change on one phone shows on a second phone.             |
| 3. Staff             | Sign-in, staff list, stop sign-in, named mechanic, corrections, cancellation, return of a cancelled job. | Each role can do its work, and only its work.              |
| 4. TV page           | The page for the waiting room.                                                                           | The page works full screen on the laptop.                  |
| 5. Customer link     | The QR code and the private page.                                                                        | A customer phone shows the correct number in front.        |
| 6. Report and search | Daily report, search by plate, deletion of old names.                                                    | The numbers agree with a manual count of the sample day.   |
| 7. Trial in the shop | Production environment, own web address, TV device, first week with real customers.                      | The shop used the app for one week beside the paper queue. |

## 13. Risks

- **Attack on the daily limit.** The pages are on the internet. A person who sends many requests can use the daily limit, and the app then stops until 07:00 WIB. Before the trial, examine which free Cloudflare rules can limit requests before they reach the Worker.
- **First run on the real host is late.** The test environment does not apply the CPU limit of the free plan. A problem with this limit can show only in delivery step 7. Measure the CPU time in each step, and check the production environment with sample data before the shop uses it.
- **TV device.** Nobody has tested a TV stick with this page. Test full screen, start after a power cut, and return after a Wi-Fi stop before the trial.
- **Free service.** The host can change or stop its free plan. The data is in SQLite and can be exported. The queue rules do not depend on the host.
- **Place of the data.** Cloudflare does not guarantee the region. The data can be outside Indonesia.
- **Deleted names.** A deleted name stays in the restore copies for up to 7 more days.

## 14. Decisions to record as ADRs

1. One Cloudflare Worker with D1, and a local test environment with a temporary tunnel.
2. Updates by regular requests (10 and 30 seconds) and not by a permanent connection.
3. A keyed hash for the PIN, with a lock after wrong tries.
4. Two fields for the mechanic: named mechanic and repair mechanic.
5. Semantic versions. The public interface of section 8.4 decides what is a breaking change.
