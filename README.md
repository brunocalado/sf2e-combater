# SF2e Combater

In the middle of a Starfinder 2e fight it is easy to lose track of how many actions a creature has left and whether it already used its reaction. The GM who runs six enemies also has to pick a turn for each of them.

SF2e Combater counts the actions for you. It can also suggest a full turn, show it on the map, and run it one step at a time with undo. A third part records what each character has learned about each enemy.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy_Me_a_Coffee-Donate-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/mestredigital) [![More Modules](https://img.shields.io/badge/Foundry%20VTT-More%20Modules-red?style=for-the-badge&logo=gamepad)](https://mestredigital.online/pages/projetos-en)

**[Read the user guide](https://github.com/brunocalado/sf2e-combater/blob/main/docs/WIKI.md)**

## What it does

The GM can turn each of the first three parts on or off, and decides how much planning help the players get.

- **Action tracker.** Counts actions and reactions from chat cards, rolls and token movement. It has End turn, Delay and Ready, and sends a chat card when a reaction can be used.
- **Turn planner.** Builds a turn from the creature's sheet and the map. You can accept it, change it, or pick the actions yourself. Every step uses the system's own rolls.
- **Intel tracker.** Handles Recall Knowledge and keeps what each character knows. The suggestions a player gets use only what their character has learned.
- **Starfinder automation.** Handles force fields, the mystic's vitality network, environmental protection, battery recharging and the ammunition of Area Fire and Auto-Fire. Each has its own setting.

Suggestions come from fixed rules that run in your browser. There is no AI and no cloud service: nothing is sent anywhere.

## Installation

Install it from the Foundry VTT module browser, or use this manifest link:

```
https://github.com/brunocalado/sf2e-combater/releases/latest/download/module.json
```

It needs Foundry VTT v14 (build 14.371 or later) and the Starfinder 2e system 1.7.2 or later. It also needs the SF2e Toolkit module, which holds the look shared by the SF2e modules.

**Do not run it with PF2e Combater in the same world.** Together they count actions and pass turns twice.

## Quick start

1. Start an encounter. The window opens when a turn starts. You can also press **Alt+Shift+C** or use the crosshairs tool in the Token Controls.
2. Click **Auto-fill** for a suggested turn, or **Browse** to pick actions yourself.
3. Click **Run next** to do each step. Click **↺** on a step to undo it.
4. Click **End turn**.

To see what your characters know about creatures, press **Alt+Shift+K**.

The [user guide](https://github.com/brunocalado/sf2e-combater/blob/main/docs/WIKI.md) explains each part, every setting, and what to do when something goes wrong.

## Coming from PF2e Combater

SF2e Combater is a separate module with its own id. It does not read what PF2e Combater saved, so settings, plans and Intel start empty. The old data stays in your world and is not changed.

## Feedback

If you find a bug, or Auto-fill picks a strange turn, [open an issue](https://github.com/brunocalado/sf2e-combater/issues). For a strange turn, the GM can attach the file saved by the flask button under the plan.

## For developers

- [Scripting API](API.md) for macros and other modules. It is experimental.
- [Changelog](CHANGELOG.md).
- Lint and tests: `npx eslint scripts` and `node scripts/engine/self-test.js`.
- Planner quality scenarios: `npm run planner:quality`.
- Live browser tests against a disposable Foundry world: `npm run test:live`. Setup is in [tests/live/README.md](https://github.com/brunocalado/sf2e-combater/blob/main/tests/live/README.md).
- Read-only check from the Foundry console: `await game.modules.get('sf2e-combater').api.runLiveEngineMatrix()`.

## License and credits

- GPL-3.0. See [LICENSE](LICENSE).
- SF2e Combater is a modified fork of [PF2e Combater](https://github.com/roileaf/pf2e-combater) 3.13.0 by roileaf (GPL-3.0), made on 2026-12-22. To support the original author, use [Ko-fi](https://ko-fi.com/roileaf) or [Patreon](https://www.patreon.com/roileaf).
- The Starfinder automation is based on sf2e-anachronism-automation by TactiCool-HUN (MIT).
- Built for the community-maintained PF2e system for Foundry VTT.
- Thanks to everyone who tested and gave feedback.
