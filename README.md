# WhoGetsIt

An Intune assignment playground. Sketch users, devices, groups, exclusions and filters, and see which devices get a policy or app, and why.

- No sign-in, no tenant access, no backend. It is a static web page.
- Every step of the answer links to the Microsoft Learn page it comes from.
- Where Microsoft's docs are silent, the result is labelled **Unverified** instead of guessed at quietly.
- A scenario lives entirely in its link, so you can paste one into a forum answer.

A community project, not affiliated with Microsoft. It lives at https://whogetsit.app, and https://whogetsit.app/about says who built it, how it handles data, what it does not model and its license. Free and open source under the [MIT license](LICENSE).

## Run it

```
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm test` | Engine, preset and share-link tests |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build into `dist/` |
| `npm run deploy` | Build, then publish `dist/` to Cloudflare |

## Publish it

The site is live at https://whogetsit.app.

It is hosted on Cloudflare Workers as static files only; there is no server code. `wrangler.jsonc` holds the settings: the Worker's name, the domain and the folder to upload. The first address, https://whogetsit.maksolowski.workers.dev, still works as well; set `workers_dev` to `false` there to switch it off.

```
npm run deploy
```

The first run on a machine needs `npx wrangler login` once, which opens Cloudflare's sign-in in the browser. `npx wrangler deploy --dry-run` rehearses a deploy without publishing.

`dist/` is plain static files with relative paths, so it can also be hosted anywhere else, including a GitHub Pages project site.

The site has two pages: the playground (`index.html`) and About (`about.html`, served at `/about`). About is plain HTML, so link previews and search engines read it without running a script; `src/about.ts` only adds the font, the styles and the light/dark switch. The version both pages show is the one in `package.json`.

`public/_headers` sets the response headers Cloudflare sends. Its Content-Security-Policy lets a page load only the site's own files and forbids every outgoing connection (`connect-src 'none'`) and every inline script. That is what the About page's "nothing leaves your browser" rests on, so keep it that strict: anything that needs a connection or an inline script must change the About page as well. The light/dark choice is applied before the first paint by `public/appearance.js` rather than an inline script for the same reason. Another host ignores `_headers` and needs the same headers set its own way.

`public/link-preview.png` is the picture LinkedIn, Teams and forums show for a pasted link (the `og:` tags in both pages).

## How a result is worked out

For each device, in this order:

0. **Platform.** A device on a different platform from the app or policy is not applicable.
1. **Targeting.** Which included groups reach the device. A device group reaches its member devices; a user group reaches the devices whose primary user is a member.
2. **Exclusions.** An excluded group cancels an included group of the same type (user/user or device/device). A mixed exclusion is ignored, because Intune does not evaluate user-to-device group relationships.
3. **App intent** (apps only). Conflicting intents are resolved with Microsoft's 21-row table, before any filter is looked at.
4. **Filters.** Exclude mode beats no filter, which beats include mode. Several filters in the same mode are OR'd.

The engine is in `src/engine/` and has no UI or browser code in it, so it can be reused from a CLI or another tool.

| File | Contents |
| --- | --- |
| `src/engine/rules.ts` | Every rule, its source link and its confidence |
| `src/engine/evaluate.ts` | The evaluator, the "why" trace, and what each group does to each device |
| `src/engine/filterParser.ts` | Parser and evaluator for filter rule syntax |
| `src/engine/intents.ts` | Microsoft's app intent conflict table |
| `src/presets/index.ts` | Example scenarios, which are also test fixtures |
| `src/state/share.ts` | Scenario to link and back, and the check on what a link brings in |
| `src/state/link.ts` | The short form of a link. Frozen, see "Links" below |
| `src/state/linkDictionary.ts` | The fixed word list short links are squeezed against. Frozen |
| `src/state/mutations.ts` | Every edit a person can make, as pure functions |
| `src/state/kinds.ts` | The six kinds of device, and the name a device carries until someone types one |
| `src/state/create.ts` | Adding a user, a device or a group in one step, from what a card collected |
| `src/state/history.ts` | Undo |
| `src/ui/words.ts` | Every sentence on the page: the finding, each device's status, the captions, the text summary |
| `src/ui/Sentence.tsx` | The assignment as a sentence with keys in it |
| `src/ui/People.tsx` | The shelf of users and devices, the add buttons and the row of groups under it, and the "why" of a device |
| `src/ui/AddForms.tsx` | The cards that add a user, a device or a group |
| `src/ui/GroupKey.tsx` | A group's key and the one card behind it, used in the sentence and under the shelf |
| `src/ui/devices.ts` | How a device is drawn: its shape, and what its screen shows |
| `src/ui/DevicePicture.tsx` | The drawing of a device and of the app's icon |
| `src/ui/Popover.tsx` | The card behind a key (a sheet on a phone), and what a card is built from: a name to type over, one choice out of several, tick boxes, buttons |
| `src/ui/styles.css` | All styling and both appearances |

