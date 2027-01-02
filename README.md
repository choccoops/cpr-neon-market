# Neon Market: Themed Shops for Cyberpunk RED

Full-screen, themed shop encounters for the **Cyberpunk RED - CORE** system on Foundry VTT.
Put a clerk on stage, stock the shelves by drag and drop, and let players buy, sell and buy back
with eurobucks that land in the CPR wealth ledger.

| Requirement | Version |
| --- | --- |
| Foundry VTT | V13 |
| Cyberpunk RED - CORE | 0.93 (verified against 0.93.3 source) |

On Foundry V12 with Cyberpunk RED 0.92, stay on Neon Market 1.5.0.

![Night City chrome, the default theme](docs/theme-chrome.png)
![Character layout themes](docs/themes-character.png)
![Grid layout themes](docs/themes-grid.png)

## Install

**From a manifest URL (recommended, gets automatic updates):** in Foundry's setup screen open
*Add-on Modules*, click *Install Module*, paste this manifest URL and click *Install*:

```
https://github.com/choccoops/cpr-neon-market/releases/latest/download/module.json
```

It always points to the newest release, so Foundry's *Check for Updates* picks up new versions.

**By hand:** unzip `module.zip` into your Foundry `Data/modules/cpr-neon-market/` folder, so you
end up with `Data/modules/cpr-neon-market/module.json`.

Then open your world and enable **Neon Market** in *Manage Modules*.

## Set up a shop (GM)

1. Open shop settings from any of these:
   - **Neon Market** in the menu (three dots) of an actor sheet's header, then **Store**,
   - right-click the actor in the Actors sidebar, then **Neon Market settings** and **Store**,
   - the sliders button in the Token HUD, then **Store**.
2. **Identity:** tick *Open for business*, name the shop and clerk, pick clerk art (a tall
   transparent portrait works best) and write what the clerk says.
