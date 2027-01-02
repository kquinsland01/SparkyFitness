# Lab Results

Open **Lab results** to follow a measurement over time. On the web you can also enter, import and correct an entire report.

![Lab results with Import data and Add lab result](/screenshots/lab-results/lab-results.png)

**One collection per report.** Enter the lab and date once. Add the local collection time if you had two samples on the same day. Leave an unknown time blank. On mobile or with an older server, enter one result at a time and check any prefilled unit and reference range.

**CSV columns.** Use `Measurement,Unit,Optimal Range,Good Range,Fair Range,actual value`. Quote names containing commas. Use a blank or dash for a missing range. The file stays in your browser. Your server checks names and edited results before you save.

**Reading the bar.** The dot shows the measured value. Intervals can be nested or separate. Gaps appear gray. Without supplied intervals there is no bar. Sparky displays the report’s ranges without setting them or interpreting results.

| Control | What it does |
| --- | --- |
| **Add lab result** | Choose a built-in marker or one of your own, or type a new name. Enter the value and unit. |
| **Add another measurement** | Add a row to the same report. Use the trash button to remove a draft row. |
| **Text result** | Record a finding such as “Negative”. |
| **Report ranges** | Enter Optimal, Good and Fair intervals like `40–70` or limits like `<90`. **Clear ranges** removes the current set. **Restore original ranges** brings back the first set when the unit matches. |
| **Reference range and notes** | Enter the separate reference interval. **Use previous reference** copies compatible bounds. Check them against your report. **Sparky preset** and **Custom marker default** identify fallbacks. |
| **Import data → From CSV** | Choose **Download CSV template** or select a UTF-8 CSV or tab-separated file up to 1 MB with up to 200 measurements. |
| **Column mapping** | Check the header found in the first 20 nonempty rows. Pick six distinct columns and one collection. Check earlier rows and name-only headings. Use a suggested time only if it matches your sample. |
| **Check measurements** | Check **Original cells**, units and flagged rows. The decimal format you choose also applies to corrections. Sparky never converts units. |
| **Change** | Search for the matching marker. Use the **Built-in** and **Custom** labels to tell identical names apart. |
| **Remember this match** or **Forget the previous match** | Update future suggestions for this profile when you save. |
| **Skip row** or **Undo skip** | Leave a row out or put it back. |
| **Review report** | Check included and skipped rows. Confirm repeated measurements to keep them. Use **Back** to make corrections. |
| **Save** or **Save anyway** | Save the whole report. **Save anyway** makes another copy of a matching report. **Retry** resends the same request after a lost connection. |
| **By marker** or **By date** | Open a history or a day’s results. The web chart uses the latest exact numeric result with a known unit. Different units stay in the list. Use the pencil to correct an individual result. |
| **By report** | **Edit report** adds or removes measurements. Changing the shared date or lab replaces that field on every row, including earlier corrections. **Delete report** removes the entire collection. |
| **Taken fasting?** | Choose Fasting, Not fasting or Not recorded. Filter history by fasting status. Filled dots mean fasting and hollow dots mean not fasting. Glucose and Fasting Glucose are separate markers. |
| **Rename**, **Move result** or **Merge markers** | Give a marker a personal name, correct one assignment or preview a merge. Merging redirects saved matches. Values and units stay unchanged. Incompatible report ranges clear. |
| **From a report (PDF / image)** | Your active AI provider reads the report. Check matches, fasting status and repeated markers. Exclude unwanted rows before saving. |
| **From C-CDA (XML / zip)** | Review labs from a clinical record with their own dates and reference ranges. |
| **More actions → Delete imported results** | Remove all imported reports including CSV and any later additions. Empty custom markers removed by this action lose their saved matches. Manual reports and standalone results stay. |
| **Settings → Features** | Hide Lab results without deleting your history. [Family & Friends Sharing](/features/family-friends-sharing) explains who can access it. |
