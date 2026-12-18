# Notes for Claude

## Call Helper connection

Demo Training talks to a separate extension, Call Helper, in the sibling
folder `../callHelperExt`. Everything about how they talk is in
`shared/bridge.js`: both IDs, the messages, the snapshot this side sends, and
the actions it accepts. That file is identical in both folders and MIT
licensed (Demo Training is BUSL 1.1, Call Helper is open source).

- Changing `shared/bridge.js`: change it in both folders (copy it over).
- Changing anything it touches (`background.js`'s Call Helper section, the
  checklist rule `CHECK_LINE`, the side panel's Call Helper strip or the
  `checkTicks` it keeps): run `node ../callHelperExt/tools/check-bridge.mjs`
  and fix anything it flags before calling the work done.
- New data Call Helper might want goes in the snapshot (`bridgeState`), not
  in a new message. New things Call Helper may ask this side to do go in
  `BRIDGE.actions` and `BRIDGE_ACTIONS` in `background.js`.
- Call Helper's interface is never rebuilt here: the side panel shows Call
  Helper's own page in its bottom strip.
