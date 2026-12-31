# Lab Results

Your blood work in one place, each marker over time and against its range.

![The Lab results page](/screenshots/lab-results/lab-results.png)

**A marker** is one thing the lab measured: HbA1c, LDL, vitamin D. Built-in markers carry a unit and an adult reference range. You can add your own. A built-in marker appears once it has a result; your own markers always appear.

**Add a report on the web.** Open **Lab results** and choose **Add lab result**. Enter the lab, collection date and optional time once. Pick a marker or type a new name. Check the unit and enter the value.

| Control | What it does |
| --- | --- |
| **Add another measurement** | Adds a row to the same report. Use the trash button to remove a row. |
| **Text result** | Enter a finding such as “Negative” instead of a number. |
| **Report ranges** | Copy Optimal, Good and Fair from this report. Leave missing ranges blank. **Clear ranges** removes them. |
| **Reference range and notes** | Record a separate reference interval and notes. When a result has no interval, **Sparky preset** or **Custom marker default** identifies the source of the displayed reference. |
| **Use previous reference** | During manual entry, copy the last reference for this marker if the units match. Check it against your report. |
| **Import data → From CSV** | On the web, download the template and choose one UTF-8 CSV or tab-separated file of up to 1 MB and 200 measurements. |
| **Column mapping** | Check the detected header and sample cells. Choose six different columns and one collection. Inspect earlier rows, choose whether to treat name-only rows as headings, and confirm the selection. Only use a suggested timestamp if it matches the collection. |
| **Check measurements** | Check the original cells, fix errors and verify units. Sparky does not convert values. |
| **Change** | Search for another marker. Check the **Built-in** and **Custom** labels when two names are alike. |
| **Remember this match** or **Forget the previous match** | Update future suggestions only when you save this report. |
| **Skip row** or **Undo skip** | Exclude a CSV row or put it back before saving. |
| **Review report** | Check included and skipped rows. Confirm repeated markers to keep both. Use **Back** to make corrections. |
| **Save** or **Save anyway** | Save the report together. If a new report matches a saved report, **Save anyway** creates another copy. Use **Retry** if the connection drops. |
| **By marker** or **By date** | See the latest result for each marker or all results from one day. Use the pencil to correct a standalone or imported result individually. |
| **By report** | Open one collection, even if you had several on the same day. **Edit report** lets you add or remove measurements. Changing the shared date or lab replaces that field on every row, including earlier corrections. |
| **Delete report** | Removes that report and all its measurements after confirmation. |

**CSV columns.** The file stays in the browser. Sparky checks names and edited measurements on your server before you save. Use `Measurement,Unit,Optimal Range,Good Range,Fair Range,actual value`. Sparky checks the first 20 nonempty rows for headers and accepts common alternatives like Marker, Units and Result. Quote names containing commas. If asked, choose the decimal format for results and range limits. It also applies to corrections. A blank or dash means no range. Enter intervals like `40–70` or limits like `<90` and `≥40`.

**Reading the bar.** The dot shows your result. Intervals can fit inside one another or be separate. Gaps are gray. No supplied intervals means no bar. Sparky displays the report’s ranges without setting them or interpreting the values.

**On mobile or with an older server**, enter one result at a time. The unit and range can start from your last result or a built-in default. Check both against your report before pressing **Save**.

**The web chart** uses the unit of the newest exact numeric result with a recorded unit in the selected history. Results with a different or missing unit stay in the list. Sparky never converts units. If a custom marker and all its results have no unit, the chart shows those numbers together. Each result uses its own range first. If it has none, the marker's range applies when the units match, including for a unitless custom marker.

### Fasting

Each result can be marked **Fasting**, **Not fasting**, or left as **Not recorded** (the default). Fasting matters for markers such as glucose and triglycerides. On a marker's page you can show only fasting or only non-fasting results, and the chart draws fasting results as filled dots and non-fasting ones as hollow dots.