## Links

A link holds the whole scenario after the `#`, so nothing is stored on a server and the part after `#` is never sent to one. Three kinds are read:

| Link | Meaning |
| --- | --- |
| `#example=mixed-exclusion` | An example as it ships |
| `#c=0QFvBgICAXg` | A scenario in the short form. This one is the first example with the intent set to Available |
| `#s=…` | A scenario in the long form used before 7 December 2026. Still opened, no longer written |

The short form packs the scenario into a few bytes and then stores only what differs from a fixed dictionary: the examples and common Intune words. An example with a few changes comes to 10 to 40 characters. A scenario built from nothing with your own names comes to about one character per character of those names, around 200 for three devices and two groups. The long form needed 760 to 1,300.

A link does not carry ids (they are numbered again when it opens) or the scenario's title (the page does not show it). Its last byte is a check, so a link that was cut off or mistyped is reported as unreadable instead of opening as something slightly different.

`link.ts` and `linkDictionary.ts` are frozen: a link made today has to open for as long as the site exists. Do not change the tables, the field order or the dictionary. `link.test.ts` pins five links and the dictionary's fingerprint and fails if they stop opening. To change the format, add a second one under a new key beside `c` and keep reading this one. New examples need no change; their links work and are only a little longer.

## The interface

The answer is a picture. Every device is drawn as a phone, a tablet or a laptop standing on a shelf, inside one flat black display. If it gets the app or policy, its screen is lit and shows the app's icon. If it does not, the screen stays dark. Press a key in the sentence and the screens switch on or off.

