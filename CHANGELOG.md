# Changelog

## 1.9.0

**Characters can trade with each other.** Unit-tested, with the windows checked as static pages; untested at a live table.

- **Items and eurobucks both ways in one go,** between any two characters or mooks. Both sides see both offers and tick *Ready*; any change takes back both ticks. It happens completely or not at all.
- **Things travel the RED way:** a gun with its upgrades and the rounds in its magazine, a cyberdeck with its programs, loose cyberware with its options. What can't be handed over (installed cyberware, housing, a full borg body) is listed with the reason.
- **Made for taps.** The window works at phone width without dragging anything.
- **Ways in:** *Trade with…* on your token's HUD, in the Actors sidebar and in the player list, `/trade Name`, a key you can assign, Neon Mobile's Tools menu, and the module's API.
- **For the GM:** *Trades between characters* (`/trades`, or in the module settings) lists open trades to watch, approve or cancel, and finished ones to undo. Settings for who may start one, approval, combat, the time to answer and who sees the result.
- **For other modules:** the hooks `tradeRequested`, `preTrade`, `tradeCompleted` and `tradeCancelled`.

## 1.8.3

Found running the player checks live with two clients.

- **The GM is told when an approval came too late.** Approving a trade after the player's wait had run out did nothing, and said nothing on the GM's screen.
- **Clinic and Tech rows show their second line** when another module has a Handlebars helper called `sub` (Night City Messenger does); they showed "NaN".

## 1.8.2

Checked from a player's seat: what happens when the one at the keyboard isn't the GM. Checked with unit tests; untested at a live table.

- **You get every copy you pay for.** Buying more than 20 at once of something that doesn't stack charged for all of them and delivered 20.
- **You pay the price you saw.** If the GM changes a price, a surgery or a sell rate while a player's window still shows the old one, the trade is refused with "the price changed" instead of going through at the other price.
- **The name in the character menu is who pays.** With no character assigned, or one the player no longer owns, the menu showed a name while nobody, or somebody else, was set as the buyer.
- **A GM who leaves mid-trade is noticed at once.** The player is told nothing was bought. A request the player's client has given up on is no longer carried out later, for instance when an approval is clicked after the wait ran out.
- **Closed means closed for players.** They get a message instead of a window they can't use, and an open window closes when the GM closes the shop, clinic or tech shop. A closed shop the GM presents still opens, and says it's closed.
- **Hidden shopkeepers don't trade.** When every token of a venue on the player's scene is hidden, the GM's client refuses, unless the GM presented the shop or the player has Limited permission on its actor. Venues without a token there still work from tiles and macros.
- **Buying back is refused when the shop doesn't offer it,** on the GM's side too.
- **A destroyed vehicle costs what the window says.** The price shown was for destroyed, the price charged was for its SDP alone.
- **One Quick Fix per injury.** A second one forgot which effects to bring back when the first wore off.
- **Windows keep up:** changes to an actor reach windows opened from its tokens, and the sell rate, price categories, a player's character and ownership redraw them.
- **Pressing G** without a token or character, near a shopkeeper, now says what's missing. *Show to players* no longer opens the shop on another GM's screen.

## 1.8.1

Checked against Foundry 13.351's and Cyberpunk RED 0.93.3's own code. Still untested at a live table.

- **Trades run as whoever really sent them.** The GM's client took the sender's name from the message itself, so a player who knew how could trade or book services as somebody else, or as the GM. It now uses the id Foundry's server adds, only believes a GM's answers, and only a GM can open or close a shop on other screens.
- **Names in the approval window are plain text.** A character or shop name with HTML in it was drawn as HTML on the GM's screen.

## 1.8.0

Tech shops work on vehicles made with **Neon Vehicles**, our vehicle sheet for Foundry v13. Checked with unit tests; untested at a live table.

- **Repairs and upgrades for Neon Vehicles' vehicles:** SDP, plating, bulletproof glass seat by seat, and critical injuries. SDP still gets its ledger line. Vehicles of the older vehicle sheet module work as before.
- **The right Skill for the ride.** A bicycle takes Basic Tech and powered armor Weaponstech, instead of Land Vehicle Tech.
- **Only your own vehicles.** A player with full access to a vehicle just because they're driving it can't have it repaired or upgraded as theirs, and it isn't listed.

## 1.7.0

Purchases go through shops, and RED's item browser helps you find them.

