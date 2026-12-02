![](https://github.com/luizrcb/foundryvtt-sdm/blob/v14/assets/wtf-compatible.webp?raw=true)

![WTF System](https://img.shields.io/badge/dynamic/json.svg?url=https://raw.githubusercontent.com/luizrcb/foundryvtt-sdm/refs/heads/v14/system.json&label=WTF%20System&query=$.version&colorB=blue&logo=gnometerminal&logoColor=white) ![FoundryVTT Verified](https://img.shields.io/badge/dynamic/json.svg?url=https://raw.githubusercontent.com/luizrcb/foundryvtt-sdm/refs/heads/v14/system.json&label=FoundryVTT%20Verified&query=$.compatibility.verified&colorB=green&logo=roll20) ![FoundryVTT Supported](https://img.shields.io/badge/FoundryVTT_Supported-13.351--14.371-green?style=flat&logo=foundryvirtualtabletop&logoColor=white)

![GitHub Release Date](https://img.shields.io/github/release-date/luizrcb/foundryvtt-sdm?color=blue) [![GitHub commits](https://img.shields.io/github/commits-since/luizrcb/foundryvtt-sdm/latest)](https://github.com/luizrcb/foundryvtt-sdm/commits) ![GitHub contributors](https://img.shields.io/github/contributors/luizrcb/foundryvtt-sdm) [![contributions welcome](https://img.shields.io/badge/contributions-welcome-brightgreen.svg?style=flat)](https://github.com/luizrcb/foundryvtt-sdm/issues)

![GitHub downloads](https://img.shields.io/github/downloads/luizrcb/foundryvtt-sdm/total?label=Downloads) ![GitHub downloads Latest](https://img.shields.io/github/downloads/luizrcb/foundryvtt-sdm/latest/total?label=Downloads%20Latest%20Release) [![Report Bugs](https://img.shields.io/badge/Report%20Bugs%20on%20GitHub-2dba4e?logo=GitHub&amp;logoColor=white)](https://github.com/luizrcb/foundryvtt-sdm/issues)

# When Time Fades for Foundry VTT

An unoffical, community-supported system for playing Ultraviolet Grasslands (UVG) and Our Golden Age (OGA) using the When Time Fades (formerly Synthetic Dream Machine) RPG rules on [Foundry VTT](http://foundryvtt.com/).

*foundryvtt-wtf* is an independent production by community contributors, and is not affiliated with [Luka Rejec](https://patreon.com/wizardthieffighter) or [WTF Studio](https://wizardthieffighter.com/). It is published under the [When Time Fades Third Party License](https://raw.githubusercontent.com/luizrcb/foundryvtt-sdm/refs/heads/v14/WTF-3RD-PARTY-LICENSE.txt).

## Credits

When Time Fades (WTF), Ultraviolet Grasslands (UVG), Our Golden Age (OGA), and the [Vastlands Guidebook (VLG)](https://www.wizardthieffighter.com/products/vlg-vastlands-guidebook) are copyright [Luka Rejec](https://patreon.com/wizardthieffighter).

The endpapers rules reference sheet (`assets/endpapers.pdf`) is © Luka Rejec, used with permission.

## Acknowledgements

This project uses names of creatures, items, traits, powers, locations, and rule sections from the [Vastlands Guidebook](https://www.wizardthieffighter.com/products/vlg-vastlands-guidebook) ([Luka Rejec](https://patreon.com/wizardthieffighter), VLG 2025)

## Installation Instructions

### Foundry v13 manifest URL

To install the lastest v13 supported version of WTF, use the following manifest URL:
##
    https://github.com/luizrcb/foundryvtt-sdm/releases/download/v0.22.2/system.json

### Latest Foundry version (v14)

The latest version of the system can be installed through the in-app System Browser by searching for any of the following: "WTF","When Time Fades", "SDM", "Synthetic Dream Machine", "UVG", "Ultraviolet Grasslands", "OGA", or "Our Golden Age".

You can also use one of the following alternative installation methods:

1. Pasting the following url into the **Install System** dialog on the Setup menu of the application.
##
    https://raw.githubusercontent.com/luizrcb/foundryvtt-sdm/v14/system.json
2. Browsing the repository's [Releases](https://github.com/luizrcb/foundryvtt-sdm/releases) page, where you can copy any system.json link for use in the Install System dialog.
3. Downloading one of the .zip archives from the Releases page and extracting it into your foundry Data folder, under `Data/systems/sdm`.

## Licenses

- **Content:** [When Time Fades Third Party License](https://raw.githubusercontent.com/luizrcb/foundryvtt-sdm/refs/heads/v14/WTF-3RD-PARTY-LICENSE.txt)
- **Source Code:** All source code files (javascript, hbs, scss, css) are licensed under the [MIT License](https://en.wikipedia.org/wiki/MIT_License).
- **Foundry VTT:** The project is created following the Foundry VTT [Limited License Agreement for module development](https://foundryvtt.com/article/license/).
- **Icons:** Icons in the `/assets/icons/` folder are courtesy of [Game-icons.net](https://game-icons.net/) and licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
- **Audio:** Audio files in the `/assets/audio/sound_effects` folder are courtesy of [Pixabay](https://pixabay.com) and licensed under [Content License - Pixabay](https://pixabay.com/service/license-summary/)
- **Fonts:** The fonts used in this project carry their own licenses.

## Add-on Modules Integration

**Item Piles** works out of the box: the system configures it (currency, loot items, prices and quantities), so the old *Item Piles: SDM* companion module is no longer needed.

The WTF system provides companion add-on modules to integrate with the following:

- **Token Action HUD**: [Token Action HUD WTF](https://github.com/luizrcb/token-action-hud-sdm)
- **Calendaria: WTF** [Calendaria: WTF](https://github.com/luizrcb/calendaria-sdm)
- **Seasons & Stars**: [Seasons & Stars: WTF](https://github.com/luizrcb/seasons-and-stars-sdm)

## System Features

### Actor Types

- Caravan
- Character
- NPC

### Item Types

- Item
  - Album of Power
  - Armor
  - Gear
  - Power
  - Ward
  - Weapon
- Trait
  - Power
  - Skill
  - Trait
- Burden

### Features

#### Core Gameplay

- Character Sheet (Edit Mode / Play Mode) for configuring attacks, power cost, and full ability values.
- Each attack type (melee, ranged, fantascience, and oldtech) can be configured with a preferred ability and skill.
- Support for mental and social attacks (and defenses) as described in the *Vastlands Guidebook* (VLG).
- Descriptive results for saving throws, reactions, morale (NPC), and targeted attack rolls.
- Characters can spend hero dice to modify rolls or regain life (players must configure their main character in the User Configuration menu). Exploding dice are supported.
- **Special roll results (magic numbers):**
  - **1** = critical failure.
  - **13** = only one ammo or other resource left.
  - **20** = critical success.
- The system will automatically disable temporary active effects based on combat round/turn durations.

#### Items & Inventory

- Fully automated character inventory slots (each burden imposes a -1 penalty to all rolls, except hero dice rolls).
- Hovering over items in the inventory displays their key information (damage, range, power cost, etc.).
- Double-clicking an inventory item will open its sheet.
- Right-click any inventory item, trait, or burden to send a card to the chat.
- Easy item transfer between actors.
- Caravan cargo drop areas are highlighted when dragging an item.
- Items can be flagged as  a **hallmark** (hallmark item leveling is not automated). The hallmark experience field supports math expressions.
- Items can be marked as **notched** or **broken**.
- Drag and drop a power into an Album of Power to add it to the Album; Referees can also extract powers from an album (copy power from the album to a new gear item).

### Caravan System

- **Caravan actor type:**
  - Real container-based drag-and-drop inventory (sacks).
  - Shows total value and slots per sack for each container.
  - Overload indicator when the caravan capacity is exceeded.

### Dice & Rolls

- Group initiative rolls (Referee button in the Token Controls menu).
- Customizable initiative rolls in NPC sheets.
- Shift+Click shortcut to skip opening custom roll dialogs.
- Ctrl+Click shortcut to make rolls in blind GM mode.
- Right-click roll results in the chat to open `Apply as Damage` and `Apply as Healing` menu options (applies to all selected tokens).

### NPCs & Referee Tools

- NPCs support experience tracking (pets, sidekicks) and can use skills and traits in rolls.
- **Referee utility functions** are available directly as buttons in the token controls left menu (no need to use macros).
- Referee and Player utility functions are exposed in the system API for automation.

### Map Editor

- Per-level vector maps, opened from a level's configuration sheet with the **Edit map** button.
- Ultraviolet, sepia, dark and black & white themes with a live preview and a baked scene image.
- Tools for routes, rivers and streams, contours, labels, nodes, badges, diamonds, clocks, regions, river labels, compasses and lakes.
- Site labels: a handwritten note in a pale pencil tone (Patrick Hand), resizable and rotatable like every other element.
- Adventure site marks: very light pencil-like triangles and squares, with optional text and a shape selector in the inspector.
- Compass roses with four editable labels (defaults follow the system language), two styles, rotation and resize.
- Lakes, seas, marshes and terrain pools as closed, editable shapes with Bézier anchors, resize and configurable shore width.
- Water bodies that overlap are painted with a single outer rim, and rivers are drawn beneath lakes so their mouths merge.
- River mouths cut a short gap in the lake/ocean shoreline, so rivers open into the water instead of stopping at the rim.
- Water styles (lake, sea, marsh, pool) use theme-specific colours; pools have no shore by default.
- Water colour variants: natural, dark wine, radioactive, lava, frozen and oil/petrol. Rivers and streams use the same variants.
- Islands are drawn inside a lake and become true holes, with their own editable anchors, shore outline and removal controls.
- Share maps as editable JSON, excluding baked images and version history. Import replaces the current level map after confirmation.
- Built-in **Demo Map**: a tall regional map with a forked river, pale uplands and contours, four settlements, dotted routes, week diamonds, a haze-clock column, and two adventure sites reached by pale side trails with 1- and 2-day notes. It uses Terrain, Water, Routes, Labels and a hidden GM Notes layer.
- **Resize scene** in the Image panel matches the scene to the map dimensions; the bake dialog warns about stretched backgrounds and defaults to resizing when proportions differ.
- Freehand or click-to-place paths, Bézier anchor editing, simplification and variable-width rivers.
- Multi-select with Shift-click or marquee, group move/delete/duplicate/rotation, grid and anchor snapping, and Alt+arrow nudging.
- Named layers with visibility and lock, an object list, and z-order controls.
- Bake to a level background or tile, with resolution/quality options. Updates overwrite one current image; **Save version** keeps numbered snapshots on purpose. Saved versions keep the editable map state and can be previewed or fully restored.
- Layers can be deleted with their elements or have those elements moved to another layer.

### Customization & UI

- Highly configurable core game values (base defenses, item and trait slots, etc.).
- **Chromatype customization:**
  - Choose a main chromatype color for UI elements.
  - Dice So Nice integration with the  "WTF Chromatype Dice” theme for Dice So Nice.
  - Separate configuration for Dice So Nice Chromatype color.

### Localization

- System localization for Brazilian Portuguese (pt-BR).

## Compendiums

This project compendiums and macros use names of creatures, items, traits, powers, locations and rule sections from the *Vastlands Guidebook*.

- The following compendiums contain equipment, traits, macros and roll tables:
  - Equipment:
    - Armors (VLG, pp. 74-77):
      - Modern and Ancient Shields
      - Light Armor
      - Medium Armor
      - Heavy Armor
      - Classic Golem Armor
    - Gears: (VLG, pp. 82-85)
      - Gadgets
      - Consumables
    - Powers (VLG, pp. 94-113 and [Powers Enumerated I](https://web.archive.org/web/20241115135542/https://www.wizardthieffighter.com/2024/powers-enumerated-i/))
    - Wards (VLG, pp. 78-79):
      - Trinkets
      - Wearable Wards
      - Portable Wards
      - Bulky Wards
    - Weapons (VLG, pp. 68-73):
      - Traditional Melee Weapons
      - Long Ago Melee Weapons
      - Ranged Weapons
      - Throwing Weapons
      - Terrible Ranged Weapons of the Long Ago
  - Traits (VLG, pp. 16-17 and pp. 114-159):
    - Path of the Wizard
    - Path of the Traveler
    - Path of the Fighter
    - Other Paths
      - Barbarian, Bluelander, Bourgeois, Golem, Greenlander, Holy Fool, Manager, Noble, Noömagus, Orangelander, Purplelander, Redlander, Scion, Servant, Skeleton, Soldier, Tourist, Trickster, Weapon (Weapon and Bearer), Yellowlander.
  - WTF Macros (Referee Macros):
    - Give (or take) cash.
    - Give (or take) hero dice.
    - Give XP.
    - Group Initiative (select all tokens and use the macro, no need to create the encounter). Initiative will be grouped by token disposition (friendly, neutral, hostile, secret).
    - Escalator Die (UVG 1ed legacy feature). The escalator die value will be added to ability, attack, weapon, power, and album of power roll results.
    - Generate Random NPCs using tables from the Vastlands Guidebook (VLG, pp. 162-163)
  - WTF Player Macros:
    - Generate Ability Scores (method described in the Vastlands Guidebook (VLG, p. 12): rolls 1d100 for every ability score and displays the results in chat).
    - Character Background Trait Generator based in the Vastlands Guidebook Background table (VLG, p. 15)
  - Rollable Tables:
    - Ability Scores: preferred method for ability score generation (VLG, pp. 12-13). Roll d100 table to generate ability scores, then assign unlabeled scores.
    - Referee Title: a fun d10 table to choose referee title and referee session power (VLG, p. 7).
    - Rollable tables for every equipment category (Light Armor, Medium Armor, etc)


<!-- This system is made possible thanks to all of its contributors!

<a href="https://github.com/luizrcb/foundryvtt-sdm/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=luizrcb/foundryvtt-sdm" />
</a> -->
