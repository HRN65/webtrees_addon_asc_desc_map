<?php

declare(strict_types=1);

namespace DescendantArrowMap;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\BadBotBlocker;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleChartInterface;
use Fisharebest\Webtrees\Module\ModuleChartTrait;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\LeafletJsService;
use Fisharebest\Webtrees\Validator;
use Fisharebest\Webtrees\View;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/**
 * A map of the descendants: arrows from parent to child with the generation on each arrow, grouped by zoom level.
 */
class DescendantArrowMapModule extends AbstractModule implements ModuleCustomInterface, ModuleChartInterface
{
    use ModuleCustomTrait;
    use ModuleChartTrait;

    // Shown in the control panel. The version check reads latest-version.txt from the repository.
    private const string AUTHOR     = 'Ralph Anthes';
    private const string REPOSITORY = 'RalphAnthes/webtrees_addon_asc_desc_map';

    // More generations than in almost any tree, and an end for trees with a loop in them.
    private const int MAX_GENERATIONEN = 24;

    public function __construct(
        private readonly LeafletJsService $leaflet_js_service,
        private readonly Descendants $nachfahren,
    ) {
    }

    // ------------------------------------------------------------------ About this module

    public function title(): string
    {
        return I18N::translate('Descendant map with arrows');
    }

    public function description(): string
    {
        return I18N::translate('Shows the places of the descendants on a map, with arrows from parent to child and the generation on each arrow.');
    }

    public function customModuleVersion(): string
    {
        return '1.2.0';
    }

    public function customModuleAuthorName(): string
    {
        return self::AUTHOR;
    }

    public function customModuleLatestVersionUrl(): string
    {
        return self::REPOSITORY === '' ? '' : 'https://raw.githubusercontent.com/' . self::REPOSITORY . '/main/latest-version.txt';
    }

    public function customModuleSupportUrl(): string
    {
        return self::REPOSITORY === '' ? '' : 'https://github.com/' . self::REPOSITORY;
    }

    public function resourcesFolder(): string
    {
        return __DIR__ . '/../resources/';
    }

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');
    }

    public function chartMenuClass(): string
    {
        return 'menu-chart-descendants';
    }

    public function chartBoxMenu(Individual $individual): Menu|null
    {
        return $this->chartMenu($individual);
    }

    public function chartTitle(Individual $individual): string
    {
        return I18N::translate('Descendant map of %s', $individual->fullName());
    }

    /** @return array<string,string> */
    public function customTranslations(string $language): array
    {
        // “pt-BR” uses pt-BR.php, otherwise pt.php
        foreach ([$language, explode('-', $language)[0]] as $name) {
            $datei = __DIR__ . '/../resources/lang/' . basename($name) . '.php';

            if (is_file($datei)) {
                return require $datei;
            }
        }

        return [];
    }

    // ------------------------------------------------------------------ Page and data

    public function getChartAction(ServerRequestInterface $request): ResponseInterface
    {
        $person = $this->startperson($request);
        $tree   = $person->tree();

        if (Validator::queryParams($request)->string('json', '') === '1') {
            return $this->daten($person);
        }

        return $this->viewResponse($this->name() . '::page', [
            'title'      => $this->chartTitle($person),
            'erklaerung' => I18N::translate('The number on an arrow is the generation: 1 = children, 2 = grandchildren. Every arrow points from the parent to the child.'),
            'tree'       => $tree,
            'css'        => $this->assetUrl('css/map.css'),
            'js'         => $this->assetUrl('js/map.js'),
            'config'     => [
                'xref'  => $person->xref(),
                // The same address with a parameter, built by webtrees itself: route names differ between versions.
                'daten' => $this->chartUrl($person, ['json' => '1']),
                'karte' => $this->leaflet_js_service->config(),
                'texte' => $this->texte(),
                // The map works in both directions.
                'nachfahren' => true,
            ],
        ]);
    }

    /** The descendants as JSON; the page loads them after it is shown, and again for each new main person. */
    private function daten(Individual $person): ResponseInterface
    {
        return response([
            'haupt' => [
                'x'      => $person->xref(),
                'n'      => Descendants::nurText($person->fullName()),
                'j'      => Descendants::nurText($person->lifespan()),
                'eltern' => Descendants::eltern($person),
            ],
        ] + $this->nachfahren->sammle($person, self::MAX_GENERATIONEN));
    }

    private function startperson(ServerRequestInterface $request): Individual
    {
        // As with the built-in charts: not for robots.
        if ($request->getAttribute(BadBotBlocker::ROBOT_ATTRIBUTE_NAME) !== null) {
            throw new HttpNotFoundException();
        }

        $tree = Validator::attributes($request)->tree();
        $xref = Validator::queryParams($request)->isXref()->string('xref');

        Auth::checkComponentAccess($this, ModuleChartInterface::class, $tree, Validator::attributes($request)->user());

        return Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree), false, true);
    }

    /** @return array<string,string> */
    private function texte(): array
    {
        // The placeholders are kept, the browser fills them in.
        return [
            // Languages that write ordinals with a full stop translate “ordinal:%s” to “%s.”
            'nummer'      => str_replace('ordinal:', '', I18N::translate('ordinal:%s', '%s')),
            /* I18N: label on an arrow */
            'kurz'        => I18N::translate('Gen. %s', '%s'),
            'generation'  => I18N::translate('Generation no. %s', '%s'),
            'start'       => I18N::translate('Main person'),
            'ohneOrt'     => I18N::translate('no birthplace'),
            'ohneLage'    => I18N::translate('place without coordinates'),
            'weitere'     => I18N::translate('and %s more', '%s'),
            'orte'        => I18N::translate('%s places', '%s'),
            'person'      => I18N::translate('1 descendant'),
            'personen'    => I18N::translate('%s descendants', '%s'),
            'hinein'      => I18N::translate('Click to zoom in'),
            'mitOrt'      => I18N::translate('%1$s of %2$s on the map', '%1$s', '%2$s'),
            'bis'         => I18N::translate('down to generation no. %s', '%s'),
            'uebersprungen' => I18N::translate('In between, someone has no place.'),
            'laedt'       => I18N::translate('Loading the descendants…'),
            'zuviele'     => I18N::translate('Closest generations only. Zoom in to see all arrows.'),
            'mehr'        => I18N::translate('There are later descendants, too many for one map. To see them, make someone of generation no. %s the main person.', '%s'),
            'linie'       => I18N::translate('Line to %s', '%s'),
            'titel'       => I18N::translate('Descendant map of %s', '%s'),
            'alsHaupt'    => I18N::translate('Make main person'),
            'alsHauptName' => I18N::translate('Make %s the main person', '%s'),
            'zurueck'     => I18N::translate('Back to %s', '%s'),
            'ortAussen'   => I18N::translate('1 place outside the view'),
            'orteAussen'  => I18N::translate('%s places outside the view', '%s'),
            'alles'       => I18N::translate('show everything'),
            'alle'        => I18N::translate('Show all'),
            'zurPerson'   => I18N::translate('Open the page of %s', '%s'),
            'kindVon'     => I18N::translate('child of %s', '%s'),
            // In front of buttons with the names of the parents
            'eltern'      => I18N::translate('Parents'),
            'allein'      => I18N::translate('There are no descendants to show.'),
            'leer'        => I18N::translate('None of these descendants has a place with coordinates.'),
            'fehler'      => I18N::translate('The map data could not be loaded. Please reload the page.'),
            'ersatz'      => I18N::translate('Without a birthplace, use the place of marriage, death or another event (%s)', '%s'),
        ];
    }
}
