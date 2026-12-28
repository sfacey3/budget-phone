# spending journal

A small Home Screen web app for a personal budget kept in a private Google Sheet.

- `app/` the web app (plain HTML, CSS and JavaScript, no trackers, no outside scripts)
- `api/` the Google Apps Script the app talks to
- `shared/engine.js` the money rules, used by both
- `tests/` run with `tests/run.sh`; all test data is invented

There is no personal data, key, web address or document ID in this repository. The app shows nothing until it is paired with a private setup code, which stays on the phone.
