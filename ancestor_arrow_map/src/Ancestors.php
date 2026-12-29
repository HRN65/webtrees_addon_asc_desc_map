<?php

declare(strict_types=1);

namespace AncestorArrowMap;

use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;

/**
 * Collects the ancestors of an individual, together with their places.
 */
final class Ancestors extends MapData
{
    /**
     * @return array{personen:list<array<string,mixed>>,orte:list<array{name:string,kurz:string,lat:float,lon:float}>,mehr:bool}
     */
    public function sammle(Individual $start, int $generationen): array
    {
        $personen = [];
        $angaben  = [];
        $gezeigt  = [];

        [$ahnen, $mit_weiteren] = $this->ahnen($start, $generationen);

        foreach ($ahnen as $sosa => $person) {
            if (!$person->canShow()) {
                continue;
            }

            // With pedigree collapse, the same individual has several positions.
            $angaben[$person->xref()] ??= $this->angaben($person);

            // One step closer to the main person, skipping whoever may not be shown
            $vor = $sosa >> 1;

            while ($vor > 0 && !isset($gezeigt[$vor])) {
                $vor >>= 1;
            }

            $gezeigt[$sosa] = true;

            $personen[] = [
                's' => $sosa,
                'v' => $vor,
                'g' => self::generation($sosa),
                'r' => $this->verwandtschaft($sosa, $ahnen),
            ] + ($vor === $sosa >> 1 ? [] : ['l' => 1]) + (isset($mit_weiteren[$sosa]) ? ['m' => 1] : []) + $angaben[$person->xref()];
        }

        return ['personen' => $personen, 'orte' => $this->orte, 'mehr' => $mit_weiteren !== []];
    }

    /**
     * All ancestors, generation by generation. Only complete generations are included, so the map never shows
     * one branch further back than another just because of the limit.
     *
     * @return array{0:array<int,Individual>,1:array<int,true>} Sosa number => individual; Sosa numbers whose parents were left out
     */
    private function ahnen(Individual $start, int $generationen): array
    {
        $alle   = [1 => $start];
        $ebene  = $alle;
        $eltern = [];

        for ($generation = 1; ; $generation++) {
            $naechste = [];

            foreach ($ebene as $sosa => $person) {
                $eltern[$person->xref()] ??= self::eltern($person);

                foreach ($eltern[$person->xref()] as $seite => $elternteil) {
                    $naechste[2 * $sosa + $seite] = $elternteil;
                }
            }

            if ($naechste !== [] && ($generation > $generationen || count($alle) + count($naechste) > self::MAX_POSITIONS)) {
                $kinder = array_map(static fn (int $sosa): int => $sosa >> 1, array_keys($naechste));

                return [$alle, array_fill_keys($kinder, true)];
            }

            if ($naechste === []) {
                return [$alle, []];
            }

            $alle += $naechste;
            $ebene = $naechste;
        }
    }

    /** @return array<int,Individual> 0 => father, 1 => mother */
    private static function eltern(Individual $person): array
    {
        $familie = $person->childFamilies()->first();

        return $familie instanceof Family ? array_filter([$familie->husband(), $familie->wife()]) : [];
    }

    public static function generation(int $sosa): int
    {
        $generation = 0;

        while ($sosa > 1) {
            $sosa >>= 1;
            $generation++;
        }

        return $generation;
    }

    /** @param array<int,Individual> $ahnen */
    private function verwandtschaft(int $sosa, array $ahnen): string
    {
        // webtrees 2.2
        if (method_exists($this->relationship_service, 'legacyNameAlgorithm')) {
            $pfad = '';

            for (; $sosa > 1; $sosa >>= 1) {
                $pfad = ($sosa % 2 === 1 ? 'mot' : 'fat') . $pfad;
            }

            $name = $this->relationship_service->legacyNameAlgorithm($pfad);
        } else {
            // webtrees 2.3: a path of individuals and families
            $pfad = [$ahnen[$sosa]];

            for (; $sosa > 1; $sosa >>= 1) {
                array_unshift($pfad, $ahnen[$sosa >> 1], $ahnen[$sosa >> 1]->childFamilies()->first());
            }

            $name = $this->relationship_service->nameFromPath($pfad, I18N::language());
        }

        return self::gross($name);
    }
}
