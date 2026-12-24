# Demo Training

A Chrome extension for building and playing guided tooltip tours on any
website. Point at an element, write a step, and get a polished multi-page
walkthrough you can run live in a demo.

Built for people who demo software for a living — solutions engineers, founders,
support and onboarding teams.

## What it does

- **Pick any element** on a page and attach a tooltip to it
- **Edit on the page** — a card opens right by the step for its title, description and private notes, synced live with the side panel
- **Overview** — box every step on the current page with its number and arrows from one to the next, to plan the flow; click a step to edit, re-pick or delete it (with undo) right there on the page
- **Step colours** — tint a step's ring and tooltip as a cue for yourself ("slow down here"), visible to the audience too
- **Quick jumps** — planned shortcuts from one step to another ("Robotics → step 5") in your side panel, with a peek at the notes first and a way back
- **Write with AI (optional)** — connect your own Claude, OpenAI, Gemini or local model and it drafts each step's description and notes for the audience you describe; you review every suggestion before it's used
- **Multi-page tours** — playback navigates between pages automatically, and survives SPA route changes
- **Presenter mode** — jump to any step, edit mid-run, resume where you left off
- **Private mode** — your notes in the side panel; the audience sees only a ring around the current step, or nothing at all if you switch it off. Click the page to lock the step so moving the mouse doesn't change it
- **Practice run** — one switch that works with public or private mode: your notes show with every step (in the tooltip, or in the side panel), and Next loops over the steps you choose (one step, a range, or the whole tour) instead of finishing. Round 1 shows the notes whole; every round after hides more of the words, different ones each time, so you learn them; click a blank to peek, press Hint for one more word or Show all, and Restart loop to go back to round 1
- **Checklists in notes** — start a line with `[ ]` and it becomes a box to tick while presenting, with a count of what's done, so nothing you meant to say or ask gets missed
- **Step-to-step arrows** — in playback, moving to the next step draws an animated arrow from the last step to the new one; the one before fades back and older ones disappear (switch off in Settings)
- **Settings** — what opening a tour does (nothing, the overview, or straight into private mode), whether Play starts public or private, whether Practice run starts ticked, your own instructions for the AI (with Restore default), the playback switches, AI keys, and a name and tag for each step colour, shown in the colour picker and while presenting
- **Groups and tags** to organise tours once you have more than a handful
- **Drag-and-drop** step reordering
- **JSON export / import** for backup or sharing with teammates
- Resilient targeting: when a CSS selector won't hold, steps can match an element by its own text or value
- **Highlight an area** — drag a box instead of clicking, for an image, a chart region or part of a diagram, where there's no element worth targeting

## No backend. No tracking. No accounts.

This is the part worth checking rather than believing.

Demo Training has **no server**. There is nothing to sign up for, nothing to log
into, and no telemetry. Your tours live in `chrome.storage.local` on your own
machine. Even the licence key check (below) runs entirely offline — it
verifies a signature against a public key shipped inside the extension, so no
key, no identifier and no usage data is ever transmitted.

That claim is only worth as much as your ability to verify it, which is why the
source is here. Grep for `fetch(`, `XMLHttpRequest` and `WebSocket`: every hit
is in one file, [`sidepanel/ai.js`](sidepanel/ai.js), the optional AI writing
feature. It does nothing until you connect an AI provider with your own key (or
point it at a model on your own machine), and then it sends a request only when
you press ✨ — straight from your browser to the provider you chose, never
through anything of ours. What it sends is listed in [PRIVACY.md](PRIVACY.md).
No remote scripts are loaded — every file is local.

The one piece of network behaviour that exists at all is a "Buy a license" button
that opens a checkout page in a new tab when *you* click it. That's ordinary
navigation you initiated, it sends nothing about you, and it can't fire unless
you clicked it.

### Why it asks for the permissions it does

| Permission | Why |
|---|---|
| `<all_urls>` | You build tours on whatever sites you choose; they can't be known in advance. Content scripts only draw tooltips and highlights. It also lets the optional AI feature reach the provider you pick, including a model running on your own machine |
| `storage` | Saves your tours locally |
| `tabs` | Reads the active tab's URL to show tours matching the current page, and navigates between steps |
| `sidePanel` | The builder and presenter UI live in the side panel |
| `webNavigation` | Detects SPA route changes so the right step appears without a full page load |
| `scripting` | Injects content scripts into tabs that were already open before install |

`<all_urls>` is the broad one, and it's inherent to the job — a tour builder
that only worked on a list of pre-approved sites wouldn't be much use. See
[PRIVACY.md](PRIVACY.md).

## Install

**Chrome Web Store:** _link here once published._

**From source:**

```sh
git clone https://github.com/CarlosGarciaWeb/demo-training-ext.git
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load
unpacked**, and select the cloned folder. That's the whole process — there's no
build step, no bundler and no dependencies. It's plain JavaScript, HTML and CSS
on purpose.

## Licence

Demo Training is **source-available** under the
[Business Source License 1.1](LICENSE). In plain words:

- **Free, with every feature,** for personal use, for students, teachers,
  schools and universities, and for nonprofits and public bodies.
- **At work, free for a 30-day evaluation.** After that, a business or a person
  doing paid work with it needs a **business licence**.
- **Each version becomes open source** (GPL-3.0-or-later) three years after it
  is released. If development ever stopped, the whole tool would end up open
  source.

Nothing in the extension is locked or switched off, for anyone. The side panel
shows a reminder after 30 days until a licence key is entered, and that's all
it does. Running it from source follows the same licence.

### Business licences

One-time, lifetime, all updates:

- **1 person: $19.**
- **Team: $9.90 per person, $99 minimum.** $99 covers up to 10 people, then
  it's $9.90 for each extra person: 25 people is $247.50. One key in your
  company's name, shared by the team. It never expires, and you can add people
  later at $9.90 each, with no new minimum.
- **Need a larger quote, or have a question?** Write to
  carlos@cgdigitalpr.com.

Licences are sold through Gumroad, which handles the payment, the receipt and
any sales tax. The licence key is checked offline inside your browser, so
entering one sends nothing about you or your company anywhere.

**Business licences go on sale soon. Until then, work use is free, and the 30
days start when they do.**

### The legal part

Demo Training — build and play guided tooltip tours on any website.
Copyright (C) 2026 Carlos Garcia. Licensed under the Business Source License
1.1; the full terms, including the free-use grant and the date each version
changes to GPL-3.0-or-later, are in [LICENSE](LICENSE). Provided "as is",
without warranty of any kind.

One file is the exception: `shared/bridge.js`, the connection to Call Helper,
is under the MIT License, so the same file can ship in both extensions.

The name "Demo Training" and the icons are **not** covered by the licence.

Contact: carlos@cgdigitalpr.com

## Contributing

Issues and suggestions are welcome. If you send code, you agree that it is
licensed under the same terms as the rest of the project and that Carlos Garcia
may also include it in the business licences he sells.
