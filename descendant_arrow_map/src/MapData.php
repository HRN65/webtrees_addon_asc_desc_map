<?php

declare(strict_types=1);

namespace DescendantArrowMap;

use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Gedcom;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\MediaFile;
use Fisharebest\Webtrees\PlaceLocation;
use Fisharebest\Webtrees\Services\RelationshipService;

/**
 * Names, events and places of the individuals on the map.
 *
 * The privacy rules of webtrees apply: whatever the visitor may not see is not part of the data.
 */
abstract class MapData
{
    /**
     * Upper limit for one map. A complete pedigree of 11 generations has 4095 positions; without a limit, a very
     * well researched tree (or one with a loop in it) would need more time and memory than the server has.
     */
    protected const int MAX_POSITIONS = 5000;

    /** @var array<string,int|null> Place name (and coordinates) => index in $orte, null = no coordinates */
    private array $nummern = [];

    /** @var list<array{name:string,kurz:string,lat:float,lon:float}> */
    protected array $orte = [];

    public function __construct(
        protected readonly RelationshipService $relationship_service,
    ) {
    }

    /** @return array<string,mixed> */
    protected function angaben(Individual $person): array
    {
        $geburt = $person->facts(Gedcom::BIRTH_EVENTS, true)->first(self::hatOrt(...));
        $ersatz = $geburt instanceof Fact ? null : $this->ersatz($person);
        $bild   = $person->findHighlightedMediaFile();

        return [
            'x' => $person->xref(),
            'n' => self::nurText($person->fullName()),
            'j' => self::nurText($person->lifespan()),
            'u' => $person->url(),
            'b' => $bild instanceof MediaFile ? $bild->imageUrl(64, 64, 'crop') : null,
            'o' => $geburt instanceof Fact ? $this->ereignis($geburt) : null,
            'e' => $ersatz instanceof Fact ? $this->ereignis($ersatz) : null,
        ];
    }

    /** No place of birth or baptism: the place of a marriage, otherwise the first other place of the individual */
    private function ersatz(Individual $person): Fact|null
    {
        foreach ($person->spouseFamilies() as $familie) {
            foreach ($familie->facts(Gedcom::MARRIAGE_EVENTS, true) as $heirat) {
                if (self::hatOrt($heirat)) {
                    return $heirat;
                }
            }
        }

        return $person->facts([], true)->first(self::hatOrt(...));
    }

    private static function hatOrt(Fact $fact): bool
    {
        return $fact->attribute('PLAC') !== '';
    }

    /** @return array{art:string,jahr:int|null,name:string,ort:int|null} */
    private function ereignis(Fact $fact): array
    {
        $name = $fact->place()->gedcomName();
        $jahr = $fact->date()->isOK() ? $fact->date()->minimumDate()->year() : 0;

        return ['art' => self::nurText($fact->label()), 'jahr' => $jahr === 0 ? null : $jahr, 'name' => $name, 'ort' => $this->ortsnummer($fact, $name)];
    }

    private function ortsnummer(Fact $fact, string $name): int|null
    {
        $lat = $fact->latitude();
        $lon = $fact->longitude();

        // Coordinates of the event itself take precedence over those of the place list.
        $schluessel = $lat === null || $lon === null ? $name : $name . '|' . $lat . '|' . $lon;

        if (!array_key_exists($schluessel, $this->nummern)) {
            if ($lat === null || $lon === null) {
                $lage = new PlaceLocation($name);
                $lat  = $lage->latitude();
                $lon  = $lage->longitude();
            }

            if ($lat === null || $lon === null) {
                $this->nummern[$schluessel] = null;
            } else {
                $this->nummern[$schluessel] = count($this->orte);
                $this->orte[]               = ['name' => $name, 'kurz' => self::kurz($name), 'lat' => round($lat, 5), 'lon' => round($lon, 5)];
            }
        }

        return $this->nummern[$schluessel];
    }

    /** Short name for the label: “Bad Nauheim, Hessen, Deutschland” and “Bad Nauheim Hessen DE” => “Bad Nauheim” */
    public static function kurz(string $name): string
    {
        $kurz = trim(explode(',', $name)[0]);
        $ohne = (string) preg_replace('/\s+[A-Z]{2}$/u', '', $kurz);

        if ($ohne !== $kurz) {
            $ohne = (string) preg_replace('/\s+(?:Baden-Württemberg|Bayern|Berlin|Brandenburg|Bremen|Hamburg|Hessen|Mecklenburg-Vorpommern|Niedersachsen|Nordrhein-Westfalen|Rheinland-Pfalz|Saarland|Sachsen-Anhalt|Sachsen|Schleswig-Holstein|Thüringen|England|Schottland|Wales|[A-Z]{2,3})$/u', '', $ohne);
        }

        return $ohne === '' ? $name : $ohne;
    }

    protected static function gross(string $name): string
    {
        return mb_strtoupper(mb_substr($name, 0, 1)) . mb_substr($name, 1);
    }

    /** The page inserts everything as text, never as HTML. */
    public static function nurText(string $html): string
    {
        return trim((string) preg_replace('/\s+/u', ' ', html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
    }
}