3. **Look:** choose a theme. New shops start on **Night City chrome**, the look of
   [Neon Hub](https://github.com/choccoops/neonredlanding)'s calendar. Picking a theme also sets its layout and colors;
   change them afterwards if you like.
4. **Catalog:** drag items or item folders from the sidebar or a compendium onto a category.
   Leave *Price* blank to use the item's market price. *Stock* -1 means unlimited.
   *Browse all items* opens Cyberpunk RED's item browser, with its filters; drag its rows onto a category.
   *Copy this actor's items* turns the actor's own inventory into a category with matching stock.
5. **Audio / Trading:** music, sound effects, sell rate, buyback and shop cash.
6. Click **Preview** to see changes live while you edit, then **Save**.

Any actor can host a shop: an NPC, a container, even a player character. The shop catalog is
separate from the actor's own inventory and wallet.

## Open a shop

- **Players:** select your token, walk it next to an NPC shopkeeper and press **G**
  (change the key in *Configure Controls*; set the distance in module settings).
- **GM, Token HUD:** one button opens what the actor offers: its clinic, else its tech shop, else its
  store (each window links to the others). The sliders button opens the settings, and for stores the
  bullhorn button **shows the shop on every player's screen**. Players don't get HUD buttons; they use **G**, which only reaches NPCs (actors no player owns), or a tile or macro you set up.
- **Macro / API:**

```js
const api = game.modules.get("cpr-neon-market").api;
api.open(actorOrUuid);            // open for yourself
api.present(actorOrUuid);         // GM: open on all players' screens
api.present(actorOrUuid, [userId]); // GM: only these users
api.dismiss(actorOrUuid);         // GM: close it everywhere
api.configure(actorOrUuid);       // GM: open the editor
api.findInShops(itemOrUuid);      // which open shops sell this, and for how much
await api.getShop(actorOrUuid);   // read the shop config
```

## How trades work

Players can't write to an NPC they don't own, so every trade is sent to the active GM's client,
which checks prices and stock itself (it never trusts the player's numbers), then:

1. takes or pays eurobucks through the CPR ledger,
2. adds or removes the items (stackables like ammo merge into existing stacks),
3. updates stock, buyback list and shop cash.

If any step fails, the earlier steps are undone, so a trade never half-happens. Requests are
processed one at a time, so two players can't both buy the last item.
**A GM must be logged in for players to trade.** If the GM leaves halfway, the player is told at once.

Players can't open a closed venue, and can't trade with one whose every token on their scene is hidden,
unless you presented the shop to them or they have at least *Limited* permission on its actor. A venue
without a token on the scene still works from a tile or macro. If a price changed since the player's
window was drawn, the trade is refused and nothing is charged.

RED's own cart and character sheets write money from the player's client instead. If one of those
lands while a shop is charging the same character, the shop's change is redone on top of it.

### Clothes from fashion modules

Item flags from other modules stay with an item when it's bought, sold and bought back. With
Night City: Style Over All or Neon Hub active, garments of the same name only stack when their style
data matches, so a bloodied or recolored jacket stays its own item. Neon Style 2070's clothes use both.

### Prices, the Cyberpunk RED way

Prices follow the system's own container shop, which follows the core rulebook (p.344):

- Ammunition other than grenades and rockets is priced **per 10 rounds**. A compendium box of
  10 Basic Arrows (market 10eb) sells for 10eb. A box of 50 you set up yourself would sell for 50eb.
- Everything else is priced per piece. A listing's price is for one purchase of the item as listed,
  so a listing with amount 3 sells three at a time.
- When characters sell, they pick how many rounds or pieces to sell. The payout is
  `market price per unit x units x sell rate`, rounded down.

### Shop cash

| Mode | What happens |
| --- | --- |
| Unlimited | The shop always has cash to buy from characters. |
| Limited | Cash is tracked in the shop settings. Sales to characters refill it. |
| This actor's own eurobucks | Uses the host actor's CPR wallet and records every trade in its ledger. Available for characters and containers. |

### Cyberpunk RED container vendors

If the host actor is a CPR container, its vendor settings still apply:

- item types it isn't buying are hidden from the Sell tab;
- its per-type buy percentage is used when neither the item listing nor the shop sets a sell rate.

### Upgrades and loaded weapons

Items keep their installed upgrades when they're bought, sold or bought back. This uses the same
install tree (`flags.cprInstallTree`) the system uses when you drag items between sheets.
Loaded ammunition never comes along. A loaded weapon is unloaded before it's sold, and the
rounds go back to the seller's ammo.

## Trading between characters

Two characters, or a character and a mook, can swap items and eurobucks directly. Like shops, this needs a
GM online: the GM's client makes every change, in one go, and puts everything back if any part fails.

1. **Ask.** Any of these:
   - *Trade with…* (two arrows) on your own token's HUD. Target somebody first to ask them straight away.
   - Right-click a character in the Actors sidebar, or a player in the player list.
   - `/trade Name` in chat, or `/trade` to pick from a list. It also brings back a trade whose window you closed.
   - The key *Trade with a character* (unassigned; set it in *Configure Controls*). It asks whoever is under the pointer or targeted.
   - Neon Mobile's Tools menu.
2. **They accept,** within a minute. A character's player answers for it. If nobody who owns it is online, or it's an NPC, the GM does.
3. **Add items and eurobucks.** *Add items* lists your gear by type; tap to add. Dropping an item from your sheet works too.
4. **Both tick Ready.** Any change to either offer, even a shot fired from an offered gun, takes back both ticks.

Foundry opens a token's HUD only for its owner, so the button isn't on somebody else's token. A character can
be in one trade at a time. A player who drops out has 20 seconds to come back, and a reload picks the trade up
where it was. If the GM whose client holds the trade leaves or reloads, the trade is off.

A player who owns both characters trades with themself: one window, both sides theirs to fill and tick, and nobody to ask.

Characters go by their actor's name. Mooks go by their token's, so an NPC whose token you renamed keeps its
secret: players, the result card and ledgers show only that name, while GMs see the actor's name in the windows.
An unlinked token always goes by its own name there. If both sides have the same name, the user trading for each
is added in brackets.

### What can be traded

Weapons, ammo, armor, clothing, gear, drugs, cyberdecks, programs, cyberware, item upgrades and vehicle items.

- **A weapon** takes its upgrades and the rounds in its magazine along. Spare rounds stay, unless you add them too.
- **A cyberdeck** takes its programs and hardware along, and **loose cyberware** its options. Anything else that's installed has to be uninstalled first.
- **Everything arrives carried,** not worn or held. Programs arrive Derezzed.
- **Stacks join** only if RED would stack them and no module has marked one of them differently.
- **Mooks have no wallet** in RED, so trades with them are items only.
- **Refused, with the reason on the row:** installed cyberware, core items, housing and lifestyle, corp perks, a full borg body, what an installed piece of chrome provides (a pop-up's weapon, built-in options), decks with a Rezzed Black ICE or a Cybersuite's own quickhacks.

### For the GM

*Trades between characters* (`/trades`, or *Open trades* in the module settings) lists the open trades to watch,
approve or cancel, and the last 20 finished ones. **Undo trade**, there or on the result card, hands everything
back as it is now: rounds fired since stay fired. If something has been sold, used up or installed since, it
says so and changes nothing. A GM can start a trade between any two characters.

### Next to Item Piles

Item Piles' *Request Trade* keeps working and isn't touched. The differences:

| | Neon Market | Item Piles |
| --- | --- | --- |
| Weapons, armor, cyberware, cyberdecks, programs | Yes, with what's installed and loaded | A player can't offer them: RED gives them no amount |
| Where changes are made | On the GM's client, all or nothing | On each player's client |
| Eurobucks | In RED's ledger, naming the other side | Written without a ledger line, unless Neon At Home adds one |
| NPCs | Anybody can ask one; the GM answers | Only when the GM joins in as that NPC |
| Without a GM online | No | Yes |

### For macros and modules

```js
const { trade } = game.modules.get("cpr-neon-market").api;
await trade.request({ from, to }); // Actors, Tokens or UUIDs; whatever is left out is asked for. { id, status } or null
trade.open(id);                    // show a trade's window again; without an id, your own
trade.list();                      // open trades you're in (GM: all), as plain data
trade.desk();                      // GM: the list of trades
```

| Hook | Runs on | |
| --- | --- | --- |
| `cpr-neon-market.tradeRequested` | GMs, both sides and whoever asked | |
| `cpr-neon-market.preTrade` | The GM's client that makes the changes | Return `false` to stop the trade. Not awaited. |
| `cpr-neon-market.tradeCompleted` | GMs, both sides and whoever asked | |
| `cpr-neon-market.tradeCancelled` | GMs, both sides and whoever asked | Also has `reason`: `declined`, `timeout`, `cancelled`, `denied`, `vetoed`, `left` or `gone` |

Each gets one object: `{ id, startedBy, from, to }`. `startedBy` is a user id. `from` and `to` are
`{ actorUuid, name, userId, eurobucks, items: [{ id, name, type, quantity }] }`, with what that side **gives**.
Item ids are those on the giver.

## Ripperdoc clinics and hospitals

![A ripperdoc clinic](docs/clinic.png)

Any actor can also be a **clinic**: a ripperdoc, a street clinic or a hospital that patches
characters up and installs their cyberware, following the Core Rulebook's healing rules. An actor
can be a clinic and a shop at once; the clinic window then has a button to its store, and the
store has one back.

**Set one up (GM):** **Neon Market** in an actor sheet's header menu (or *Neon Market settings* in
the Actors sidebar's right-click menu), then **Clinic**; or the sliders button in the Token HUD. Tick *Open for patients*,
then on *Doctor and services*:

- **Facility:** Mall, Clinic or Hospital. It decides which cyberware the place can install (a clinic
  does Mall and Clinic installs, a hospital does all three, CRB p.110), and Surgery needs a clinic or hospital.
- **The doctor's checks:** STAT + Skill for First Aid, Paramedic, Surgery, Medical Tech and Cybertech
  (TECH + skill for all five). *Fill from this actor* reads them from the actor's TECH, skills and
  Medtech abilities. 0 means the doctor can't do that.
- **Services:** switch off anything this place doesn't offer.

**Players** walk up and press **G**, pick their character
as the patient, choose a procedure and book it. Every procedure shows its price and the doctor's
chance of success first. Like trades, bookings go to the GM's client (so the Shop Terminal trick
works here too), which rolls the doctor's check and applies the result.

| Procedure | Doctor's check | Price (default) | Effect |
| --- | --- | --- | --- |
| Stabilization | First Aid or Paramedic vs DV10 / 13 / 15 by wound state | 50 / 100 / 500eb | Starts natural healing. Mortally wounded patients come back to 1 HP. Resets the death save penalty. |
| Quick Fix | The injury's listed skill and DV | By DV (hospital table) | The injury's effects switch off until the world clock reaches the next day. Injuries whose Treatment is "Quick Fix" are removed for good. |
| Treatment | Paramedic or Surgery at the injury's DV, whichever has better odds | By DV | Removes the critical injury. |
| Hospital bed | None | 100eb a day | BODY in HP per day, up to max. Patient must be above 0 HP. |
| Cryotank | Medical Tech vs DV13 | 100eb a day (your call; the book has no price) | Twice BODY in HP per day. |
| Therapy | Medical Tech vs DV15 / DV17 (extreme) | 500 / 1,000eb, +100eb a night to stay | Regain 2d6 / 4d6 Humanity up to max, or kick one addiction (the GM removes it). |
| Install cyberware | Surgery vs DV13 / 15 / 17 by install level | 100 / 500 / 1,000eb | The patient brings the cyberware, uninstalled, in their inventory. CPR installs it and rolls Humanity Loss. |

A tick on *cyberware that replaced the body part* has the doctor use Cybertech at the listed DV
instead (CRB p.223). Rolls are 1d10 with CPR criticals (a 10 adds a die, a 1 subtracts one) and
must beat the DV. Each booking posts a card with the roll, the result and the fee, and HP and
Humanity changes go in the character's CPR ledgers.

**Fees** default to the rulebook's prices and are all editable; set any of them to 0 to make it free
(the free-installs case). *Options:* charge for failed procedures (on, as the book does for therapy),
failed installs destroy the cyberware (on, CRB p.226), Humanity Loss rolled or fixed, and paying fees
into the clinic actor's own eurobucks. Selling medicines and cyberware is the store's job: make the
same actor a shop too.

GM calls the module leaves to you, as the book does: whether a patient may get cyberware installed while
suffering a related critical injury, how much in-world time passes, and removing an addiction after therapy.

```js
api.openClinic(actorOrUuid);      // open a clinic for yourself
api.configureClinic(actorOrUuid); // GM: clinic settings
await api.getClinic(actorOrUuid); // read the clinic config
```

## Tech shops

![A tech shop](docs/tech.png)

Any actor can also be a **tech shop**: a Tech who repairs, upgrades, fabricates and invents for
customers, following the Maker role ability (CRB p.147) and the repair rules (p.140). An actor can be
a tech shop, a clinic and a store at once; each window links to the others, and **G** opens the
clinic first, then the tech shop, then the store.

**Set one up (GM):** **Neon Market** in an actor sheet's header menu (or *Neon Market settings* in
the Actors sidebar's right-click menu), then **Tech shop**; or the sliders button in the Token HUD. Tick *Open for customers*,
then on *Tech and services* enter the Tech's TECH + skill for each repair skill and their four Maker
ranks (*Fill from this actor* reads them), and on *Blueprints* drag in what they can build.

| Job | Tech's check | Price (default) | Effect |
| --- | --- | --- | --- |
| Repair | The item's repair skill + Field Expertise, DV by price category (9 to 29) | Labor by price category | Back to perfect: clears Neon At Home's Damaged, Destroyed and malfunction, restores armor SP and shield HP. |
| Repair a vehicle | Land/Sea/Air Vehicle Tech (Basic Tech for a bicycle, Weaponstech for powered armor) + Field Expertise, DV9/13/17 by damage | 50 / 100 / 500eb | Vehicle actor: SDP to full, plating SP, bulletproof glass, vehicle critical injuries cleared. |
| Upgrade | Repair skill + Upgrade Expertise, DV by price category | Materials (the item's category) + labor | One per item, from the book's list. Lower Humanity Loss (rolls the 1d6), +1 slot, Excellent Quality, concealable and +1 SP are applied; Simplify halves later repair times; exotic and vehicle upgrades are recorded for the GM. |
| Fabricate | Repair skill + Fabrication Expertise, DV by price category | Materials (one category lower) + labor | The item is made and handed over. |
| Install a Tech Upgrade | None by default (the Tech has done it before); optionally repair skill + Upgrade Expertise vs the upgrade's DV | Cost #1 (the item's category) + Cost #2 (the upgrade's heat) + 50% labor | The upgrade is recorded as the item's one upgrade and written into its description for the GM to apply. |
| Sell a Tech Upgrade kit | None | Cost #2 | A kit item for your crew's Tech to install. Bring it back and this Tech installs it for Cost #1 + labor. |
| Invent | Repair skill + Invention Expertise | Labor by the category the GM sets | The GM reads the pitch and sets a price category (Expensive or more), or turns it down. On a success it becomes a blueprint. Pitch an *upgrade* and the GM sets its heat and what it goes in instead; on a success it goes on sale here, for that customer only until the GM shares it. |

The skill for each item is the one Neon At Home's maintenance uses (Weaponstech for weapons,
Cybertech for cyberware, and so on), including the GM's per-item override there. A failed job costs
nothing by default: the Tech starts over, and the materials aren't used up (p.148). Labor isn't priced
in the book, so the defaults are this module's; every fee is editable and 0 makes it free.

### Invented Tech Upgrades

![Tech Upgrades for sale in a tech shop](docs/tech-upgrades.png)

Following the *Invented Tech Upgrades* DLC, a Tech can sell upgrades they've already invented, so
crews don't need their own Tech to invent them. On the editor's **Tech Upgrades** tab:

- **Roll stock** stocks a few ready-made upgrades. Each pick rolls a d10 for heat (1-3 Mild, 4-6
  Medium, 7-8 Hot, 9 Extra Hot, 10 Diablo), capped at the hottest the shop carries, then picks an
  upgrade of that heat from the module's own table of 29. **Reroll** swaps the rolled stock and keeps
  anything you added or a customer invented. Results are whispered to the GM.
- **Heat** sets Cost #2 and the DV from the DLC's thermometer: Mild 100eb (DV17), Medium 500eb (DV21),
  Hot 1,000eb (DV24), Extra Hot 5,000eb (DV29), Diablo 10,000eb (DV29). Both can be changed per upgrade.
- **Add an upgrade** for your own, or for the DLC's examples: name, heat, what it goes in, and what it
  does. Each can be sold installed, as a kit, or both.
- Labor is 50% of Cost #1 + Cost #2, as the DLC suggests, with an optional minimum.

![The Tech Upgrades editor and a stock roll](docs/tech-upgrades-config.png)

Customers find them on the shop's **Tech Upgrades** tab, choose to have one installed (and in which of
their items) or buy the kit. Kits a customer carries show up there too, to be installed for Cost #1
and labor. The module records an upgrade's effect but doesn't apply it: the GM does, as with other
recorded upgrades.