- **Shops first, by default.** Players can still search RED's item browser, but no longer buy from it. Worlds that never touched *Buying from RED's item browser* get the new default and one whisper to the GM saying where to change it. Worlds that chose either way keep their choice.
- **Find in shops.** The buy button in RED's browser now lists the open shops that sell the item, with their price and stock, and opens the shop on it. Right-click does the same, also for the GM. Players only see shops with a token in view, or whose actor they have Limited permission on, and must be in range to open one. Also as `api.findInShops(itemOrUuid)`.
- **Upgraded items keep their upgrades** when dragged into a shop or a tech shop's blueprints from a compendium or the Items sidebar. They used to be dropped.
- *Browse all items* brings back the browser you already have open, with its filters.
- **Clothes keep their looks.** With Night City: Style Over All or Neon Hub active, a bought garment only joins a stack that has the same style data, so a bloodied or recolored jacket stays its own item. All modules' item flags survive buying, selling and buying back.
- **Money written by two clients at once.** If a purchase in RED's cart, or an edit on a sheet, lands while a shop is charging the same character, the shop's change is redone on top of it instead of erasing it. If the character can no longer pay, the trade is called off.
- **Slow approvals are safe.** After the GM approves, the buyer's money is checked again, and a trade is refused if the shop was edited meanwhile. Before, the character could go into debt and the edit was lost.

## 1.6.0

Foundry V13 and Cyberpunk RED 0.93. **Needs both**; stay on 1.5.0 for Foundry V12.

- **Upgraded items trade correctly again.** RED 0.93 moved the flag that keeps an item's upgrades with it. Buying, selling and buying back an upgraded weapon, armor or cyberware uses the new place.
- **Old shops keep working.** Items saved in catalogs, buyback shelves and tech blueprints are converted when read: upgrades, book sources, core ammo icons, and the weapons and Rubber ammo that never cause a Critical Injury.
- **No more half deliveries.** If the system fails partway through creating an upgraded item, what it left on the character is removed and the buyer is refunded. A sale that has to be rolled back puts the item back with its own upgrades, not duplicates.
- **RED's own shopping cart.** RED 0.93 lets players buy anything in the enabled compendia without a shop. The new setting *Buying from RED's item browser* can limit players to browsing. It's off by default.
- **Browse all items** in the shop editor's catalog opens RED's item browser, to drag stock from.
- The sheet button is now an entry in the sheet header's menu, where V13 puts them.
- Shop windows keep their own colors when RED's *theme Foundry* option is on.
- MMuton's Vehicle Actor Sheet is no longer recommended, as it has no V13 release. Vehicles set up with it are still recognized.

## 1.5.0

Invented Tech Upgrades, after the Invented Tech Upgrades DLC.

- **Tech Upgrades for sale.** A tech shop can sell upgrades its Tech already invented. Customers have one installed (Cost #1 for the item's category, Cost #2 for the upgrade, and 50% of both as labor), or buy the materials kit for Cost #2 and have their own Tech install it. Kits brought back to the shop can be installed there for Cost #1 and labor.
- **Heat.** Each upgrade has a heat from the DLC's thermometer, Mild to Diablo, which sets its Cost #2 and DV. Both stay editable.
- **Stock generator.** Roll a few ready-made upgrades onto a shop: a d10 for heat, capped at the hottest the shop carries, then one of 29 upgrades of that heat. Reroll replaces only rolled stock. Also as `api.rollTechUpgrades(actor, { count, replace })`.
- **Installs just work** by default, as the DLC suggests; switch it off to roll the Tech's Upgrade check at the upgrade's DV.
- **Inventing upgrades.** Pitch an upgrade instead of an item: the GM sets its heat and what it goes in. On a success it goes on sale at the shop, only for the customer who paid for it until the GM shares it.
- An installed upgrade counts as the item's one upgrade and is written into the item's description.

## 1.4.0

Tech shops: repairs, upgrades, fabrication and invention.

- **Tech shops.** Any actor can be a Tech's shop, alongside a clinic and a store. Customers book jobs; the GM's client rolls the Tech's check (repair skill + Maker rank + 1d10 against the book's DV), charges labor and materials, applies the result and posts a card.
- **Repairs** at the Core Rulebook's DVs by price category, or by damage for vehicles. With Neon At Home, Damaged, Destroyed and malfunctioning gear is listed and set working again through its API; armor gets its SP and shield HP back.
- **MMuton's Vehicle Actor Sheet.** A customer's vehicles can be repaired (SDP, plating, bulletproof glass, vehicle critical injuries) and upgraded, and the damaged weapons and upgrades mounted on them repaired.
- **Upgrades** from the book's list, one per item: lower Humanity Loss on cyberware, extra slots, Excellent Quality, concealable, +1 SP and Simplify are applied; the rest are recorded for the GM.
- **Fabrication** from blueprints the GM drags in, at one price category lower in materials; **invention** pitches the GM prices, which become blueprints.
- Failed jobs cost nothing by default, as the Tech starts over. Labor fees are editable; materials follow the book.
- Store, clinic and tech shop windows link to each other. API: `openTech`, `configureTech`, `getTech`, `setTech`.
- **Less clutter.** One Neon Market button in actor sheet headers, one entry in the Actors sidebar menu and one sliders button in the Token HUD, each asking whether you want the store, clinic or tech shop settings and showing which are open. The Token HUD has a single open button too, for the actor's clinic, tech shop or store, whichever it has first. The HUD buttons are now GM-only; players use the interact key, which only reaches NPC actors (none owned by a player).
- Under the hood: clinics and tech shops share one booking runner and chat card; tests now live in the repo and run before every release.

## 1.3.0

