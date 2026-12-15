# Antipatterns

| Mistake | What happens | Instead |
|---|---|---|
| "Look into the login issue." | No end state; it explores and returns a tour. | State the outcome and the symptom verbatim. |
| No file paths | It searches, uses quota, may edit the wrong copy. | List the exact paths that matter. |
| Two goals in one prompt | It half-finishes both. | One task per run; chain with `--resume-last`. |
| Asking it to "run the tests" in `--write` mode | Commands are blocked; it reports the block instead of the work. | Ask for the command you should run, or use `--full-access` deliberately. |
| Pasting Claude's conclusion when you want a second opinion | It anchors on the conclusion and agrees. | Give evidence and intent only. |
| "Make sure it works" | It claims success without a check. | Name the concrete check in `<done>`. |
| Huge pasted logs | The signal drowns. | Paste the first error and ~20 lines around it. |
| Hidden constraints ("obviously don't touch the API") | It changes the API. | Write every must-not-change rule down. |
| Resending the whole task on a follow-up | It redoes finished work. | Send only the delta on the resumed thread. |
