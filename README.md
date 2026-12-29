# Ancestor and Descendant Maps with Arrows

Two custom modules for [webtrees](https://webtrees.net) 2.2. They show the places of your ancestors or descendants on a map, with curved arrows leading away from the main person and the generation written on each arrow.

**Ancestor map:** arrows from child to parent

![Map with four generations of ancestors](docs/ancestors.jpg)

**Descendant map:** arrows from parent to child

![Map with three generations of descendants](docs/descendants.jpg)

*All people in the pictures are invented. Map data © OpenStreetMap contributors.*

## What they do

- **Arrows with the generation.** Ancestors: 1 = parents, 2 = grandparents. Descendants: 1 = children, 2 = grandchildren.
- **Grouping by zoom level.** Nearby places are combined and their arrows bundled. The further you zoom in, the more single places and arrows appear.
- **Anyone on the map with further ancestors or descendants can become the main person.** The map then starts from them. A path at the top and the back button of the browser take you back.
- **One line at a time.** Click a person in the list to highlight the line from the main person to them.
- **A slider for the number of generations.**
- **Missing birthplaces.** If there is no birthplace, the map can use the place of marriage, death or another event instead. A checkbox turns this off.
- **Descendant map:** buttons with the parents of the main person take you up one generation, and the map grows. Children of the same parent who were born in the same place share one arrow.

| Zoomed in | A different main person, one line highlighted |
|---|---|
| ![Zoomed in on Nuremberg](docs/zoomed-in.jpg) | ![The mother as the main person](docs/main-person.jpg) |

## Requirements

- webtrees 2.2 and PHP 8.3 or later. Tested with webtrees 2.2.8.
- Places need coordinates, either in the event itself or in webtrees under *Control panel → Map → Geographic data*. Places without coordinates are only shown in the list.

The modules were also tried with the development version of webtrees 2.3 (December 2026). That version may still change.

## Installation

1. Download `arrow-maps-1.2.0.zip` from the [latest release](https://github.com/RalphAnthes/webtrees_addon_asc_desc_map/releases/latest) and unzip it.
2. Copy the folders `ancestor_arrow_map` and `descendant_arrow_map` into the folder `modules_v4` of your webtrees installation. The modules are independent, so you can also install just one of them.
3. Open webtrees. The maps are in the menu *Charts*: *Ancestor map with arrows* and *Descendant map with arrows*.

You can turn each module off, or choose who may see it, in the control panel under *Modules → Charts*.

**Update:** replace the folders with the new ones. **Uninstall:** delete the folders. The modules do not change your family tree and create no database tables.

## Privacy

- The privacy rules of webtrees apply. Whatever a visitor may not see is not sent to the browser. If webtrees is set to show private relationships, a visitor can tell that a hidden person exists between two others.
- The background map comes from the map provider you chose in webtrees, as with the other maps in webtrees.
- To tell you about new versions, webtrees reads the file `latest-version.txt` of this project from GitHub.

## Limits

- One map shows up to 24 generations and about 5,000 positions. In a larger tree, the map stops at the last complete generation and says so. Make someone of that generation the main person to go further.
- At most 150 connections are drawn at a time, starting with the closest generations. A note appears when some are left out. Zoom in to see them.
- Loading takes a moment in large trees. On our test server, it was about six seconds for 4,095 ancestors.
- The ancestor map follows only the first family in which a person is recorded as a child.
- The descendant map does not show spouses.

## Translations

The modules come in English and German. Names of relationships come from webtrees.

To add a language, copy `resources/lang/de.php` in each module to a file named after the language code, such as `fr.php` or `pt-BR.php`, and translate the text to the right of each `=>`. Keep placeholders such as `%s` and `%1$s`. Pull requests are welcome.

## For developers

There is no build step. Both modules use the same `map.js`, `map.css` and `page.phtml`, and the same `MapData.php` except for its namespace. Please change them in both folders.

The comments are in English, but many names in the code are German, because this started as a private project. It was written with the help of an AI assistant (Claude).

## Problems and ideas

Please open an [issue](https://github.com/RalphAnthes/webtrees_addon_asc_desc_map/issues) and include your webtrees and PHP versions. Please do not post data of living people.

## License

Copyright © 2026 Ralph Anthes

GNU General Public License, version 3 or later. See [LICENSE](LICENSE).