```js
// GM: restock a tech shop, e.g. from a weekly macro. replace: true swaps out earlier rolled stock.
game.modules.get("cpr-neon-market").api.rollTechUpgrades("Actor.xxxx", { count: 3, replace: true });
```

**With [Neon At Home](https://github.com/choccoops/neonathome)**, the Repair tab lists every piece of
the customer's gear it marks Damaged, Destroyed or malfunctioning (hidden damage stays hidden), and a
repair sets it working again through Neon At Home's own API. Destroyed Beyond Repair can't be fixed.
Without it, repairs cover armor and vehicles only.

**With Neon Vehicles** (or the older MMuton's Vehicle Actor Sheet), the vehicles a customer's player owns show up for
repair and upgrades, along with the damaged weapons and upgrades mounted on them. A vehicle they only have while
driving it isn't theirs, and doesn't. The Tech's Skill goes by the vehicle's kind; the older sheet has none, so there it
comes from the pilot skills on the seats. With neither module this part stays out of the way.

GM calls the module leaves to you: how long the work takes in-world (the card says), the effect of the
upgrades it only records, and what an invented item actually does (it starts as a plain item at its price).

```js
api.openTech(actorOrUuid);      // open a tech shop for yourself
api.configureTech(actorOrUuid); // GM: tech shop settings
```

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| Default sell rate | 50% | Share of market price shops pay; shops and items can override it. |
| Players can sell to shops | On | Off makes every shop buy-only. |
| GM approves every trade | Off | Player trades wait for a GM confirmation. |
| Interaction range | 4 | How close a player must be for the G key, in scene units. 0 = anywhere. |
| Chat receipts | Private | Public, GM + owners only, or none. |
| Show price categories | On | Cheap, Everyday, Costly and so on, from the core book. |
| Buying from RED's item browser | Browsing only | *Players can buy there* gives RED's own cart back. See below. |
| Trades between characters | On | Lets characters trade with each other. |
| Who may start a trade | Everyone | Everyone, trusted players and GMs, or GMs only. |
| GM approves trades between characters | Off | A trade both sides agreed to waits for a GM, unless a GM is one of the sides. |
| Trades during combat | On | Off: nobody in a running combat can trade. |
| Time to answer a trade | 60 | Seconds. |
| Trade result card | The two sides and GMs | Or everyone. |
| Scene music while shopping | 20% | Client setting: playlist volume while a shop is open. |

## Cyberpunk RED's item browser and cart

RED 0.93 added an item browser (the magnifying glass at the bottom of the Items sidebar) with a cart.
In it, players can buy **anything in the enabled compendia** at list price, with no shop, stock
or GM approval. Neon Market makes it a catalog instead: players search and filter there, then buy in a shop.

- **Find in shops:** the buy button on a row (or right-click, *Find in shops*) lists the open shops
  that sell the item, with each shop's price and stock. *Open shop* opens it on that item.
- Players see shops with a token in view on this scene, or whose actor they have at least *Limited*
  permission on. To advertise a shop anywhere, give players Limited permission on its actor. They still
  have to be in range to open it. GMs see and can open every shop.
- A listing matches when it was made from that very item, or has the same type and name.

To give players RED's cart back, set **Buying from RED's item browser** to *Players can buy there*. Each
cart charges only for its own purchases, so using both never charges twice. To hide items from
players altogether, untick compendia in RED's own *Document Browser Compendia* setting.

*Browsing only* is a table rule, not a security lock: an owner can always edit their own character.

## Cyberpunk RED data this module relies on

Verified against the v0.93.3 source. All paths are checked before use, so a system update that
renames one degrades to "no data" rather than breaking a trade. After a system update, check these first.

| Data | Where | Notes |
| --- | --- | --- |
| Wallet | `system.wealth.value`, `system.wealth.transactions` | Characters and containers only (WealthSchema). Mooks have none. |
| Ledger entry | `[CPR.ledger.increaseSentence / decreaseSentence, "reason - user"]` | Same format as `CPRActor.deltaLedgerProperty`, but awaited. |
| Price | `system.price.market` | ValuableSchema, integer. |
| Per-10 pricing | `type === "ammo"`, `system.variety` not `grenade` or `rocket` | Mirrors `CPRContainerSheet`. |
| Stack size | `system.amount` | StackableSchema: ammo, clothing, drug, gear. |
| Installed state | `system.isInstalled` (getter), `system.installedItems.list` | Installed items can't be sold on their own. |
| Upgrades | `flags.cyberpunk-red-core.cprInstallTree`, `createInstalledObjectData()`, `recursiveGetAllInstalledItems()` | Rebuilt by `CPRActor.createEmbeddedDocuments`. |
| Loaded ammo | `system.hasAmmoLoaded`, `item.unload()` | Unloaded before sale. |
| Item browser | `game.cpr.apps.CPRDocumentBrowser`, its `mode`, hook `renderCPRDocumentBrowser`, row markup `.cpr-browser-entry[data-uuid]`, actions `addToCart` and `purchaseCart` | If these change, the browser simply behaves as RED ships it. |
| Core items | `system.core` | Never listed; CPR refuses to add them to actors. |
| Vendor settings | `system.vendor.itemTypes.<type>.isPurchasing / purchasePercentage` | Container actors. |
| HP, Humanity | `system.derivedStats.hp`, `system.derivedStats.humanity` (value, max, transactions) | Clinic healing and therapy write ledger entries. |
| Wound state | `actor.getWoundState()`, `system.derivedStats.deathSave.penalty` | Stabilization resets the penalty. |
| Critical injuries | `criticalInjury` items: `system.quickFix` / `system.treatment` type and DVs, `system.location` | DVs read straight from the injury. |
| Cyberware install | `installLocation`, `isFoundational`, `type`, `installItems()`, `loseHumanityValue()` | Same calls as `CPRActor.installCyberware`, without its dialog. |
| Doctor's skills | Skill items by name; Medtech role abilities "Surgery Skill", "Medical Tech Skill" | Only for *Fill from this actor*. |
| Tech's skills | Skill items by name; Tech role abilities "Field / Upgrade / Fabrication / Invention Expertise" | Only for *Fill from this actor*. |
| Upgrades | `system.installedItems.slots`, `system.quality`, `system.concealable.concealable`, `system.bodyLocation.sp` / `headLocation.sp`, `system.humanityLoss.roll` / `static` | Changed by Maker upgrades. |
| Armor damage | `system.bodyLocation.ablation`, `headLocation.ablation`, `shieldHitPoints`, `system.externalData.currentArmorBody/Head` | Reset by repairs. |
| Neon At Home | `flags.cpr-neon-at-home.item` condition, malfunction, hidden, maint.kind; `api.setCondition()` | Repairs go through its API. |
| Vehicles | Neon Vehicles' API, or the older sheet's `flags.mmutons-cyberpunk-red-vas.positions` (glassHp, skills); HP as SDP. All in `scripts/vehicle-source.js` | Vehicle repairs. |

## Shops saved before 1.6.0

RED 0.93 moved the data that keeps an item's upgrades with it, and its world migration doesn't look
inside shops. Neon Market converts saved catalogs, buyback shelves and blueprints when it reads
them, and saves the new form with the shop's next change. You don't have to do anything. Icons
that moved to the separate *cyberpunk-red-dlc* module aren't converted; drag those items in again.

## Known limits

- Tested with static renders of the UI, not yet in a live Foundry world. Try it on a copy first.
- Item Piles and the system's own container shops are separate systems; don't run the same actor through both.
- If RED's cart or a sheet overwrites a shop's charge just after it finished, that isn't caught.
- The editors are GM-only.
- Clinics don't track beds or cryotanks in use, or in-world time; the GM runs the clock.

## License

MIT. Bundles the Tektur font (SIL Open Font License, see `fonts/Tektur-OFL.txt`).
Cyberpunk RED is a trademark of R. Talsorian Games; this is unofficial fan content.

## Updates

Every release and what changed is listed in [CHANGELOG.md](CHANGELOG.md) and on the project's
Releases page. Maintainers: see [PUBLISHING.md](PUBLISHING.md).
