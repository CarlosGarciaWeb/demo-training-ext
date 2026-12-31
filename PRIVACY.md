# Demo Training — Privacy Policy

_Last updated: December 30, 2026_

Demo Training is a Chrome extension that lets you build and play guided tooltip
tours for product demos. It is designed so that **your data stays on your own
computer**. The one exception is the optional AI writing feature, which you
have to turn on yourself and which sends data only to an AI provider you
choose, only when you ask it to — see below.

## What data the extension stores

- **Tours and steps you create** (tour names, step titles, tooltip content,
  private presenter notes, page URLs, CSS selectors of the elements you pick,
  and the pixel coordinates of any area you mark by dragging a box). This is
  stored locally in your browser using `chrome.storage.local`.
- **Your settings and a first-use date** (display choices such as
  auto-navigate or private-mode highlighting, the date you first opened the
  side panel, which only times the licence reminder, and a licence key
  if you enter one, which contains the name it was issued to). Stored in
  `chrome.storage.local` and never sent anywhere. The key is checked inside
  your browser; the extension never contacts a server to check it.
- **Temporary playback state** (which tour and step is currently playing).
  This is stored in `chrome.storage.session` and is discarded when the
  browser closes.
- **If you use AI writing:** your AI settings (which provider, its API key or
  local server address, and the model), stored in `chrome.storage.local` on this
  browser only — never synced and never included in exports — and, per tour,
  the demo context you type (who the demo is for, goal, background) and any
  per-step hints, stored with the tour.

## What the extension does NOT do

- It does **not** collect, sell, or share any personal data, and the
  developer never receives any of your data. There is no backend.
- It does **not** send your tours, browsing activity, or page content anywhere,
  except to the AI provider you choose, when you use AI writing (below).
- It does **not** use analytics, tracking, cookies, or advertising.
- It does **not** read or store page content beyond the CSS selector and
  short text label of elements you explicitly click while building a tour, or
  the coordinates of an area you explicitly drag a box around — apart from the
  page text described under AI writing, which is read only when you press ✨
  and is sent, not stored. Marking an area stores numbers, never an image — no
  screenshot is taken at any point.

## Optional AI writing

AI writing is off until you connect a provider in the side panel's AI settings
— Anthropic, OpenAI, Google Gemini, or any server address you enter, such as a
model running on your own computer. Nothing is sent before then.

Once connected, a request is sent **only when you press ✨** (to write one step,
or all steps of a tour). It goes directly from your browser to the provider or
server you chose, authenticated with your own key; it does not pass through any
server of the developer. Each request contains:

- the tour's name and, for each step, its title, description, private notes,
  page address and your hint for the AI;
- the demo context you typed for that tour;
- for steps on the page you have open: the visible text, accessibility label
  and nearby heading of the highlighted element, or the text inside a marked
  area, and the page's title and description.
- for steps on the page you have open that highlight a picture, chart or
  canvas: that image, as already shown on the page (fetched by the extension
  and reduced in size). No screenshots are taken.

If you choose **"Any chat AI — copy & paste, no key"** instead, nothing is
sent by the extension at all. Pressing ✨ puts the same request (text and
images) on your clipboard; it goes only where you paste it, under that
service's terms, and the answer you paste back stays in your browser.

What the provider does with that data is governed by your agreement with that
provider. If you demo internal or confidential pages, check that their terms
suit that content before using AI writing — or point the feature at a model
running on your own machine, in which case nothing leaves it. Disconnecting
(clearing the provider in AI settings) stops all requests.

## Why the extension requests broad host permissions

Demo Training needs access to the pages you visit (`<all_urls>`) so that you
can build and play tours on **any** website or web app you choose — it cannot
know in advance which dashboard or site you will demo. Its content scripts
draw tooltips and highlights and, only when you press ✨ for AI writing, read
the text and images of the elements you highlighted; they never modify page data.

## Call Helper (optional companion)

Call Helper is a separate, free extension that helps during live calls. If
you install it in the same Chrome, Demo Training answers its requests for
your tours' names, step titles, descriptions, private notes and page
addresses, and tells it which step is showing and which checklist boxes in
your notes you've ticked, so it can follow your tour. Call Helper can tick or
untick those boxes when it hears you cover them.
It never gets the details of which element on the page a step points at.
These messages go directly between the two extensions inside your browser;
nothing is sent to a server. Demo Training only answers Call Helper's own
extension ID.

When Call Helper is installed, Demo Training also shows Call Helper's own
page in a strip at the bottom of its side panel. That page belongs to
Call Helper and follows Call Helper's own privacy policy; Demo Training
can't see into it. You can switch the strip off in Settings.

## Buying a licence

If you buy a business licence, you do it on Gumroad's website, not in the
extension, and Gumroad's privacy policy covers what you give them there. The
developer receives your order details from Gumroad to send you your key. The
extension itself is not involved and sends nothing.

## Data export

The "Export JSON" feature copies your tours to your clipboard so you can back
them up or share them yourself. Nothing is uploaded anywhere by the extension.
An export includes each tour's demo context and AI hints along with its private
notes, so treat it as you would the notes; it never includes your AI settings
or key.

## Data deletion

Uninstalling the extension, or deleting tours from the side panel, removes
all stored data. The developer holds no copies. Data you sent to an AI provider
through AI writing is held under that provider's own retention terms.

## Limited Use

Demo Training's use of information received from Google APIs, and of any other
user data, will adhere to the Chrome Web Store User Data Policy, including the
Limited Use requirements. Data is used only for the features described here. It
is never sold, never used for advertising or to judge anyone's
creditworthiness, and never read by the developer.

## Contact

Questions about this policy: **carlos@cgdigitalpr.com**
