<?php

declare(strict_types=1);

namespace DescendantArrowMap;

use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;

/**
 * Collects the descendants of an individual, together with their places.
 */
final class Descendants extends MapData
{
    /** @var array<string,string> Path such as “sondau” => name of the relationship */
    private array $namen = [];

    /**
     * @return array{personen:list<array<string,mixed>>,orte:list<array{name:string,kurz:string,lat:float,lon:float}>,mehr:bool}
     */
    public function sammle(Individual $start, int $generationen): array
    {
        $personen = [];
        $angaben  = [];

        [$alle, $mit_weiteren] = $this->nachfahren($start, $generationen);

        foreach ($alle as $stelle => $eintrag) {
            $person = $eintrag['person'];

            if (!$person->canShow()) {
                continue;
            }

            // If relatives have children together, the same individual has several positions.
            $angaben[$person->xref()] ??= $this->angaben($person);

            // One step closer to the main person, skipping whoever may not be shown
            $vor = $eintrag['vor'];

            while ($vor > 0 && !$alle[$vor]['person']->canShow()) {
                $vor = $alle[$vor]['vor'];
            }

            $personen[] = [
                's' => $stelle,
                'v' => $vor,
                'g' => $eintrag['generation'],
                'r' => $this->verwandtschaft($stelle, $alle),
            ] + ($vor === $eintrag['vor'] ? [] : ['l' => 1]) + (isset($mit_weiteren[$stelle]) ? ['m' => 1] : []) + $angaben[$person->xref()];
        }

        return ['personen' => $personen, 'orte' => $this->orte, 'mehr' => $mit_weiteren !== []];
    }

    /**
     * The parents of the main person: from there, the map shows more.
     *
     * @return list<array{x:string,n:string}>
     */
    public static function eltern(Individual $person): array
    {
        $familie = $person->childFamilies()->first();
        $eltern  = [];

        if ($familie instanceof Family) {
            foreach ([$familie->husband(), $familie->wife()] as $elternteil) {
                if ($elternteil instanceof Individual && $elternteil->canShow()) {
                    $eltern[] = ['x' => $elternteil->xref(), 'n' => self::nurText($elternteil->fullName())];
                }
            }
        }

        return $eltern;
    }

    /**
     * All descendants, generation by generation. Only complete generations are included, so the map never shows
     * one branch further down than another just because of the limit.
     *
     * @return array{0:array<int,array{person:Individual,vor:int,familie:Family|null,generation:int}>,1:array<int,true>} Position => individual; positions whose children were left out
     */
    private function nachfahren(Individual $start, int $generationen): array
    {
        $alle   = [1 => ['person' => $start, 'vor' => 0, 'familie' => null, 'generation' => 0]];
        $ebene  = [1];
        $kinder = [];

        for ($generation = 1; ; $generation++) {
            $naechste = [];

            foreach ($ebene as $stelle) {
                $person = $alle[$stelle]['person'];

                foreach ($kinder[$person->xref()] ??= self::kinder($person) as [$kind, $familie]) {
                    $naechste[] = ['person' => $kind, 'vor' => $stelle, 'familie' => $familie, 'generation' => $generation];
                }
            }

            if ($naechste === []) {
                return [$alle, []];
            }

            if ($generation > $generationen || count($alle) + count($naechste) > self::MAX_POSITIONS) {
                return [$alle, array_fill_keys(array_column($naechste, 'vor'), true)];
            }

            $ebene = [];

            foreach ($naechste as $eintrag) {
                $alle[]  = $eintrag;
                $ebene[] = count($alle);
            }
        }
    }

    /** @return list<array{0:Individual,1:Family}> */
    private static function kinder(Individual $person): array
    {
        $kinder = [];

        foreach ($person->spouseFamilies() as $familie) {
            foreach ($familie->children() as $kind) {
                $kinder[] = [$kind, $familie];
            }
        }

        return $kinder;
    }

    /** @param array<int,array{person:Individual,vor:int,familie:Family|null,generation:int}> $alle */
    private function verwandtschaft(int $stelle, array $alle): string
    {
        $pfad   = '';
        $knoten = [$alle[$stelle]['person']];

        for (; $alle[$stelle]['vor'] > 0; $stelle = $alle[$stelle]['vor']) {
            $pfad = match ($alle[$stelle]['person']->sex()) {
                'M'     => 'son',
                'F'     => 'dau',
                default => 'chi',
            } . $pfad;

            array_unshift($knoten, $alle[$alle[$stelle]['vor']]['person'], $alle[$stelle]['familie']);
        }

        // webtrees 2.2 works with the path as text, webtrees 2.3 with the individuals and families
        return $this->namen[$pfad] ??= self::gross(
            method_exists($this->relationship_service, 'legacyNameAlgorithm')
                ? $this->relationship_service->legacyNameAlgorithm($pfad)
                : $this->relationship_service->nameFromPath($knoten, I18N::language())
        );
    }
}
