# SF2e Combater user guide

SF2e Combater helps you run Starfinder 2e fights in Foundry VTT. It counts actions, suggests and runs turns, and records what the characters know about their enemies.

This guide starts with a short first turn. After that, each section covers one part of the module, so you can jump to what you need.

- [Install](#install)
- [Your first turn](#your-first-turn)
- [Open the window](#open-the-window)
- [Count actions and reactions](#count-actions-and-reactions)
- [End, delay or ready a turn](#end-delay-or-ready-a-turn)
- [Plan a turn](#plan-a-turn)
- [Pick actions in the browser](#pick-actions-in-the-browser)
- [Run and undo steps](#run-and-undo-steps)
- [Change how Auto-fill thinks](#change-how-auto-fill-thinks)
- [Use the minimal bar](#use-the-minimal-bar)
- [Answer reaction and aura prompts](#answer-reaction-and-aura-prompts)
- [Recall Knowledge and Intel](#recall-knowledge-and-intel)
- [Starfinder automation](#starfinder-automation)
- [More tools for the GM](#more-tools-for-the-gm)
- [Set it up for your table](#set-it-up-for-your-table)
- [Settings](#settings)
- [Clicks and shortcuts](#clicks-and-shortcuts)
- [Troubleshooting](#troubleshooting)

## Install

You need Foundry VTT v14 (build 14.371 or later) and the Starfinder 2e system 1.7.2 or later. You also need the [SF2e Toolkit](https://github.com/brunocalado/sf2e-toolkit) module, which holds the look shared by the SF2e modules.

1. In Foundry's setup screen, open **Add-on Modules** and click **Install Module**.
2. Paste this manifest link:

   ```
   https://github.com/brunocalado/sf2e-combater/releases/latest/download/module.json
   ```

3. Launch your world, open **Manage Modules** and enable **SF2e Combater**. Foundry asks to enable **SF2e Toolkit** with it.

Do not run it together with PF2e Combater in the same world. Both would count the same actions and pass the same turns. The GM sees a warning when both are on.

SF2e Anachronism Automation can stay on. While it is active, SF2e Combater leaves the vitality network, force fields, environmental protection and the battery button to it, and tells the GM so.

`sf2e-expend-ammo` can stay on too. While it is active, SF2e Combater spends no ammunition on Area Fire and Auto-Fire, and tells the GM so. Turn that module off if you want Combater to spend it.

## Your first turn

1. Start an encounter. The Combater window opens when a turn starts.
2. Click **Auto-fill**. A list of steps appears, for example a Stride and two Strikes.
3. Hover over a step to see its target, path or area on the map.
4. Change what you don't like. Remove a step with **✕**, or add one from **Browse**.
5. Click **Run next** to do the first step. Combater moves the token or makes the roll with the system's own rules.
6. Repeat until the plan is done, then click **End turn**.

You don't have to use the planner. If you roll from the character sheet and move the token by hand, the window still counts your actions.

## Open the window

| To open | Use |
| --- | --- |
| The Combater window | The crosshairs tool in the Token Controls, or **Alt+Shift+C** |
| What your characters know about creatures | The brain tool in the Token Controls, or **Alt+Shift+K** |

You can change both shortcuts in Foundry's **Configure Controls**.

The window also opens by itself when a turn starts. If you close it with the crosshairs tool, it stays closed until you open it again. To stop it from opening at all, turn off **Auto-open on turn start**.

**Which creature it shows.** The window follows the token you select. A GM can select any creature, and a player any creature they own. With nothing selected, it shows your own combatant, or else the creature whose turn it is.

**Planning ahead.** You can plan a creature's turn before it comes up. The steps can only run on that creature's turn.

**Out of combat.** Select a token you own and open the window to use it outside an encounter.

## Count actions and reactions

The action symbols show what the creature has left. The count goes down when:

- an action card or a roll is posted to chat
- the token moves (each move is compared with the creature's Speed)
- the creature stands up
- a step runs from a Combater plan

Slowed, Stunned and Quickened change the number of actions. A condition gained in the middle of a turn that only matters later is shown as "next turn". Stunned goes down by the actions it took when the turn begins, and a private chat line says so.

**Fixing the count.** Only the GM can do this:

- Click an action symbol to spend an action, or right-click to give one back.
- Click the reaction symbol to spend the reaction, or right-click to give it back.

**Extra action from Quickened.** It appears as a separate gold symbol. Combater knows that Haste allows only a Strike or a Stride. For any other source, the GM clicks the bolt next to it and chooses what the extra action can be used for.

**Reactions.** A reaction posted to chat is counted as used, and it comes back at the start of the creature's turn. A token with a spent reaction gets an orange badge. The list button next to the reaction symbol posts the creature's reactions to chat.

You can also show the symbols in Foundry's combat tracker with **Show actions in the combat tracker**. Players only see them for their own creatures.

## End, delay or ready a turn

These buttons need a GM connected.

**End turn** passes to the next creature. At the end of a turn, Combater offers to remove spells that were not sustained.

The **▾** menu next to it has **Delay** and **Ready**.

### Delay

Delay only works at the start of the turn, before any action is spent. Choose a creature to act after (Shift-click Delay to choose), or leave it open.

If you left it open, click **Jump in** during another creature's turn. Your turn starts when that creature's turn ends. If your next normal turn comes first, the delayed one is lost. A delaying creature can't use reactions.

### Ready

Ready costs 2 actions and ends the turn. Choose a Strike, a basic action, a skill action, or describe another action.

- A readied Strike keeps the multiple attack penalty you have at that moment.
- For a readied Stride or Step, you also choose where the token will go.
- Tell the table what your trigger is. Combater does not watch for it.

When the trigger happens, click **Use**. This spends your reaction. The readied action is lost at the start of your next turn.

A creature that is Fleeing or Confused can't Delay or Ready.

## Plan a turn

A plan is a list of steps for one turn. You can build it with Auto-fill, by hand, or with a mix of both.

### Auto-fill

Auto-fill reads the creature's sheet and the map, and builds a turn that fits the actions left.

![Obozaya's planned turn, a Stride and two Strikes, in the SF2e Combater window, with the 20-foot path drawn on the map](images/turn-plan.webp)

- **Click** to fill the empty part of the plan. Steps you added yourself stay.
- **Shift-click** to throw the plan away and build a new one.
- Use the arrows in **Plan 1 of 3** to see other good turns.
- Click the scales button, **Why this plan?**, to compare the plan with another one.
- Click the lightbulb on a step to read why it was chosen.

Suggestions come from fixed rules that run in your browser. There is no AI and nothing is sent anywhere. Treat a plan as a starting point: it can miss things that only the table knows.

For players, Auto-fill uses only what their character has learned about the enemies.

### Change a step

Click a step to open its details. Which controls you see depends on the action.

| To change | Do this |
| --- | --- |
| The order | Drag the step by its grip, before any step has run |
| The target | Target a token in Foundry, then click the crosshairs on the step. **Shift-click** goes back to the best target |
| Where a move ends | Click **Choose square**, then click the map |
| Where an area goes | Click **Place template**, then click the map. The **…** menu can cycle through recommended areas |
| The multiple attack penalty | Click the MAP label to cycle through auto, 0, -5 and -10 |
| The weapon | Open **…** and click the weapon to cycle |
| The kind of movement | Open **…** and click the shoe prints to cycle through the creature's Speeds |
| How a move is made | Open **…** and click the route: approach, shortest, safest, seek cover, flank or escape |

The **…** button also has the option to duplicate the step.

### Draw a path on the map

After clicking **Choose square**:

- **Click** a square to end the move there.
- **Shift-click** to add a corner to the path, and **Shift-right-click** to remove the last one. Click the final square to finish.
- When flying or burrowing, hold **Shift** and scroll to change the height.
- Click the step's square button again to cancel.

### Other lists in the plan

- **Sustained spells** lists the spells the creature is sustaining. Click **+** to add the Sustain action.
- **Uncounted actions** holds actions that should not use up the turn's actions.
- Commanded companions have their own small steps. Click one to change it, or right-click to go back.

If the fight changes and a step is no longer possible, the plan says so and offers to remove it or to Auto-fill again.

A plan is cleared when the creature's turn ends.

## Pick actions in the browser

Click **Browse** to open the action browser in its own window. The tabs split the actions by cost: **1 Action**, **2 Actions**, **3 Actions**, **Free** and **Reaction**.

![The action browser, with tabs by action cost and a button to add each action to the plan](images/action-browser.webp)

- Click **+** to add an action to the plan.
- Open a row to see its details, add it as an uncounted action, open its sheet, or hide it from Auto-fill.
- Star an action to keep it under **Favorites** at the top.
- Search by name, or sort by **Best** or **A–Z**.
- **Unavailable** also lists what the creature can't use now, and why.
- **Hidden** shows the actions you hid, so you can bring them back.
- The compact view shows icons only. Click to add, **Shift-click** to add as uncounted, right-click to star.

On your own turn, an action you pick runs at once if it is next in the plan and has everything it needs. If you would rather add it first and run it later, turn off **Run browser picks on your turn**.

## Run and undo steps

- **▶** on a step runs that step.
- **Run next** runs the next one.
- **Run all** runs the rest in order. It stops at a step that needs a choice or that fails.
- **Clear** removes the steps that have not run. **Undo clear** brings them back.

To undo, click **↺** on a step that has run, or **Reset** to undo all of them. Undo moves the token back, gives back the action, deletes the chat card, and restores spell slots, items, limited uses and the ammunition an attack spent where it can. If you fired the same weapon more than once, undo the newest shot first.

Undo does not take back damage or effects that were already applied to other creatures. Combater warns you when something has to be fixed by hand.

## Change how Auto-fill thinks

Click the sliders button, **Plan setup**.

### Tactic

A tactic tells Auto-fill how the creature likes to fight.

- **Characters** choose a role: Melee Striker, Ranged Striker, Spell Damage, Healer, Buffer or Debuffer.
- **NPCs** choose a role (Boss, Lieutenant, Minion, Brute, Skirmisher, Artillery, Controller, Defender or Support) and a temperament (Aggressive, Cautious, Opportunist, Berserker or Coward). Sliders allow finer changes.

**Auto** reads the role from the creature. If it finds no clear role, which is common for weapon-based characters, choose one yourself.

You can save a tactic for one token or for every token of that actor.

This window also shows what Combater learned from you. It learns from the thumbs up and thumbs down under a plan, and from how you edit Auto-fill's suggestions. You can forget one entry or all of them.

### Resource horizon

This decides how freely Auto-fill spends limited resources. Click to change it.

| Mode | Auto-fill will |
| --- | --- |
| **Conserve** | Protect spell slots, consumables and limited uses |
| **Normal** | Balance them |
| **Burst** | Spend them now |

### Turn intent

These are rules for this turn:

- **Lock target** aims at the creatures you targeted.
- **Must include** requires one action.
- **No spell slots** still allows cantrips and focus spells.
- **Stay ranged** avoids melee attacks and maneuvers.
- **End in cover** moves the creature behind cover.
- **Save an action** plans one action fewer.

The button beside each rule keeps it for later turns.

### Loadout and effect clock

**Loadout** suggests weapon or shield swaps that suit the fight. **Add swap to plan** adds the swap as a step.

The **hourglass** lists timed effects, persistent damage and ability recharges.

## Use the minimal bar

The minimal bar is a small version of the window. Click **Minimal mode** to switch to it, and the expand button to go back.

- Click a planned step to run it. Click it again to undo it.
- Right-click a step for its options.
- Right-click Auto-fill to see why the plan was chosen.

Choose what the bar shows with **Customize minimal bar** in the settings.

If you only want action counting and turn buttons, set **Combater mode** to **Tracker only**.

## Answer reaction and aura prompts

When something happens that a creature's reaction can answer, its owner gets a chat card with **Use** and **Skip**. Examples are an enemy leaving its reach, or an attack that hits it. The card stops working when the moment passes. A GM must be connected.

Some cards say **May apply**. Combater has no exact rule for that reaction, but its trigger text fits what happened. Read the reaction before you use it.

- The GM can turn prompts off, limit them to players, or remove the "may apply" ones.
- Each player can hide the cards for themselves.

GMs also get a card when a creature enters an enemy's aura, or starts or ends its turn there, and the aura calls for a save, a check or damage.

## Recall Knowledge and Intel

Intel is the record of what each character knows about each creature. It is also what a player's Auto-fill is allowed to use.

### Players: ask a question

1. Add **Recall Knowledge** to your plan, choose the creature, and run the step.
2. Choose a question: notable traits, defenses and saves, weaknesses, resistances and immunities, abilities and attacks, or senses, skills and languages.
3. Combater makes one secret roll and the GM decides the result.

After a failure, that character can't try again on that creature. The GM can reset this.

To read what you know, click the brain on the creature's row in the combat tracker, which appears once you know something about it. You can also open **Known creatures** with **Alt+Shift+K**. That list can be searched and filtered by trait.

### GMs: decide what they learn

1. When a player rolls, a window compares the roll with the skill and Lore DCs. It suggests a result, but you choose.
2. The Intel window opens with the question's category marked.
3. Click the facts the character learns, then save.

![The Recall Knowledge Intel window, where the GM ticks the facts the party learned about a Jinsul Warblooded](images/intel-window.webp)

In the Intel window you can also:

- choose who learns it: the whole party or some characters
- show exact numbers, or only **Low / Mid / High**
- add false information, for example after a critical failure
- write notes to share
- see who knows what in a table
- reset Recall Knowledge attempts

To open it at any time, click the brain on an NPC's row in the combat tracker. Or select the NPC's token and press **Alt+Shift+K**.

### Intel learned in play

When an enemy uses a Strike, a reaction or an ability in plain view, the party learns it. This is on by default. A separate setting, off by default, records weaknesses, resistances and immunities when they change damage.

## Starfinder automation

Each part can be turned off in the settings.

### Force fields

A force field takes damage before Hit Points do. It regenerates at the start of the creature's turn. Damage of a type the field can't absorb goes through it.

On a critical hit, the owner can get a reminder with the flat check DC.

### Vitality network

A mystic's network regains points at the start of the mystic's turn. The amount depends on their spell DC proficiency: 4 up to expert, 6 for master and 8 for legendary.

### Environmental protection

Combater tracks the charges in the worn armor. An armor has as many charges as its level, with a minimum of 1. Turn protection on or off from the action browser or with a macro. Turning it on spends one charge, which lasts 24 hours. When it runs out, the next charge starts by itself.

Taking the armor off turns the protection off. Armor with the Exposed trait gives none, unless it has an environmental protection upgrade. Charges do not refill on their own: use the reset macro when the characters recharge their armor.

### Battery button

The plug icon next to the money in the character's inventory recharges all of that character's batteries, loose or loaded in weapons.

### Ammunition

The system does not spend ammunition on Area Fire and Auto-Fire. When a character runs one from the plan, Combater spends it:

- **Area Fire** spends the weapon's expend, however many creatures are in the area.
- **Auto-Fire** spends 2 rounds for each creature in the area, or 1 with the Ammo Hoarder feat.
- **Primary Target**'s Strike is free with an area weapon. With an automatic weapon it also spends its own rounds.

Living creatures in the area count, allies too. The shooter of a cone or line, loot, hazards and tokens the GM has hidden do not.

Before you run it, the step shows the creatures in the area and the rounds it will cost: "3 creatures, 6 rounds". A player's count leaves out creatures they cannot see, but the attack still spends rounds on them.

If there are not enough rounds for everyone, the step says how many creatures the ammunition covers, and the GM chooses which ones roll the save. When the last rounds are needed for Auto-Fire, Primary Target's Strike is skipped.

Undo returns the ammunition. NPCs, grenades and weapons with built-in ammunition spend nothing.

An Area Fire or Auto-Fire made from the character sheet spends nothing by itself. Its chat card has a **Spend ammunition** button instead. Area Fire spends at once; Auto-Fire first asks how many creatures were in the area. The card then says how many rounds were spent and has an **Undo** button. Only whoever fired sees the buttons. If that player has left, or fired for a character they do not own, the GM sees them.

Primary Target's Strike with an area weapon should be free, but the system spends its ammunition when you roll it from the character sheet. Return it by hand.

Adjust the ammunition by hand for Death Blossom, for Run Hot, and for feats that make an area attack without spending ammunition.

### Actions with their own steps

Transfer Vitality, Iomedae's Shield, Get 'Em! (also with Lead by Example), Area Fire, Suppressing Fire and Stellar Attunement run as steps in the plan. Kill Steal is offered as a reaction prompt when an ally has hit the same target twice in a turn.

### Macros

Create a **Script** macro with one of these lines. It acts on the selected token, or on your assigned character.

```js
// Transfer Vitality from the mystic's network
game.modules.get("sf2e-combater").api.sf2e.transferVitality();

// Iomedae's Shield
game.modules.get("sf2e-combater").api.sf2e.iomedaesShield();

// Turn environmental protection on or off
game.modules.get("sf2e-combater").api.sf2e.toggleEnvironmentalProtection();

// Refill the armor's environmental protection charges
game.modules.get("sf2e-combater").api.sf2e.resetEnvironmentalProtection();
```

The [scripting API](../API.md) has more for macro and module authors. It is experimental.

## More tools for the GM

- **Encounter odds.** The dice button at the top of the combat tracker simulates 400 fights from the current Hit Points. It ignores terrain, cover, healing and most special abilities, so use it as a rough idea.
- **Player plans.** When a player plans a turn, you can see the plan and run its steps, but not change it. If that player is offline, you can plan the turn yourself.
- **Rulings.** Aid, Assisted Recovery and Retch ask you for the DC or the result when they need one.
- **Raised shields.** A setting raises the shields of characters who were using Defend when the fight starts.
- **Flanking.** A setting changes how flanking works for large creatures.
- **Report a strange plan.** The flask button under a plan saves the turn as a file. Attach it to an [issue](https://github.com/brunocalado/sf2e-combater/issues).

## Set it up for your table

| You want | Change this |
| --- | --- |
| Action counting only | Turn off the **Turn planner and executioner** and **Intel tracker** components |
| Players to plan their own turns | Turn on **Hide Auto-fill from players** |
| Help only at the end of a turn | Set **Auto-fill for players** to **Last action only** |
| A small bar for players | Set **Default Combater mode for players** to **Tracker only** |
| The GM to be the only user | Turn on **Disable SF2e Combater for players** |
| Fewer chat cards | Turn off the "may apply" prompts, or set **Reaction prompts in chat** to **Off** |
| Less work on Recall Knowledge | Set **Resolve Recall Knowledge without the GM** |

Players keep Intel and Recall Knowledge even when Combater is disabled for them. With no plan to add it to, they click the book on an enemy's row in the combat tracker. To remove both, turn off the Intel component.

## Settings

Open **Game Settings**, then **Configure Settings**, then **SF2e Combater**.

### For the whole world (GM only)

| Setting | Default | What it does |
| --- | --- | --- |
| Component: Action tracker | On | Action symbols, turn buttons and token badges |
| Component: Turn planner and executioner | On | Auto-fill, browser, plans and map previews |
| Component: Intel tracker | On | Known creatures, Recall Knowledge and learned facts |
| Default Combater mode for players | Full planner | What players get until they choose for themselves |
| Disable SF2e Combater for players | Off | Hides the window from players |
| Hide Auto-fill from players | Off | Players plan without suggestions |
| Auto-fill for players | Always | Can be limited to the last action, or the last two. Those two choices win over the setting above |
| Show check previews to players | Off | Shows check previews and uses known odds in their plans |
| Planning engine | Outcome | **Legacy** is the older way of rating plans |
| Enable spell recommendations | On | Lets Auto-fill suggest spells |
| Hide untrained skill actions | On | Hides skill actions the creature isn't trained in |
| Show unknown custom actions in alternatives | Off | Shows actions Combater found but can't rate |
| Large creature flanking rule | System default | How flanking lines are drawn |
| Raise PC shields when Defending | Off | Raises shields when combat starts |
| Reactions before a creature's first turn | On | Off: no reaction until the creature's first turn |
| Reaction prompts in chat | Players and GM | Who gets reaction cards |
| Reaction prompts: include "may apply" | On | Includes reactions matched by their trigger text |
| Aura prompts in chat | On | Tells the GM when an aura affects someone |
| Default Intel reveal style | Exact DCs | Exact numbers, or Low / Mid / High |
| False information steers player Auto-fill | On | A false fact also misleads that player's suggestions |
| Learn Intel from what the party sees | On | Records what enemies do in the open |
| Learn weaknesses, resistances and immunities when they apply | Off | Records them when they change damage |
| Recall Knowledge reveals to the whole party | Off | New facts start shared with everyone |
| Recall Knowledge questions | Six questions | Or three broad sections, as a house rule |
| Resolve Recall Knowledge without the GM | Off | Settles clear results by itself. Critical failures still go to the GM |
| Forget failed Recall Knowledge after (in-game hours) | 0 | 0 keeps failures until the GM resets them |

### Starfinder automation

| Setting | Default | What it does |
| --- | --- | --- |
| Recharge Vitality Points | On | Refills the mystic's vitality network each turn |
| Force field soaks damage | On | The field takes damage first |
| Force field regeneration | On | The field regenerates each turn |
| Force field critical reminder (per user) | On | Shows the flat check on a critical hit |
| Environmental protection: olfactory immunity | Off | Also makes a protected creature immune to olfactory effects |
| Environmental protection: Starfinder armor only | On | Only armor from a Starfinder book, or with an environmental protection upgrade, gives protection. Off: any armor does |
| Environmental protection icon | On | Shows the effect's icon on the token |
| Environmental protection: auto-renew | On | Starts the next charge when one runs out |
| Battery button (per user) | On | Shows the recharge button in the inventory |
| Spend ammunition on Area Fire and Auto-Fire | On | Area Fire spends the weapon's expend. Auto-Fire spends 2 rounds per creature in the area |

### For each user

| Setting | Default | What it does |
| --- | --- | --- |
| Auto-open on turn start | On | Opens the window when a turn starts |
| GM: auto-open only on NPC turns | Off | The GM's window stays closed on player turns |
| Player: auto-open only on my turns | Off | A player's window opens only on their own turns |
| Auto-fill at turn start | Off | Fills the plan when your turn starts |
| Combater mode | Default | Tracker only, full planner, or the GM's choice |
| Minimal mode by default | Off | Starts as the small bar |
| Customize minimal bar | | Chooses what the small bar shows |
| Remember panel position | On | Keeps the window where you left it |
| Show turn navigation | On | Shows upcoming turns, End turn and Delay |
| Run browser picks on your turn | On | Runs a picked action at once when it is ready |
| Show spent-reaction badge on tokens | On | The orange badge |
| Show actions in the combat tracker | Off | Adds action symbols to Foundry's tracker |
| Show reaction prompts to me | On | Off hides the cards in your chat |
| Show GM debug tab | Off | Shows how actions were rated |

## Clicks and shortcuts

| Input | Result |
| --- | --- |
| **Alt+Shift+C** | Open or close the window |
| **Alt+Shift+K** | Open Known creatures, or the Intel editor for an NPC token selected by the GM |
| **Shift-click** Auto-fill | Build a new plan from nothing |
| **Shift-click** a step's crosshairs | Use the best target |
| **Shift-click** the map while choosing a square | Add a corner to the path |
| **Shift-right-click** the map while choosing a square | Remove the last corner |
| **Shift+scroll** while flying or burrowing | Change the height |
| **Right-click** a control that cycles | Go back one, where its tooltip says so |
| **Click** / **right-click** an action symbol (GM) | Spend or give back an action |

## Troubleshooting

**The window doesn't open.** Check that the GM has not disabled Combater for players, and that the tracker and planner components are not both off.

**The action count is wrong.** The GM can click or right-click the symbols to correct it. This can happen when an action is described at the table and never posted to chat.

**End turn, Delay or Ready doesn't work.** A GM must be connected. Delay also needs a turn with no actions spent.

**A plan ignores a weakness I know about.** Check that your character has it in Intel. Player suggestions use only what is recorded there.

**There is no Auto-fill button.** The GM may have hidden it or limited it to the last actions of the turn.

**Auto-fill makes odd choices for a character.** Set a role in **Plan setup**, then **Tactic**.

**No reaction cards appear.** Check that a GM is connected, that the world setting is on, and that **Show reaction prompts to me** is on.

**Force fields or batteries do nothing.** Look at the settings above. If SF2e Anachronism Automation is active, it handles these instead.

**My PF2e Combater data is missing.** SF2e Combater is a separate module and does not read it. The old data is still in your world.

If you found a bug, [open an issue](https://github.com/brunocalado/sf2e-combater/issues). Say which Foundry, system and module versions you use, and what you did before it happened.