Ripperdoc clinics and hospitals.

- **Clinics.** Any actor can be a ripperdoc clinic or hospital, alongside its shop or on its own. Patients book procedures; the GM's client rolls the doctor's check, charges the fee and applies the result, with a chat card for each.
- **Healing, per the Core Rulebook.** Stabilization by wound state, Quick Fixes and Treatments for each critical injury at the DVs on the injury (Cybertech for injuries to cyberware), hospital beds and cryotanks that heal by BODY each day, and Humanity and addiction therapy. Quick Fixes wear off when the world clock passes into the next day.
- **Cyberware installation.** Bring your own cyberware; the facility installs it if it's at or below its level (Mall, Clinic, Hospital), using CPR's own install and Humanity Loss rolls. A failed surgery can destroy the cyberware, as in the book.
- **Fees** default to the rulebook's prices, are all editable, and can be 0 for free work. They can be paid into the clinic actor's eurobucks. HP and Humanity changes are recorded in the character's CPR ledgers.
- The clinic links to the same actor's store and back; the G key opens the clinic when an actor has one. API: `openClinic`, `configureClinic`, `getClinic`, `setClinic`.

## 1.2.3

- **Fixed: browse buttons in the shop editor did nothing on Foundry v12.** Neon Market looked up v12's FilePicker and TextEditor in a way that only works in v13 (the same fix as Neon Hub 1.3.1). This also fixes dragging items into a catalog and showing item descriptions in the shop, and works with The Forge's file picker.

## 1.2.2

- Fixed: shops wouldn't open at all ("setting getter-only property state"). The shop window kept its data in a property name Foundry reserves for every window.
- Fixed: the shop editor's tabs didn't switch ("You must pass both the tab and tab group identifier"). The tab buttons used an action name Foundry handles itself.

## 1.2.1

- Fixed: "Left after paying" showed its amount in capitals ("950EB").
- Every scrolling pane in the shop has a thin scrollbar in the theme's color, instead of the browser's default (a bright white bar under the cart in some browsers).
- README screenshots show the 1.2 look, with a new one of the Night City chrome theme.

## 1.2.0

One look with Neon Hub: the market now wears the Neon Hub calendar's chrome.

- **Night City chrome theme.** Black chrome, notched panels with a neon edge, uppercase Tektur type, scanlines and a glitching shop name. It's the default for new shops; existing shops keep their theme.
- **Calendar styling everywhere.** Every theme gets Tektur labels, buttons and prices, notched buttons and cards, and `//` kickers. The data terminal stays all-monospace.
- **Shop editor and dialogs** get the calendar's title bar and black chrome forms, whatever the core UI theme.
- **Chat receipts** are calendar-style cards in the shop's main color.
- Bundles the Tektur font (SIL Open Font License).
- With reduced motion turned on, looping effects (the glitch, the terminal cursor) now stop instead of flickering.

## 1.1.0

Checked line by line against the Cyberpunk RED - CORE v0.92.4 source.

- Fixed a double charge. CPR's `deltaLedgerProperty` doesn't wait for its own update, so the old fallback could apply a trade twice. Wallet changes now write the same ledger entry the system writes (`CPR.ledger.*` sentence, `reason - player name`) and wait for it.
- Prices now follow the system's rules. Ammo, except grenades and rockets, is priced per 10 rounds, and everything else per piece. A compendium box of arrows sells for its book price. The "Rounds per ammo box" setting is gone because the item's own amount decides it.
- Selling is now counted in rounds or pieces, not boxes. Characters can sell part of a stack.
- Weapons and armor keep their installed upgrades when bought, sold or bought back, using the system's own install tree. Loaded ammunition is never included. A loaded weapon is unloaded before sale, and the rounds go back to the seller.
- Selling an upgraded item takes its upgrades with it, and undoing a failed trade puts them all back.
- Core items (such as foundational cyberware) can't be listed or sold.
- New shop cash option: use the host actor's own eurobucks. Every trade is recorded in its CPR ledger, which works with container actors and characters.
- CPR container vendors: types the vendor isn't buying are hidden from the Sell tab, and its per-type buy percentages apply when the shop has no rate of its own.
- Stat panel fixes: cyberware install location, cyberdeck slots, program size, and localized weapon quality.
- Only characters appear as buyers; mooks have no wallet in CPR.

## 1.0.0

First release, for Foundry VTT v12 and Cyberpunk RED - CORE 0.92.

- Full-screen themed shop with two layouts (Character, Grid) and eight themes.
- GM shop editor with live preview, drag-and-drop catalog, per-item price, discount, stock, price category and sell-rate overrides, and inventory import.
- Buy (cart), sell and buyback, with optional limited shop cash.
- GM-mediated trades with full rollback; eurobucks recorded in the CPR wealth ledger.
- Optional GM approval for every trade; chat receipts (public, private or off).
- Interact key (G) near a shopkeeper, Token HUD buttons, sheet header button, actor context menu, "show shop to players".
- Per-shop background music and five sound-effect slots; scene music ducks while shopping.