The display is the same black in light and dark mode, so green and orange are only ever seen against black. Nothing on it glows and it has no texture. A device that is on is green or orange all over (its body is the screen's colour, darker), and the status under it is in the very same colour. A device that is off is a grey outline.

The page has three parts:

1. **The finding**: a headline and one paragraph. If a device gets the app despite an exclusion, that is the headline ("Alex's iPad gets Contoso Expenses anyway."), followed by why, what to do instead and the Microsoft source. Otherwise it counts ("2 of 3 devices get Contoso Expenses.") and says who is left out and why.
2. **The assignment**, as a sentence: "Assign [Contoso Expenses] to [All users] as [Required] with [no filter], except [Personal devices]." The words in brackets are keys, and all keys have one shape. Each part of the sentence is its own line, and the first word of each line ("Assign", "to", "with", "except") hangs in the margin, so the keys stand one under the other. A group's filter is the line under the group: "with [no filter]", "if [Corporate only] matches", "unless [Kiosks] matches". On a narrow screen the first word runs in with the rest. A caption under each line says what the key holds: "An iOS/iPadOS app.", "Device group with Alex's iPad.", "Filter for devices where ownership is Corporate." The group's type is in the caption because the type decides whether an exclusion works. An exclusion that does less than it looks like has an orange lamp on its key and an orange line under its caption that says why.
3. **The display**: every device, standing on a shelf under its primary user. Under it are three buttons, "Add a user", "Add a device" and "Add a group", and then every group as a key, with a line saying whether it is included, excluded or not used and how many are in it. Tapping a device opens its card: the reasons in order, the Microsoft Learn sources, and "Change this device", two lines with keys in them ("Alex's iPad is an iPad with personal ownership. Its primary user is Alex and it is in Personal devices.").

On a wide screen the words are on the left (headline, paragraph, sentence) and the shelf is on the right, next to the headline. The devices are drawn as large as the row allows, so three devices stand large and twelve stand small. When they no longer fit at their smallest, the shelf wraps to a second row.

On a phone the order is headline, shelf, the add buttons, the groups, the open device's card, paragraph, sentence. The shelf stays pinned to the top while the rest scrolls, and a key's card opens from the bottom and stops below the shelf, so the screens stay in view while a value is changed. The pin is dropped when the shelf would take more than half the screen.

Four rules keep it clear. Later changes should keep to them:

| Rule | Meaning |
| --- | --- |
| A raised block is a key | It holds a value, and pressing it opens a card to change the value. The key stays down for as long as its card is open. Anything that only does something (Examples, Share, Include a group, Add a device) is a flat outlined button. An underlined link leaves the page |
| A lit screen gets it | Green is the expected kind of lit. A dark screen does not get it. The status under the device says the same in words |
| Orange means "this did not do what it looks like" | It appears only for the surprise, in matching places: the lamp and front edge of the excluded group's key and the "No effect" line under it (also when the exclusion works against some of the included groups and not against others); the first sentence under the headline; the device's screen and its status "Gets it anyway"; and the top edge of that device's card |
| No fields on the page | Text fields and the filter rule editor live on the card behind a key |

Other behaviour worth knowing:

- On a wide screen a shared link opens with the surprising device already explained. On a phone the card stays closed until a device is tapped, because the paragraph under the headline already says why.
- After an edit, changed devices show "was: …", and Undo and Reset appear next to Share. Undo takes back one change (also Ctrl+Z, or Cmd+Z on a Mac, outside a text field); the letters typed into one name are one change. Reset goes back to the scenario as it was opened, and Undo takes that back too. So does opening another example: Undo brings back the scenario that was there, with its changes.
- Removing a user or a device, deleting a group, or emptying a group by changing its type happens at once. A message at the bottom says what went ("Removed Sam", "Emptied Pilot users") and has an Undo button for ten seconds. The next edit takes the message away, because its Undo would then undo that edit.
- A screen reader hears every message, and what was added ("Added Priya and Priya's iPad"), from one line that is always on the page. After a removal, focus goes to the shelf.
- Under the open device the shelf is bright. Its card has a top edge in the colour of its screen and a small copy of the device beside the title.
- "Gets it" means Intune assigns it to the device. Whether it then installs is a separate matter; the footer says so.
- A device's shape follows its platform and model: Windows and macOS are laptops; iOS/iPadOS and Android are phones, or tablets when the model says so (iPad, Tab, tablet). The name decides only when a device has no model.
- An app shows as a square icon with its initials, a policy as a round tick. An uninstalled app leaves an empty dashed slot on a dark screen. A device that cannot be worked out shows a question mark.
- Motion is kept to the screens: they switch on one after another when the page loads, and switch on or off after an edit. All of it is off when the visitor asks for reduced motion.
- The page uses Intune's own words: user, primary user, included and excluded groups, intent, filter.
- Share offers the link, or a plain-text summary for a chat or an email.
- Light or dark. The page follows the device's setting until "Switch to dark" or "Switch to light" in the footer is used; the switch is remembered on the device.
- One typeface, Bricolage Grotesque, bundled so no font is fetched from a third party. It is a variable font: narrow and heavy for the headline, regular for text.

### Adding and changing things

Users, devices and groups are added the same way. A button opens a card that asks for everything first, and the thing is added when "Add" is pressed or Enter is hit in the name. Until then nothing changes, and "Cancel", Escape or a click outside throws the card away.

| Card | What it asks |
| --- | --- |
| Add a user | A name (a made-up first name is filled in), their first device as one of six drawn kinds or "No device yet", and their user groups |
| Add a device | What it is (Windows laptop, iPhone, iPad, Mac, Android phone, Android tablet), its primary user or Nobody, a name, its ownership, and its device groups |
| Add a group | A name, its type, its members, and its part in the assignment: not used, included or excluded |

Things worth keeping when this is changed:

- A new device starts as a kind the app or policy can land on. Picking another platform says, on the card, that the device will show as not applicable.
- A device is named after its user and its kind ("Priya's iPad", "PRIYA-LAPTOP", "Shared iPhone"). The name follows a new kind, a new primary user or a renamed user for as long as nobody has typed one.
- A card about something with a name starts with the name, which can be typed over where it stands. One of several is a framed set with the chosen one filled in, whether the choices are words or the six drawn kinds of device. Any number of several is a list of tick boxes; a ticked box under "Members" means in the group. A row to pick says at its end what a press does ("Include"). Anything a card does (New group, Remove this device) is a flat outlined button, the same as on the page, and the button that finishes a card has a heavier line. Nothing on a card is filled except a choice that is on.
- A group has one card, wherever its key is pressed: name, type, members, its part in the assignment, delete. An excluded group that does nothing says so on the card in the same words as the sentence.
- A group can also be made where it is needed: "New group" in "Include a group" and "Exclude a group", "New device group" in a device's groups, "New user group" on a user's card. A group to exclude starts as the type of the included group, because only that type works.
- A card opened from inside the display (a user's name, an empty place) looks like every other card, not like the display.
- A user with no device shows an empty place on the shelf. Pressing it adds a device for them.
- Enter finishes whatever card the cursor is in, and the key goes no further. (It used to go on to the button that focus returns to, and press it.)
- "Duplicate" and "Remove" are buttons on the device's card, next to "More properties".
- Two things may have the same name, as in Intune. The card that adds one says so under the name ("There is already a group called Pilot users") and still adds it.
- A click outside a card closes it and does nothing else: it does not also press what is under it. Another key and the Undo message are the exceptions. A second press on the spot that opened a card, within half a second, is ignored by the card.
- A card keeps its place while it is open. On a wide screen it leaves room below itself for a line that may appear; on a phone a card that adds something has one height, and its title and its "Add" button stay in view while the rest scrolls. Any other card on a phone does not get shorter while it is open, and when the pinned shelf above it grows (a status gets a second line), the rows in the card stay where they were under the thumb. When the card closes, its key is scrolled back into view if the shelf came to cover it.
- A card does not cover the screens where it can avoid it, because the screens are where a change is watched. On a wide screen the card of a key in the sentence stays on the sentence's side, and a card opened on the shelf's side (a user, a group in the row of groups) opens beside the shelf, level with its key, if it would otherwise cover it. A card that adds something may cover the shelf: nothing changes there until it is finished. With no room below its key, a card opens above it if it fits there whole.
- "Start from scratch" opens with Alex and ALEX-LAPTOP. Older links still open with the names they were made with.

The colours are putty and ink, like a piece of studio equipment, with two signal colours that appear only on screens and in what they explain: green `#43e184` for a screen that gets it and orange `#ff6a3a` for the one that gets it although an exclusion says no. In light, the ground is putty `#dcdbd3` and the keys and devices are the dark objects on it. In dark, the same parts are swapped: a graphite ground `#25262a` with putty keys and pale devices. All of it is a short list of variables at the top of `src/ui/styles.css`.

The structure (finding, sentence, devices) came out of two rounds of review by four role-players: an Intune admin, an IT manager, a newcomer on a phone and a product designer. Their main findings were to lead with the conclusion, write the group type in words, state each thing once, and reserve colour for the exception. The look went through several attempts after that. This one was reviewed by a brand designer, an Intune admin and a newcomer on a phone, which led to the large shelf beside the headline, the pinned shelf on phones, flat buttons for actions, "with no filter" in place of "on any device", and the footer note on what "gets it" means. How things are added was rebuilt after a first-time user could not make a group without assigning it, got devices named DEVICE-03, and found that Enter made a second user. A second first-time user then managed every task on a laptop, a phone and by keyboard, and what they tripped over (a click that closed a card and pressed something else, cards that moved under the pointer, an example that replaced their work with no way back) is covered by the points above on clicks outside a card and on a card keeping its place, and by Undo. The sentence and the cards were redrawn once more after the keys with a type printed on their front edge, and a struck-through exclusion, read as clutter: one key shape, the type in the caption, and cards built from a few plain parts. A designer and a first-time admin then went through that version on a laptop and a phone. From them come the filter's own line, the lamp on an exclusion that only half works, the hover on a key, the action word at the end of a row to pick, and the phone card that holds still while the shelf above it grows.

## Confidence labels

| Label | Meaning |
| --- | --- |
| Documented | Stated in Microsoft Learn; the step links to the page |
| Tenant-verified | Not in the docs, but confirmed in a real tenant |
| Unverified | Not in the docs; the playground's best reading |

To promote a rule after testing it, edit its entry in `src/engine/rules.ts`: set `confidence: 'tenant-verified'` and `verifiedOn: '2026-12-01'`. If the test shows the playground is wrong, fix the engine and its test first.

## Open questions to test in a tenant

These are the rules currently marked Unverified. Each one is a small experiment.

| Rule id | Question | Test |
| --- | --- | --- |
| `target.userless` | Does a user-group assignment (including All users) reach a device with no user? | Enroll a userless device. Assign a profile to All users only. Check whether it arrives. |
| `exclude.mixed-profile-user-device` | Profile to a user group, device group excluded: is the exclusion really ignored? | Assign a profile to a user group. Exclude a device group holding one of a member's devices. Check that device right away and a day later. |
| `exclude.mixed-app-device-user` | App to a device group, user group excluded: is the exclusion ignored? | Assign an app as Required to a device group. Exclude a user group holding the primary user of one device. |
| `exclude.intent-scope` | Does an excluded group under Required leave an Available assignment alone? | Required to group A, Available to group B, exclude group C under Required. Check a user in all three. |
| `intent.derived` | What wins for intent combinations that are not a row in Microsoft's table? | Recreate the combination and read the resolved intent in the install status. |
| `intent.merged-filters` | With Required and Available merged, how do the two assignments' filters combine? | Required with a non-matching include filter, Available with no filter. Does the app install or only appear in Company Portal? |
| `filter.and-or` | Is "and" evaluated before "or" without parentheses? | Filter `(A) or (B) and (C)` with a device that matches A only. Use Preview devices. |
| `filter.version` | Are OS versions compared number by number? | Filter `device.operatingSystemVersion -gt 10.0.9999` against a 10.0.22631 device. |

Assumptions that are not flagged per result:

- A device is linked to a user group through its **primary user**. The docs do not say whether the primary or the signed-in user counts.
- Microsoft's intent table is read as symmetric (it lists each pair in one order only).
- "One platform per app or policy" is labelled Documented. The docs state that you pick a platform when creating a profile, app or filter; that other platforms are then not applicable is implied there, not written as one sentence.

## Not modelled yet

- Nested groups and dynamic group rules (membership is static).
- Timing: enrollment races, dynamic group latency, check-in intervals.
- Setting-level conflicts between two policies.
- Managed app filters (`app.*`) and the `deviceManagementType` and `isRooted` properties.
- Which workloads support filters at all.
- Importing a real tenant export.

## License

MIT, see [LICENSE](LICENSE). Free, with no account, no paid tier and no ads.

## Sources

Rules were read from Microsoft Learn on 30 November 2026:

- [Troubleshoot assignment filters](https://learn.microsoft.com/en-us/intune/fundamentals/filters/troubleshoot)
- [Assignment filters overview](https://learn.microsoft.com/en-us/intune/fundamentals/filters/overview)
- [Filter properties and operators](https://learn.microsoft.com/en-us/intune/fundamentals/filters/ref-device-properties)
- [Assign device profiles](https://learn.microsoft.com/en-us/intune/device-configuration/assign-device-profile)
- [Create device profiles](https://learn.microsoft.com/en-us/intune/device-configuration/create-device-profile)
- [Include and exclude app assignments](https://learn.microsoft.com/en-us/intune/app-management/deployment/configure-assignment-scope)
- [Assign apps to groups](https://learn.microsoft.com/en-us/intune/app-management/deployment/assign-groups)

Microsoft changes these pages. When a rule changes, update `rules.ts`, the engine and the matching test together.