When importing a report, the AI reads "Fasting: Yes/No" from the report and fills in the choice for the whole report; you can change it. A choice there applies to every result. Left as **Not recorded**, results the report marks on their own (such as "Glucose, Fasting", a leading "F" as in "F CHOLESTEROL, TOTAL", or the Fasting Glucose and Fasting Insulin markers) are saved as fasting.

**Glucose** is a marker of its own, separate from **Fasting Glucose**: a report printing just "Glucose" goes to Glucose, and its fasting flag says whether it was taken fasting. Results imported as Fasting Glucose before this change stay there; to keep all your glucose results together, merge Fasting Glucose into Glucose (see below).

## Cleaning up markers

- **Rename** a marker from its page. Renaming a built-in marker gives it your own name, which only you see; a report that prints that name is matched to it. **Use "…"** in the rename box goes back to the built-in name.
- **Move** one result to another marker (the arrows button beside it) when a single result was filed under the wrong marker. The result keeps its value, unit and range.
- **Merge** markers that are really the same test (for example "Glucose" and "Glucose, fasting"). Pick the marker to keep and the ones to fold into it, then **Preview**: it shows how many results will move, any results whose unit differs from the kept marker, and days that would end up with two results. **Merge** then moves every result to the kept marker and deletes your own markers that were merged in. A built-in marker can be merged in too; it is not deleted, it simply has no results left.
- Later imports can match a merged name to the marker you kept. When you pick a marker in the web report editor, Sparky uses your choice. Creating or renaming a marker with a remembered name makes that name stand on its own again.


## Import a report

**Import data** opens a menu: **From a report (PDF / image)** takes a PDF, a photo or a screenshot, and **From C-CDA (XML / zip)** takes a clinical document. A file may be up to 14 MB and a photo up to 6 MB. Your active AI provider reads it and returns the rows for review.

- Each row is matched to a built-in marker, one of yours, or a new one, and says which: **Built-in**, **Your marker** or **New marker**.
- Check or correct each value, and untick the rows you do not want.
- Tap a row's name to pick another marker or correct its unit and range, then press **Done**. On the web, click the name, use **Change** to pick the marker and press **Apply**, or **Cancel** to leave the row as it was. **Save** stays off while a row's form is open. A row read as "Fasting Glucose (飯前血糖)" can go to the built-in Fasting Glucose this way. The unit and range printed on the report stay; the marker's own range fills in only when the report printed none, and not once you clear the unit. A unit can be up to 40 characters.
- In a scanned report, Sparky automatically excludes later rows matched to the same marker. Unchecking the first row leaves the others excluded. If a row was matched incorrectly, choose the right marker to include it.
- A name longer than 120 characters cannot become a new marker: pick a marker for it, or add it under a shorter name.
- A unit that differs from earlier results shows a warning. If a scanned report omits the unit, it stays blank unless Sparky confirms the built-in **BUN/Creatinine Ratio** or you select it. That marker uses **ratio**. You can correct or clear the unit before saving.

Nothing is saved until you confirm, and the report file itself is not kept. A report saves in one step: if it fails, none of it is stored. If the connection drops while saving, the review locks and **Save** again sends the same report, which is stored once. Opening or scanning the report again starts a new import, so check the list before you import it twice. AI import needs a provider in **Settings → AI Service**.

A C-CDA record works the same way: the extracted labs are previewed, matched to the built-in markers and imported with their own dates and ranges.

**More actions** holds **Delete imported results**, which removes all imported reports, including measurements you added to them later. It also removes custom markers left empty by the deletion. Manual reports and standalone results are kept.

## Delete

Delete one result from a marker's history, or press **Delete marker and all results** to remove a built-in marker's whole history, or your own marker with its results.

## Privacy

Lab results belong to your account and follow the same sharing rules as check-in data. See [Family & Friends Sharing](/features/family-friends-sharing).

## Turning it off

**Settings → Features** hides the tab, the Add menu entry, the Library row and the Dashboard card. Your results stay and come back when you turn it on again.

Next step: [Reports](/features/reports) to carry on from here.
