<?php

/**
 * Ancestor Map with Arrows – a custom module for webtrees 2.2
 *
 * Copyright (C) 2026 Ralph Anthes
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. See the file LICENSE.
 */

declare(strict_types=1);

namespace AncestorArrowMap;

use Fisharebest\Webtrees\Registry;

require_once __DIR__ . '/src/MapData.php';
require_once __DIR__ . '/src/Ancestors.php';
require_once __DIR__ . '/src/AncestorArrowMapModule.php';

return Registry::container()->get(AncestorArrowMapModule::class);
