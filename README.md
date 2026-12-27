# SF2e Combater

In the middle of a Starfinder 2e fight it is easy to lose track of how many actions a creature has left and whether it already used its reaction. The GM who runs six enemies also has to pick a turn for each of them.

SF2e Combater counts the actions for you. It can also suggest a full turn, show it on the map, and run it one step at a time with undo. A third part records what each character has learned about each enemy.

![Obozaya's planned turn, a Stride and two Strikes, in the SF2e Combater window, with the 20-foot path drawn on the map](docs/images/turn-plan.webp)

[![Buy Me a Coffee](https://img.shields.io/badge/Buy_Me_a_Coffee-Donate-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/mestredigital) [![More Modules](https://img.shields.io/badge/Foundry%20VTT-More%20Modules-red?style=for-the-badge&logo=gamepad)](https://mestredigital.online/pages/projetos-en)

**[Read the user guide](docs/WIKI.md)**

## What it does

The GM can turn each of the first three parts on or off, and decides how much planning help the players get.

- The action tracker counts actions and reactions from chat cards, rolls and token movement. It has End turn, Delay and Ready, and sends a chat card when a reaction can be used.
- The turn planner builds a turn from the creature's sheet and the map. You can accept it, change it, or pick the actions yourself. Every step uses the system's own rolls.
- The Intel tracker handles Recall Knowledge and keeps what each character knows. The suggestions a player gets use only what their character has learned.
- The Starfinder automation handles force fields, the mystic's vitality network, environmental protection, battery recharging and the ammunition of Area Fire and Auto-Fire. Each has its own setting.

![The Recall Knowledge Intel window, where the GM ticks the facts the party learned about a Jinsul Warblooded](docs/images/intel-window.webp)

Suggestions come from fixed rules that run in your browser. There is no AI and no cloud service: nothing is sent anywhere.

## Installation

Install it with this manifest link:

```
https://github.com/brunocalado/sf2e-combater/releases/latest/download/module.json
```

It needs Foundry VTT v14 (build 14.371 or later) and the Starfinder 2e system 1.7.2 or later. It also needs the [SF2e Toolkit](https://github.com/brunocalado/sf2e-toolkit) module, which holds the look shared by the SF2e modules.

Do not run it with PF2e Combater in the same world. Together they count actions and pass turns twice.

## Quick start

1. Start an encounter. The window opens when a turn starts. You can also press **Alt+Shift+C** or use the crosshairs tool in the Token Controls.
2. Click **Auto-fill** for a suggested turn, or **Browse** to pick actions yourself.
3. Click **Run next** to do each step. Click **↺** on a step to undo it.
4. Click **End turn**.

To see what your characters know about creatures, press **Alt+Shift+K**.

The [user guide](docs/WIKI.md) explains each part, every setting, and what to do when something goes wrong.

## Coming from PF2e Combater

SF2e Combater is a separate module with its own id. It does not read what PF2e Combater saved, so settings, plans and Intel start empty. The old data stays in your world and is not changed.

## Feedback

If you find a bug, or Auto-fill picks a strange turn, [open an issue](https://github.com/brunocalado/sf2e-combater/issues). For a strange turn, the GM can attach the file saved by the flask button under the plan.

## For developers

- [Scripting API](API.md) for macros and other modules. It is experimental.
- [Changelog](CHANGELOG.md).
- Read-only check from the Foundry console: `await game.modules.get('sf2e-combater').api.runLiveEngineMatrix()`.

## License and credits

The module's code is licensed under the GNU General Public License version 3, the same license as the module it comes from. See [LICENSE](LICENSE). The ORC License and Paizo's Community Use Policy below cover only the Paizo material the module uses: the rules it automates and the Paizo names and terms it mentions. They do not apply to the code.

SF2e Combater is a modified fork of [PF2e Combater](https://github.com/roileaf/pf2e-combater) 3.13.0 by roileaf (GPL-3.0), made on 2026-12-22. To support the original author, use [Ko-fi](https://ko-fi.com/roileaf) or [Patreon](https://www.patreon.com/roileaf).
The Starfinder automation is based on [sf2e-anachronism-automation](https://github.com/TactiCool-HUN/sf2e-anachronism-automation), © 2025 TactiCool, under the MIT License. Its license text is in [LICENSE-sf2e-anachronism-automation.txt](LICENSE-sf2e-anachronism-automation.txt).

The module ships no fonts, art or sounds. [docs/ASSETS.md](docs/ASSETS.md) says where what you see comes from.

The game rules it automates come from the Starfinder books listed here and are used under the ORC License.

ORC Notice: This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations including [paizo.com/orclicense](https://paizo.com/orclicense), [azoralaw.com/orclicense](https://azoralaw.com/orclicense), and others. All warranties are disclaimed as set forth therein.

*Starfinder Player Core* © 2025 Paizo Inc. Authors: Jessica Catalan, Thurston Hillman, Jenny Jarzabski, Mike Kimmel, and Dustin Knight.

*Starfinder GM Core* © 2025 Paizo Inc. Authors: Jessica Catalan, Thurston Hillman, Jenny Jarzabski, Mike Kimmel, and Dustin Knight.

*Starfinder Tech Core* © 2026 Paizo Inc. Authors: James Abendroth, Alexander Augunas, Kate Baker, James Beck, Vishesh Bhartiya, Harry Bigle, Joseph Blomquist, Tineke Bolleman, Jessica Catalan, Brite Cheney, John Curtin, Alison Cybe, Kim Frandsen, Sasha Laranoa Harving, Dustin Knight, Derry Luttrell, Mahpiya, Randal Meyer, Solomon St. John, Tony Saunders, Abbey Schnell, Sam W Tennyson, Aras Yazgan.

SF2e Combater uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy ([paizo.com/licenses/communityuse](https://paizo.com/licenses/communityuse)). We are expressly prohibited from charging you to use or access this content. SF2e Combater is not published, endorsed, or specifically approved by Paizo. For more information about Paizo Inc. and Paizo products, visit [paizo.com](https://paizo.com).

To contact the author, open an issue at [github.com/brunocalado/sf2e-combater](https://github.com/brunocalado/sf2e-combater/issues).

It is built for the community-maintained PF2e and SF2e systems for Foundry VTT. Thanks to everyone who tested and gave feedback.

## 🧰 My Starfinder 2e Modules

| Module | Description |
| :--- | :--- |
| 🧑‍🚀 [**Character Builder**](https://github.com/brunocalado/sf2e-builder) | Creates a character in one window, from ancestry to equipment, and plans levels 2 to 20. |
| ⚔️ [**Combater**](https://github.com/brunocalado/sf2e-combater) | Counts actions and reactions, suggests full turns, and records what the party knows about each enemy. |
| ☢️ [**Hazarder**](https://github.com/brunocalado/sf2e-hazarder) | Runs hazards: their turns, their actions, and the checks that disable them. |
| 📜 [**Quick Rules**](https://github.com/brunocalado/sf2e-quickrules) | One search for every rule, condition, action, trait, spell and item. |
| 🚀 [**Starship Battle**](https://github.com/brunocalado/sf2e-sbattle) | Tactical starship combat, with the crew at their stations and a sensor map. |
| 🎲 [**Stellar Rolls**](https://github.com/brunocalado/sf2e-stellar-rolls) | The GM asks for a check, and everyone watches the dice land on a 3D table made from the map. |
| 🛒 [**Store**](https://github.com/brunocalado/sf2e-store) | A shop window where players search, buy and sell the official equipment. |
| 🐾 [**Summons**](https://github.com/brunocalado/sf2e-summons) | Puts summoned creatures on the map and removes them when the spell ends. |
| 🎨 [**Toolkit**](https://github.com/brunocalado/sf2e-toolkit) | The look shared by these modules. It does nothing alone; the others require it. |
| 👁️ [**Visioner**](https://github.com/brunocalado/sf2e-visioner) | Tracks who can see whom, and how much cover each target has. |
